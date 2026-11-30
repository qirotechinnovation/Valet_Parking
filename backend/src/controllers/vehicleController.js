const supabase = require("../config/supabase");
const { getValetAssignmentScope, sessionInValetScope } = require("../utils/areaScope");

const ACTIVE_VEHICLE_SESSION_STATUSES = [
  "checked_in", "parked", "retrieval_requested", "retrieving", "ready_for_pickup"
];

const getScopedVehicleSessions = async (vehicleId, scope) => {
  const { data: sessions, error } = await supabase
    .from("parking_sessions")
    .select("id, ticket_code, parking_type, status, parking_slot, parking_position_id, valet_id, checked_in_at, parked_at, completed_at")
    .eq("vehicle_id", vehicleId)
    .in("status", ACTIVE_VEHICLE_SESSION_STATUSES);
  if (error) throw error;

  const scoped = [];
  for (const session of sessions || []) {
    if (await sessionInValetScope(session, scope)) scoped.push(session);
  }
  return scoped;
};

const createVehicle = async (req, res) => {
  try {
    const {
      customer_id,
      license_plate,
      make,
      model,
      color
    } = req.body;

    if (!customer_id || !license_plate) {
      return res.status(400).json({
        success: false,
        message: "Customer ID and license plate are required."
      });
    }

    const { data: customer, error: customerError } = await supabase
      .from("customers")
      .select("id")
      .eq("id", customer_id)
      .single();

    if (customerError || !customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found."
      });
    }

    const normalizedPlate = license_plate.trim().toUpperCase();

    const { data: existingVehicle, error: existingVehicleError } =
      await supabase
        .from("vehicles")
        .select("id, license_plate")
        .eq("license_plate", normalizedPlate)
        .maybeSingle();

    if (existingVehicleError) {
      return res.status(500).json({
        success: false,
        message: existingVehicleError.message
      });
    }

    if (existingVehicle) {
      return res.status(409).json({
        success: false,
        message: "A vehicle with this license plate already exists.",
        vehicle_id: existingVehicle.id
      });
    }

    const { data: vehicle, error } = await supabase
      .from("vehicles")
      .insert([
        {
          customer_id,
          license_plate: normalizedPlate,
          make: make?.trim() || null,
          model: model?.trim() || null,
          color: color?.trim() || null
        }
      ])
      .select("*")
      .single();

    if (error) {
      return res.status(500).json({
        success: false,
        message: error.message
      });
    }

    return res.status(201).json({
      success: true,
      message: "Vehicle registered successfully.",
      vehicle
    });
  } catch (error) {
    console.error("CREATE VEHICLE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const updateVehicle = async (req, res) => {
  try {
    const { id } = req.params;
    if (["valet", "valet_attendant"].includes(req.user?.role)) {
      const scope = await getValetAssignmentScope(req.user);
      if (!(await getScopedVehicleSessions(id, scope)).length) {
        return res.status(403).json({ success: false, message: "This vehicle is outside the floor assigned to you." });
      }
    }
    const allowedFields = ["license_plate", "make", "model", "color"];
    const body = req.body || {};
    const updates = {};

    for (const field of allowedFields) {
      if (!Object.prototype.hasOwnProperty.call(body, field)) continue;

      const value = body[field];
      if (value !== null && typeof value !== "string") {
        return res.status(400).json({
          success: false,
          message: `${field} must be a string.`
        });
      }

      updates[field] = value?.trim() || null;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one vehicle field to update."
      });
    }

    if (Object.prototype.hasOwnProperty.call(updates, "license_plate")) {
      if (!updates.license_plate) {
        return res.status(400).json({
          success: false,
          message: "License plate is required."
        });
      }

      updates.license_plate = updates.license_plate.toUpperCase();

      const { data: existingVehicle, error: existingVehicleError } =
        await supabase
          .from("vehicles")
          .select("id")
          .eq("license_plate", updates.license_plate)
          .neq("id", id)
          .maybeSingle();

      if (existingVehicleError) {
        return res.status(500).json({
          success: false,
          message: existingVehicleError.message
        });
      }

      if (existingVehicle) {
        return res.status(409).json({
          success: false,
          message: "A vehicle with this license plate already exists."
        });
      }
    }

    const { data: vehicle, error } = await supabase
      .from("vehicles")
      .update(updates)
      .eq("id", id)
      .select(`
        id,
        customer_id,
        license_plate,
        make,
        model,
        color,
        created_at,
        customer:customers (
          id,
          name,
          phone,
          email
        )
      `)
      .maybeSingle();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          success: false,
          message: "A vehicle with this license plate already exists."
        });
      }

      return res.status(500).json({
        success: false,
        message: error.message
      });
    }

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Vehicle details updated successfully.",
      vehicle
    });
  } catch (error) {
    console.error("UPDATE VEHICLE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const getVehicles = async (req, res) => {
  try {
    const { search } = req.query;
    const isValet = ["valet", "valet_attendant"].includes(req.user?.role);
    const isCheckInSearch = req.query.purpose === "check-in";
    const isValetCheckInSearch = isValet && req.query.purpose === "check-in";
    let valetSessionsByVehicle = null;
    let valetVehicleIds = null;

    if (isValetCheckInSearch) {
      const scope = await getValetAssignmentScope(req.user);
      if (!scope.employeeId || !scope.floorIds.length) {
        return res.status(200).json({ success: true, count: 0, vehicles: [] });
      }
    } else if (isValet) {
      const scope = await getValetAssignmentScope(req.user);
      if (!scope.employeeId || !scope.floorIds.length) {
        return res.status(200).json({ success: true, count: 0, vehicles: [] });
      }

      // Restrict the database vehicle query itself to vehicles from sessions
      // that belong to this Valet's active assigned floor(s).
      const candidates = [];
      if (scope.slotNumbers.length) {
        const { data, error } = await supabase
          .from("parking_sessions")
          .select("id, vehicle_id, ticket_code, status, parking_slot, parking_position_id, valet_id, checked_in_at")
          .in("parking_slot", scope.slotNumbers)
          .in("status", ACTIVE_VEHICLE_SESSION_STATUSES);
        if (error) throw error;
        candidates.push(...(data || []));
      }

      const { data: unslottedSessions, error: unslottedError } = await supabase
        .from("parking_sessions")
        .select("id, vehicle_id, ticket_code, status, parking_slot, parking_position_id, valet_id, checked_in_at")
        .eq("valet_id", scope.employeeId)
        .eq("status", "checked_in")
        .is("parking_slot", null);
      if (unslottedError) throw unslottedError;
      candidates.push(...(unslottedSessions || []));

      valetSessionsByVehicle = new Map();
      for (const session of new Map(candidates.map((session) => [session.id, session])).values()) {
        if (!(await sessionInValetScope(session, scope))) continue;
        const current = valetSessionsByVehicle.get(session.vehicle_id) || [];
        current.push(session);
        valetSessionsByVehicle.set(session.vehicle_id, current);
      }
      valetVehicleIds = [...valetSessionsByVehicle.keys()];
      if (!valetVehicleIds.length) {
        return res.status(200).json({ success: true, count: 0, vehicles: [] });
      }
    }

    let query = supabase
      .from("vehicles")
      .select(`
        id,
        customer_id,
        license_plate,
        make,
        model,
        color,
        created_at,
        customer:customers (
          id,
          name,
          phone,
          email
        ),
        parking_sessions (
          id,
          ticket_code,
          status,
          parking_slot,
          parking_position_id,
          valet_id,
          checked_in_at
        )
      `)
      .order(isCheckInSearch ? "created_at" : "license_plate", {
        ascending: !isCheckInSearch
      })
      .order("license_plate", { ascending: true });

    if (valetVehicleIds) query = query.in("id", valetVehicleIds);

    const { data: vehicles, error } = await query;

    if (error) {
      return res.status(500).json({
        success: false,
        message: error.message
      });
    }

    let result = (vehicles || []).map((vehicle) => {
      const activeSessions = (vehicle.parking_sessions || [])
        .filter((session) =>
          [
            "checked_in",
            "parked",
            "retrieval_requested",
            "retrieving",
            "ready_for_pickup"
          ].includes(session.status)
        )
        .sort(
          (first, second) =>
            new Date(second.checked_in_at || 0) -
            new Date(first.checked_in_at || 0)
        );

      const { parking_sessions, ...vehicleData } = vehicle;

      return {
        ...vehicleData,
        active_session: activeSessions[0] || null
      };
    });

    if (isValetCheckInSearch) {
      // A registered vehicle has no branch/floor relationship until its first
      // parking session is created. Check-In may therefore search the shared
      // unparked vehicle register, while active vehicles remain excluded.
      result = result.filter((vehicle) => !vehicle.active_session);
    } else if (valetSessionsByVehicle) {
      result = result.map((vehicle) => ({
        ...vehicle,
        active_session: (valetSessionsByVehicle.get(vehicle.id) || []).sort(
          (a, b) => new Date(b.checked_in_at || 0) - new Date(a.checked_in_at || 0)
        )[0] || null
      }));
    }

    if (search) {
      const searchTerm = search.toLowerCase();

      result = result.filter((vehicle) => {
        const plate = vehicle.license_plate?.toLowerCase() || "";
        const make = vehicle.make?.toLowerCase() || "";
        const model = vehicle.model?.toLowerCase() || "";
        const customer = vehicle.customer?.name?.toLowerCase() || "";
        const phone = vehicle.customer?.phone?.toLowerCase() || "";

        return (
          plate.includes(searchTerm) ||
          make.includes(searchTerm) ||
          model.includes(searchTerm) ||
          customer.includes(searchTerm) ||
          phone.includes(searchTerm)
        );
      });
    }

    return res.status(200).json({
      success: true,
      count: result.length,
      vehicles: result
    });
  } catch (error) {
    console.error("GET VEHICLES ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const getAllVehicles = getVehicles;

const getVehicleById = async (req, res) => {
  try {
    const { id } = req.params;

    let scopedSessions = null;
    if (["valet", "valet_attendant"].includes(req.user?.role)) {
      const scope = await getValetAssignmentScope(req.user);
      scopedSessions = await getScopedVehicleSessions(id, scope);
      if (!scopedSessions.length) {
        return res.status(404).json({ success: false, message: "Vehicle not found in your assigned floor." });
      }
    }

    const { data: vehicle, error } = await supabase
      .from("vehicles")
      .select(`
        id,
        customer_id,
        license_plate,
        make,
        model,
        color,
        created_at,
        customer:customers (
          id,
          name,
          phone,
          email
        )
      `)
      .eq("id", id)
      .single();

    if (error || !vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found."
      });
    }

    if (scopedSessions) vehicle.active_sessions = scopedSessions;

    return res.status(200).json({
      success: true,
      vehicle
    });
  } catch (error) {
    console.error("GET VEHICLE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};


module.exports = {
  createVehicle,
  updateVehicle,
  getVehicles,
  getAllVehicles,
  getVehicleById
};
