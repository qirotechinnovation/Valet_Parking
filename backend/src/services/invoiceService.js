const supabase = require("../config/supabase");

/**
 * 1. Branch Code Generation:
 * Automatically generate the branch code using the first 2 or 3 letters of the branch name.
 * Convert the code to uppercase.
 * Examples:
 *   - Manasvi -> MAN
 *   - Kohinoor -> KOH
 *   - Grand Hotel -> GRA
 */
const getBranchCode = (branchName) => {
  if (!branchName || typeof branchName !== "string") {
    return "GEN";
  }
  const clean = branchName.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (clean.length === 0) return "GEN";
  if (clean.length < 3) return clean.padEnd(2, "X");
  return clean.slice(0, 3);
};

/**
 * Resolve branch name from various contextual sources:
 * - explicit branch_name
 * - explicit hotel_id / building_id
 * - parking slot assignment (if present)
 * - logged-in user (assigned_hotel_name, assigned_hotel_id, manager_assignments, employees)
 * - active building in parking_buildings
 */
const resolveBranchName = async ({
  branch_name,
  hotel_id,
  building_id,
  parking_slot,
  user
} = {}) => {
  try {
    // 1. Explicit branch name passed
    if (branch_name && typeof branch_name === "string" && branch_name.trim()) {
      return branch_name.trim();
    }

    // 2. Explicit hotel_id / building_id
    const targetBuildingId = hotel_id || building_id;
    if (targetBuildingId && targetBuildingId !== "all") {
      const { data: bld } = await supabase
        .from("parking_buildings")
        .select("building_name")
        .eq("id", targetBuildingId)
        .maybeSingle();

      if (bld?.building_name) {
        return bld.building_name;
      }
    }

    // 3. From parking slot (if assigned)
    if (parking_slot) {
      const { data: slotRow } = await supabase
        .from("parking_slots")
        .select(`
          floor:parking_floors (
            building:parking_buildings ( building_name )
          )
        `)
        .eq("slot_number", parking_slot)
        .maybeSingle();

      const name = slotRow?.floor?.building?.building_name;
      if (name) return name;
    }

    // 4. From user object
    if (user) {
      if (user.assigned_hotel_name) {
        return user.assigned_hotel_name;
      }

      if (user.assigned_hotel_id) {
        const { data: bld } = await supabase
          .from("parking_buildings")
          .select("building_name")
          .eq("id", user.assigned_hotel_id)
          .maybeSingle();

        if (bld?.building_name) {
          return bld.building_name;
        }
      }

      // Check manager_assignments
      if (user.id) {
        const { data: ma } = await supabase
          .from("manager_assignments")
          .select(`
            floor:parking_floors (
              building:parking_buildings ( building_name )
            )
          `)
          .eq("manager_id", user.id)
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();

        const maName = ma?.floor?.building?.building_name;
        if (maName) return maName;
      }

      // Check employees table
      if (user.email || user.id) {
        const query = user.email
          ? supabase.from("employees").select("assigned_hotel_id").eq("email", user.email).limit(1).maybeSingle()
          : supabase.from("employees").select("assigned_hotel_id").eq("user_id", user.id).limit(1).maybeSingle();

        const { data: emp } = await query;
        if (emp?.assigned_hotel_id) {
          const { data: bld } = await supabase
            .from("parking_buildings")
            .select("building_name")
            .eq("id", emp.assigned_hotel_id)
            .maybeSingle();

          if (bld?.building_name) return bld.building_name;
        }
      }
    }

    // 5. Default to first active building
    const { data: defaultBuilding } = await supabase
      .from("parking_buildings")
      .select("building_name")
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (defaultBuilding?.building_name) {
      return defaultBuilding.building_name;
    }
  } catch (err) {
    console.error("Error resolving branch name for invoice:", err);
  }

  return "General";
};

/**
 * 2. Common Global Sequence Number:
 * - One common sequence number across ALL branches.
 * - Increments with every newly generated invoice.
 * - When year changes, starts again from 01 for that year.
 * - Formatted with at least 2 digits (e.g. 01, 02, ... 99, 100).
 */
const getNextGlobalSequence = async (year) => {
  const targetYear = String(year || new Date().getFullYear());

  // Query all invoices from payments table
  const { data: rows, error } = await supabase
    .from("payments")
    .select("invoice_number")
    .not("invoice_number", "is", null);

  if (error) {
    console.error("Error fetching existing invoices for sequence:", error);
  }

  // Regex format: INV-[BRANCH CODE]-[YEAR]-[SEQUENCE NUMBER]
  // e.g. INV-MAN-2026-01, INV-KOH-2026-02, INV-GRA-2026-03
  const regex = new RegExp(`^INV-[A-Z0-9]+-${targetYear}-(\\d+)$`);
  let maxSeq = 0;

  (rows || []).forEach((row) => {
    if (!row.invoice_number) return;
    const match = String(row.invoice_number).trim().match(regex);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  });

  return maxSeq + 1;
};

/**
 * Format invoice number as INV-[BRANCH CODE]-[YEAR]-[SEQUENCE NUMBER]
 */
const formatInvoiceNumber = (branchCode, year, sequenceNumber) => {
  const code = (branchCode || "GEN").toUpperCase();
  const yr = String(year || new Date().getFullYear());
  const seq = String(sequenceNumber).padStart(2, "0");
  return `INV-${code}-${yr}-${seq}`;
};

/**
 * In-process mutex to serialize concurrent invoice creations
 */
let sequenceLock = Promise.resolve();
const withSequenceLock = (fn) => {
  const result = sequenceLock.then(fn);
  sequenceLock = result.catch(() => {});
  return result;
};

/**
 * Atomic dynamic invoice generator & payment inserter
 */
const createPaymentWithInvoice = async ({
  parking_session_id,
  parking_charge,
  valet_service_charge = 0,
  extra_charges = 0,
  discount = 0,
  gst = 0,
  total_amount,
  payment_method,
  payment_status = "paid",
  paid_at = new Date().toISOString(),
  branch_name
}) => {
  return withSequenceLock(async () => {
    const year = new Date(paid_at).getFullYear() || new Date().getFullYear();
    const branchCode = getBranchCode(branch_name);

    let attempts = 0;
    while (attempts < 5) {
      attempts++;
      const nextSeq = await getNextGlobalSequence(year);
      const invoice_number = formatInvoiceNumber(branchCode, year, nextSeq);

      const { data: payment, error: paymentError } = await supabase
        .from("payments")
        .insert({
          parking_session_id,
          parking_charge,
          valet_service_charge,
          extra_charges,
          discount,
          gst,
          total_amount,
          payment_method,
          payment_status,
          paid_at,
          invoice_number
        })
        .select("*")
        .single();

      if (paymentError) {
        // If unique constraint violation on invoice_number, retry with next sequence
        if (
          paymentError.code === "23505" ||
          paymentError.message?.includes("unique") ||
          paymentError.message?.includes("invoice_number")
        ) {
          console.warn(`Invoice number collision on ${invoice_number}, retrying next sequence...`);
          continue;
        }
        throw paymentError;
      }

      return payment;
    }

    throw new Error("Failed to generate unique invoice number after multiple attempts.");
  });
};

module.exports = {
  getBranchCode,
  resolveBranchName,
  getNextGlobalSequence,
  formatInvoiceNumber,
  withSequenceLock,
  createPaymentWithInvoice
};
