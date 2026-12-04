const supabase = require("../config/supabase");
const {
  getAreaScope,
  floorInScope,
  applyFloorScope,
  getValetPost,
  getValetAssignmentScope
} = require("../utils/areaScope");

/** Managers may only touch slots on their assigned floors. */
const assertSlotAccess = async (req, res, slotId) => {
  const { data: slot } = await supabase
    .from("parking_slots")
    .select("id, floor_id")
    .eq("id", slotId)
    .maybeSingle();

  if (!slot) {
    res.status(404).json({ success: false, message: "Parking slot not found." });
    return false;
  }

  const scope = await getAreaScope(req.user);

  if (!floorInScope(scope, slot.floor_id)) {
    res.status(403).json({
      success: false,
      message: "This slot is outside the area assigned to you."
    });
    return false;
  }

  return true;
};

const attachMaintenanceDetails = async (slots = []) => {
  const maintenanceSlotIds = (slots || [])
    .filter((slot) => String(slot.status || "").toLowerCase() === "maintenance")
    .map((slot) => slot.id)
    .filter(Boolean);

  if (!maintenanceSlotIds.length) return slots;

  const { data: records, error } = await supabase
    .from("parking_slot_maintenance")
    .select(`
      id,
      slot_id,
      reason,
      notes,
      reported_at,
      reported_by_user:users!parking_slot_maintenance_reported_by_fkey ( name, role )
    `)
    .in("slot_id", maintenanceSlotIds)
    .eq("status", "active");

  if (error) throw error;

  const detailsBySlot = new Map((records || []).map((record) => [record.slot_id, {
    id: record.id,
    reason: record.reason,
    notes: record.notes || "",
    reported_at: record.reported_at,
    reported_by: record.reported_by_user?.name || "Unavailable",
    reported_by_role: record.reported_by_user?.role || null,
  }]));

  return slots.map((slot) => ({
    ...slot,
    maintenance_details: detailsBySlot.get(slot.id) || null,
  }));
};

const getParkingSlots = async (req, res) => {
  try {
    const { search, status, parking_type } = req.query;
    const hotelId = req.query.hotelId || req.query.building_id;
    const floorId = req.query.floorId || req.query.floor_id;

    const scope = await getAreaScope(req.user);

    let slotQuery = applyFloorScope(
      supabase
        .from("parking_slots")
        .select(`
          *,
          floor:parking_floors (
            id,
            floor_name,
            floor_number,
            building_id,
            building:parking_buildings ( id, building_name, address )
          ),
          area:parking_areas ( id, block_code )
        `)
        .order("slot_number", { ascending: true }),
      scope
    );

    if (hotelId && hotelId !== "all") {
      const { data: hFloors } = await supabase
        .from("parking_floors")
        .select("id")
        .eq("building_id", hotelId);
      const hFloorIds = (hFloors || []).map((f) => f.id);
      if (hFloorIds.length > 0) {
        slotQuery = slotQuery.in("floor_id", hFloorIds);
      } else {
        slotQuery = slotQuery.eq("floor_id", "00000000-0000-0000-0000-000000000000");
      }
    }

    if (floorId && floorId !== "all") {
      slotQuery = slotQuery.eq("floor_id", floorId);
    }

    if (status) {
      slotQuery = slotQuery.eq("status", status);
    }

    if (parking_type) {
      slotQuery = slotQuery.eq("parking_type", parking_type);
    }

    const { data: slots, error: slotError } = await slotQuery;

    if (slotError) {
      console.error("Get parking slots error:", slotError);

      return res.status(500).json({
        success: false,
        message: slotError.message
      });
    }

    const { data: sessions, error: sessionError } = await supabase
      .from("parking_sessions")
      .select(`
        id,
        ticket_code,
        parking_slot,
        parking_type,
        status,
        checked_in_at,
        parked_at,
        vehicle:vehicles (
          id,
          license_plate,
          make,
          model,
          color,
          customer:customers (
            id,
            name,
            phone,
            email
          )
        ),
        valet:employees (
          id,
          name,
          phone,
          role
        )
      `)
      .in("status", [
        "checked_in",
        "parked",
        "retrieval_requested",
        "retrieving",
        "ready_for_pickup"
      ]);

    if (sessionError) {
      console.error("Get active parking sessions error:", sessionError);

      return res.status(500).json({
        success: false,
        message: sessionError.message
      });
    }

    let result = (slots || []).map((slot) => {
      const session = (sessions || []).find(
        (item) => item.parking_slot === slot.slot_number
      );

      return {
        ...slot,
        floor_name: slot.floor?.floor_name || "Unassigned",
        floor_number: slot.floor?.floor_number ?? null,
        hotel_id: slot.floor?.building_id || null,
        hotel_name: slot.floor?.building?.building_name || "Unassigned",
        block_code: slot.area?.block_code || null,
        status: session ? "occupied" : slot.status,
        assigned_vehicle: session?.vehicle?.license_plate || null,
        vehicle_make: session?.vehicle?.make || null,
        vehicle_model: session?.vehicle?.model || null,
        vehicle_color: session?.vehicle?.color || null,
        customer_name: session?.vehicle?.customer?.name || null,
        customer_phone: session?.vehicle?.customer?.phone || null,
        customer_email: session?.vehicle?.customer?.email || null,
        session_id: session?.id || null,
        session_ticket: session?.ticket_code || null,
        session_status: session?.status || null,
        checked_in_at: session?.checked_in_at || null,
        parked_at: session?.parked_at || null,
        // In-charge valet information
        incharge_valet_name: session?.valet?.name || "Unassigned",
        incharge_valet_phone: session?.valet?.phone || null,
        incharge_valet_role: session?.valet?.role || null,
        valet: session?.valet?.name || null
      };
    });

    if (hotelId && hotelId !== "all") {
      result = result.filter((slot) => slot.hotel_id === hotelId);
    }

    if (search) {
      const searchTerm = search.toLowerCase();

      result = result.filter((slot) =>
        slot.slot_number?.toLowerCase().includes(searchTerm) ||
        slot.assigned_vehicle?.toLowerCase().includes(searchTerm) ||
        slot.customer_name?.toLowerCase().includes(searchTerm)
      );
    }

    result = await attachMaintenanceDetails(result);

    // Entry / exit gates of the floors in scope, shown beside the slot grid.
    const { data: gates, error: gatesError } = await applyFloorScope(
      supabase.from("parking_gates").select("*").order("gate_name"),
      scope
    );

    if (gatesError) {
      console.error("Get parking gates error:", gatesError);
    }

    return res.status(200).json({
      success: true,
      count: result.length,
      slots: result,
      gates: gates || []
    });

  } catch (error) {
    console.error("Get parking slots error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch parking slots."
    });
  }
};

const getParkingSlotById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!(await assertSlotAccess(req, res, id))) return;

    const { data, error } = await supabase
      .from("parking_slots")
      .select("*")
      .eq("id", id)
      .single();

    if (error) {
      console.error("Get parking slot by ID error:", error);

      return res.status(404).json({
        success: false,
        message: "Parking slot not found."
      });
    }

    return res.status(200).json({
      success: true,
      slot: data
    });
  } catch (error) {
    console.error("Get parking slot by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch parking slot."
    });
  }
};


const getValetParkingSlots = async (req, res) => {
  try {
    const post = await getValetPost(req.user);
    const scope = await getValetAssignmentScope(req.user);
    const floorIds = scope.floorIds || [];

    if (!floorIds.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        slots: [],
        blocks: [],
        assignment: null,
        areaMap: null
      });
    }

    const [slotsResult, gatesResult, blocksResult] = await Promise.all([
      supabase
        .from("parking_slots")
        .select("*")
        .in("floor_id", floorIds)
        .order("slot_number", { ascending: true }),
      supabase
        .from("parking_gates")
        .select("*")
        .in("floor_id", floorIds)
        .order("gate_name"),
      supabase
        .from("parking_areas")
        .select("id, floor_id, block_code")
        .in("floor_id", floorIds)
        .order("block_code", { ascending: true })
    ]);

    for (const result of [slotsResult, gatesResult, blocksResult]) {
      if (result.error) {
        console.error("Get valet parking slots error:", result.error);

        return res.status(500).json({
          success: false,
          message: result.error.message
        });
      }
    }

    const slots = slotsResult.data || [];
    let occupancySessions = [];
    let ownedSessions = [];

    if (slots.length > 0) {
      const activeStatuses = [
        "checked_in",
        "parked",
        "retrieval_requested",
        "retrieving",
        "ready_for_pickup"
      ];
      const slotNumbers = slots.map((slot) => slot.slot_number);
      const [occupancyResult, ownedResult] = await Promise.all([
        // Minimal records for cross-valet occupancy: no vehicle/customer join
        // or identifying session data is fetched for another valet's slots.
        supabase
          .from("parking_sessions")
          .select("parking_slot, status")
          .in("parking_slot", slotNumbers)
          .in("status", activeStatuses),
        supabase
          .from("parking_sessions")
          .select(`
            id,
            ticket_code,
            parking_slot,
            parking_type,
            status,
            checked_in_at,
            parked_at,
            vehicle:vehicles (
              id,
              license_plate,
              make,
              model,
              color,
              customer:customers (
                id,
                name,
                phone,
                email
              )
            ),
            valet:employees (
              id,
              name,
              phone,
              role
            )
          `)
          .eq("valet_id", scope.employeeId)
          .in("parking_slot", slotNumbers)
          .in("status", activeStatuses)
      ]);

      for (const result of [occupancyResult, ownedResult]) {
        if (result.error) {
          console.error("Get valet parking sessions error:", result.error);

          return res.status(500).json({
            success: false,
            message: result.error.message
          });
        }
      }

      occupancySessions = occupancyResult.data || [];
      ownedSessions = ownedResult.data || [];
    }

    const detailedSlots = slots.map((slot) => {
      const occupancySession = occupancySessions.find(
        (item) => item.parking_slot === slot.slot_number
      );
      const session = ownedSessions.find(
        (item) => item.parking_slot === slot.slot_number
      );
      const assignmentStatus = occupancySession
        ? occupancySession.status === "checked_in" ? "assigned" : "occupied"
        : slot.status;

      return {
        ...slot,
        status: assignmentStatus,
        assigned_vehicle: session?.vehicle?.license_plate || null,
        vehicle_make: session?.vehicle?.make || null,
        vehicle_model: session?.vehicle?.model || null,
        vehicle_color: session?.vehicle?.color || null,
        customer_name: session?.vehicle?.customer?.name || null,
        customer_phone: session?.vehicle?.customer?.phone || null,
        customer_email: session?.vehicle?.customer?.email || null,
        session_id: session?.id || null,
        session_ticket: session?.ticket_code || null,
        session_status: session?.status || null,
        checked_in_at: session?.checked_in_at || null,
        parked_at: session?.parked_at || null,
        incharge_valet_name: session?.valet?.name || "Unassigned",
        incharge_valet_phone: session?.valet?.phone || null,
        incharge_valet_role: session?.valet?.role || null,
        valet: session?.valet?.name || null
      };
    });
    const slotsWithMaintenance = await attachMaintenanceDetails(detailedSlots);
    const blocks = (blocksResult.data || []).map((block) => {
      const blockSlots = slotsWithMaintenance.filter((slot) => slot.area_id === block.id);
      return {
        ...block,
        total_slots: blockSlots.length,
        available_slots: blockSlots.filter((slot) =>
          String(slot.status || "").toLowerCase() === "available" && !slot.session_id
        ).length
      };
    });

    return res.status(200).json({
      success: true,
      count: slotsWithMaintenance.length,
      slots: slotsWithMaintenance,
      blocks,
      assignment: { floor: post.floor, post: post.post },
      gates: gatesResult.data || []
    });
  } catch (error) {
    console.error("Get valet parking slots error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch valet parking slots."
    });
  }
};

const updateParkingSlot = async (req, res) => {
  try {
    const { id } = req.params;

    if (!(await assertSlotAccess(req, res, id))) return;
    const { slot_number, parking_type } = req.body;

    if (!slot_number || !parking_type) {
      return res.status(400).json({
        success: false,
        message: "slot_number and parking_type are required."
      });
    }

    const { data, error } = await supabase
      .from("parking_slots")
      .update({
        slot_number,
        parking_type
      })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Update parking slot error:", error);

      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    return res.status(200).json({
      success: true,
      message: "Parking slot updated successfully.",
      slot: data
    });
  } catch (error) {
    console.error("Update parking slot error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update parking slot."
    });
  }
};

const updateParkingSlotStatus = async (req, res) => {
  try {
    const { id } = req.params;

    if (!(await assertSlotAccess(req, res, id))) return;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "status is required."
      });
    }

    const allowedStatuses = ["available", "occupied", "maintenance"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status. Use available, occupied, or maintenance."
      });
    }

    const { data: currentSlot, error: currentSlotError } = await supabase
      .from("parking_slots")
      .select("status")
      .eq("id", id)
      .single();
    if (currentSlotError) throw currentSlotError;

    if (status === "maintenance") {
      return res.status(400).json({
        success: false,
        message: "Use the maintenance details form to mark a bay as maintenance."
      });
    }
    if (status === "available" && currentSlot.status === "maintenance") {
      return res.status(409).json({
        success: false,
        message: "Resolve the maintenance record before making this bay available."
      });
    }

    const { data, error } = await supabase
      .from("parking_slots")
      .update({ status })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Update parking slot status error:", error);

      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    return res.status(200).json({
      success: true,
      message: "Parking slot status updated successfully.",
      slot: data
    });
  } catch (error) {
    console.error("Update parking slot status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update parking slot status."
    });
  }
};

const updateParkingSlotMaintenance = async (req, res) => {
  try {
    const { id } = req.params;
    if (!(await assertSlotAccess(req, res, id))) return;

    const { action, reason, notes } = req.body || {};
    let rpcName;
    let rpcArgs;

    if (action === "start") {
      const normalizedReason = String(reason || "").trim();
      if (!normalizedReason) {
        return res.status(400).json({ success: false, message: "Enter a maintenance reason." });
      }
      if (notes !== undefined && notes !== null && String(notes).length > 2000) {
        return res.status(400).json({ success: false, message: "Notes must be 2,000 characters or fewer." });
      }
      rpcName = "start_parking_slot_maintenance";
      rpcArgs = {
        p_slot_id: id,
        p_reported_by: req.user.id,
        p_reason: normalizedReason,
        p_notes: notes ? String(notes).trim() : null,
      };
    } else if (action === "resolve") {
      rpcName = "resolve_parking_slot_maintenance";
      rpcArgs = { p_slot_id: id, p_resolved_by: req.user.id };
    } else {
      return res.status(400).json({ success: false, message: "Use action 'start' or 'resolve'." });
    }

    const { data, error } = await supabase.rpc(rpcName, rpcArgs);
    if (error) {
      const message = error.message || "Failed to update bay maintenance.";
      const isConflict = /occupied|active parking session|already has active|not under maintenance/i.test(message);
      return res.status(isConflict ? 409 : 400).json({ success: false, message });
    }

    return res.status(200).json({
      success: true,
      message: action === "start" ? "Bay marked for maintenance." : "Bay marked as available.",
      maintenance: data,
    });
  } catch (error) {
    console.error("Update parking slot maintenance error:", error);
    return res.status(500).json({ success: false, message: "Failed to update bay maintenance." });
  }
};

module.exports = {
  getParkingSlots,
  getValetParkingSlots,
  getParkingSlotById,
  updateParkingSlot,
  updateParkingSlotStatus,
  updateParkingSlotMaintenance
};
