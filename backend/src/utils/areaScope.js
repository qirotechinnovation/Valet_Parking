const supabase = require("../config/supabase");

/**
 * Area scope of the logged-in user.
 *  - super_admin: unrestricted  -> { unrestricted: true, floorIds: null, buildingIds: null, buildingId: null, slotNumbers: null }
 *  - manager / parking_admin:   only the hotel branch(es) and floors assigned to them
 *  - anyone else: empty scope
 */
const getAreaScope = async (user) => {
  if (!user) {
    return { unrestricted: false, floorIds: [], buildingIds: [], buildingId: null, slotNumbers: [] };
  }

  if (user.role === "super_admin") {
    return { unrestricted: true, floorIds: null, buildingIds: null, buildingId: null, slotNumbers: null };
  }

  if (user.role === "valet" || user.role === "valet_attendant") {
    const scope = await getValetAssignmentScope(user);
    return {
      unrestricted: false,
      floorIds: scope.floorIds,
      buildingIds: scope.buildingIds,
      buildingId: scope.buildingIds[0] || null,
      slotNumbers: scope.slotNumbers,
      valetId: scope.employeeId || null
    };
  }

  if (user.role !== "manager" && user.role !== "parking_admin") {
    return { unrestricted: false, floorIds: [], buildingIds: [], buildingId: null, slotNumbers: [] };
  }

  // 1. Fetch manager assignments (active first)
  const { data, error } = await supabase
    .from("manager_assignments")
    .select(`
      floor_id,
      floor:parking_floors (
        id,
        building_id
      )
    `)
    .eq("manager_id", user.id)
    .eq("is_active", true);

  if (error) throw error;

  let directFloorIds = (data || []).map((row) => row.floor_id).filter(Boolean);
  let rawBuildingIds = [
    ...new Set(
      (data || [])
        .map((row) => row.floor?.building_id)
        .filter(Boolean)
    )
  ];

  // A manager has one assigned branch. Prefer the branch persisted on their
  // user profile over stale floor assignments left from an earlier branch.
  let primaryBuildingId = user.assigned_hotel_id || rawBuildingIds[0] || null;

  // Fallback 1: check any manager_assignments (even if is_active was false)
  if (!primaryBuildingId) {
    const { data: anyMa } = await supabase
      .from("manager_assignments")
      .select(`
        floor_id,
        floor:parking_floors ( id, building_id )
      `)
      .eq("manager_id", user.id)
      .limit(1)
      .maybeSingle();

    if (anyMa?.floor?.building_id) {
      primaryBuildingId = anyMa.floor.building_id;
    }
  }

  // Fallback 2: use the authenticated user's persisted branch assignment.
  // This is also populated by the manager dashboard when the branch is
  // assigned directly to the user profile rather than through a floor row.
  if (!primaryBuildingId && user.assigned_hotel_id) {
    primaryBuildingId = user.assigned_hotel_id;
  }

  // Fallback 3: check the employee profile for an assigned hotel
  if (!primaryBuildingId && user.email) {
    const { data: emp } = await supabase
      .from("employees")
      .select("assigned_hotel_id")
      .eq("email", user.email)
      .maybeSingle();

    if (emp?.assigned_hotel_id) {
      primaryBuildingId = emp.assigned_hotel_id;
    }
  }

  // A manager operates exclusively their single assigned hotel branch
  const buildingIds = primaryBuildingId ? [primaryBuildingId] : [];

  // Include all floors belonging to the manager's assigned hotel branch
  let allFloorIds = [];
  if (primaryBuildingId) {
    const { data: bFloors, error: floorsError } = await supabase
      .from("parking_floors")
      .select("id, floor_name, floor_number")
      .eq("building_id", primaryBuildingId);
    if (floorsError) throw floorsError;

    if (bFloors && bFloors.length > 0) {
      allFloorIds = bFloors.map((f) => f.id);
    }
  } else if (directFloorIds.length > 0) {
    allFloorIds = directFloorIds;
  }

  // Pre-load existing slot numbers for fast session / bay queries. Scope
  // resolution is read-only: floors and slots are created only by Configure.
  let slotNumbers = [];
  if (allFloorIds.length > 0) {
    const { data: slots, error: slotsError } = await supabase
      .from("parking_slots")
      .select("id, slot_number")
      .in("floor_id", allFloorIds);
    if (slotsError) throw slotsError;

    slotNumbers = (slots || []).map((s) => s.slot_number).filter(Boolean);
  }

  return {
    unrestricted: false,
    floorIds: allFloorIds,
    buildingIds,
    buildingId: buildingIds[0] || null,
    slotNumbers
  };
};

/** Resolve a valet's assigned branch from the active post, then include every floor in that branch. */
const getValetAssignmentScope = async (user) => {
  if (!user?.email) {
    return { employeeId: null, floorIds: [], buildingIds: [], slotNumbers: [] };
  }

  const { data: employee, error: employeeError } = await supabase
    .from("employees")
    .select("id")
    .eq("email", user.email)
    .in("role", ["valet", "valet_attendant"])
    .maybeSingle();

  if (employeeError) throw employeeError;
  if (!employee) {
    return { employeeId: null, floorIds: [], buildingIds: [], slotNumbers: [] };
  }

  const { data: assignments, error: assignmentError } = await supabase
    .from("valet_assignments")
    .select("floor_id, floor:parking_floors ( id, building_id )")
    .eq("valet_id", employee.id)
    .eq("is_active", true);

  if (assignmentError) throw assignmentError;

  const validAssignments = (assignments || []).filter(
    (assignment) => assignment.floor?.id && assignment.floor?.building_id
  );
  const buildingIds = [...new Set(validAssignments.map((assignment) => assignment.floor.building_id))];

  // A valet is assigned to one branch. Fail closed if legacy/inconsistent data
  // points at more than one branch instead of exposing floors across hotels.
  if (buildingIds.length !== 1) {
    return { employeeId: employee.id, floorIds: [], buildingIds: [], slotNumbers: [] };
  }

  const { data: branchFloors, error: floorsError } = await supabase
    .from("parking_floors")
    .select("id")
    .eq("building_id", buildingIds[0]);

  if (floorsError) throw floorsError;
  const floorIds = [...new Set((branchFloors || []).map((floor) => floor.id).filter(Boolean))];

  let slotNumbers = [];
  if (floorIds.length) {
    const { data: slots, error: slotsError } = await supabase
      .from("parking_slots")
      .select("slot_number, floor_id")
      .in("floor_id", floorIds);

    if (slotsError) throw slotsError;
    slotNumbers = [...new Set((slots || [])
      .filter((slot) => floorIds.includes(slot.floor_id))
      .map((slot) => slot.slot_number)
      .filter(Boolean))];
  }

  return { employeeId: employee.id, floorIds, buildingIds, slotNumbers };
};

/** Confirm a session is owned by this valet and belongs to their active branch. */
const sessionInValetScope = async (session, scope) => {
  if (!session || !scope?.employeeId || !scope.floorIds?.length) return false;
  if (session.valet_id !== scope.employeeId) return false;

  let slotIsScoped = null;
  if (session.parking_slot) {
    slotIsScoped = scope.slotNumbers.includes(session.parking_slot);
    if (!slotIsScoped) return false;
  }

  let positionIsScoped = null;
  if (session.parking_position_id) {
    const { data: position, error } = await supabase
      .from("parking_positions")
      .select("parking_system:parking_systems ( floor_id )")
      .eq("id", session.parking_position_id)
      .maybeSingle();
    if (error) throw error;
    positionIsScoped = scope.floorIds.includes(position?.parking_system?.floor_id);
    if (!positionIsScoped) return false;
  }

  // Unslotted and completed sessions remain private to their owner. The
  // employee's active assignment supplies the branch scope in those states.
  return true;
};

const floorInScope = (scope, floorId) =>
  scope.unrestricted || (Boolean(floorId) && scope.floorIds.includes(floorId));

/** Limit a supabase query on a table with a floor_id column to the scope. */
const applyFloorScope = (query, scope, column = "floor_id") => {
  if (scope.unrestricted) return query;
  if (scope.floorIds.length === 0) {
    // impossible id -> empty result without a special case for callers
    return query.eq(column, "00000000-0000-0000-0000-000000000000");
  }
  return query.in(column, scope.floorIds);
};

/** The floor a valet (users row) currently works on, via employees.email. */
const getValetPost = async (user) => {
  const { data: employee, error: employeeError } = await supabase
    .from("employees")
    .select("id")
    .eq("email", user.email)
    .eq("role", "valet")
    .maybeSingle();

  if (employeeError) throw employeeError;
  if (!employee) return null;

  const { data, error: assignmentError } = await supabase
    .from("valet_assignments")
    .select(`
      id, floor_id, post_id, assigned_at,
      post:valet_posts ( id, post_name, capacity, gate:parking_gates ( id, gate_name, gate_type, side ) ),
      floor:parking_floors ( id, floor_name, floor_number, building_id, building:parking_buildings ( id, building_name ) )
    `)
    .eq("valet_id", employee.id)
    .eq("is_active", true)
    .order("assigned_at", { ascending: false });

  if (assignmentError) throw assignmentError;

  const assignments = data || [];
  const buildingIds = [...new Set(assignments.map((assignment) => assignment.floor?.building_id).filter(Boolean))];
  if (buildingIds.length !== 1 || !assignments.length) return { employee_id: employee.id };

  const assignment = assignments
    .filter((item) => item.floor?.building_id === buildingIds[0])
    .sort((a, b) => Number(a.floor?.floor_number ?? 0) - Number(b.floor?.floor_number ?? 0))[0];
  return assignment ? { ...assignment, employee_id: employee.id } : { employee_id: employee.id };
};

module.exports = {
  getAreaScope,
  floorInScope,
  applyFloorScope,
  getValetPost,
  getValetAssignmentScope,
  sessionInValetScope
};
