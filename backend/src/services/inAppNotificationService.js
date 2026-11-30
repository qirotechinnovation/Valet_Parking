const supabase = require("../config/supabase");
const { normalizeRole } = require("../middleware/roleMiddleware");
const { getAreaScope, getValetAssignmentScope } = require("../utils/areaScope");

const uniqueUsers = (users = []) => {
  const map = new Map();
  users.forEach((user) => {
    if (user?.id && user?.auth_user_id && user.is_active !== false) {
      map.set(user.auth_user_id, user);
    }
  });
  return [...map.values()];
};

const getUsersByIds = async (userIds) => {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("users")
    .select("id, auth_user_id, name, email, role, is_active")
    .in("id", ids);
  if (error) throw error;
  return uniqueUsers(data || []);
};

const getAdmins = async () => {
  const { data, error } = await supabase
    .from("users")
    .select("id, auth_user_id, name, email, role, is_active")
    .eq("role", "super_admin")
    .eq("is_active", true);
  if (error) throw error;
  return uniqueUsers(data || []);
};

const getManagersForBranch = async (branchId) => {
  if (!branchId) return [];
  const { data: floors, error: floorError } = await supabase
    .from("parking_floors")
    .select("id")
    .eq("building_id", branchId);
  if (floorError) throw floorError;
  const floorIds = (floors || []).map((floor) => floor.id).filter(Boolean);
  if (!floorIds.length) return [];

  const { data: assignments, error: assignmentError } = await supabase
    .from("manager_assignments")
    .select("manager_id")
    .in("floor_id", floorIds)
    .eq("is_active", true);
  if (assignmentError) throw assignmentError;
  return getUsersByIds((assignments || []).map((row) => row.manager_id));
};

const getBranchFromFloor = async (floorId) => {
  if (!floorId) return null;
  const { data, error } = await supabase
    .from("parking_floors")
    .select("building_id")
    .eq("id", floorId)
    .maybeSingle();
  if (error) throw error;
  return data?.building_id || null;
};

const getSessionLocation = async (sessionId) => {
  if (!sessionId) return { session: null, floorId: null, branchId: null };
  const { data: session, error } = await supabase
    .from("parking_sessions")
    .select("id, parking_slot, parking_position_id, valet_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) throw error;
  if (!session) return { session: null, floorId: null, branchId: null };

  let floorId = null;
  if (session.parking_position_id) {
    const { data: position, error: positionError } = await supabase
      .from("parking_positions")
      .select("parking_system_id")
      .eq("id", session.parking_position_id)
      .maybeSingle();
    if (positionError) throw positionError;
    if (position?.parking_system_id) {
      const { data: system, error: systemError } = await supabase
        .from("parking_systems")
        .select("floor_id")
        .eq("id", position.parking_system_id)
        .maybeSingle();
      if (systemError) throw systemError;
      floorId = system?.floor_id || null;
    }
  }

  if (!floorId && session.parking_slot) {
    const { data: slot, error: slotError } = await supabase
      .from("parking_slots")
      .select("floor_id")
      .eq("slot_number", session.parking_slot)
      .maybeSingle();
    if (slotError) throw slotError;
    floorId = slot?.floor_id || null;
  }

  return {
    session,
    floorId,
    branchId: await getBranchFromFloor(floorId)
  };
};

const getValetUsersForSession = async (sessionId, sessionHint = {}) => {
  const { session, floorId } = await getSessionLocation(sessionId);
  const employeeIds = new Set();
  const assignedValetId = session?.valet_id || sessionHint.valet_id;
  if (assignedValetId) employeeIds.add(assignedValetId);
  // Retrieval requests go only to the valet assigned to the session. If the
  // session has no valet owner, do not fan out to every valet on its floor.
  if (!employeeIds.size || !floorId) return [];
  const { data: activeAssignment, error: activeAssignmentError } = await supabase
    .from("valet_assignments")
    .select("valet_id")
    .eq("valet_id", assignedValetId)
    .eq("floor_id", floorId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (activeAssignmentError) throw activeAssignmentError;
  if (!activeAssignment) return [];

  if (!employeeIds.size) return [];
  const { data: employees, error: employeesError } = await supabase
    .from("employees")
    .select("id, email")
    .in("id", [...employeeIds]);
  if (employeesError) throw employeesError;
  const emails = [...new Set((employees || []).map((employee) => employee.email?.trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return [];
  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, auth_user_id, name, email, role, is_active")
    .in("email", emails)
    .in("role", ["valet", "valet_attendant"]);
  if (usersError) throw usersError;
  return uniqueUsers(users || []);
};

const createInAppNotifications = async ({
  recipients,
  title,
  message,
  notificationType,
  relatedEntityId,
  branchId = null,
  parkingSessionId = null
}) => {
  if (!relatedEntityId || !notificationType || !title || !message) return [];
  const users = uniqueUsers(recipients);
  if (!users.length) return [];
  const rows = users.map((user) => ({
    recipient_type: normalizeRole(user.role),
    recipient_id: user.id,
    recipient_auth_id: user.auth_user_id,
    title,
    message,
    notification_type: notificationType,
    related_entity_id: relatedEntityId,
    branch_id: branchId,
    parking_session_id: parkingSessionId,
    channel: "in_app",
    status: "sent",
    is_read: false,
    sent_at: new Date().toISOString()
  }));

  const { data, error } = await supabase
    .from("notifications")
    .upsert(rows, {
      onConflict: "recipient_auth_id,notification_type,related_entity_id",
      ignoreDuplicates: true
    })
    .select("id, recipient_auth_id");
  if (error) throw error;
  return data || [];
};

const safely = async (eventName, operation) => {
  try {
    return await operation();
  } catch (error) {
    console.warn(`In-app ${eventName} notification failed:`, {
      code: error?.code || null,
      message: String(error?.message || "Notification insert failed").slice(0, 180)
    });
    return [];
  }
};

const notifyIncidentCreated = (incident, reporterUser = null) => safely("incident-created", async () => {
  let branchId = null;
  let parkingSessionId = incident?.parking_session_id || null;
  if (parkingSessionId) {
    branchId = (await getSessionLocation(parkingSessionId)).branchId;
  }
  if (!branchId && reporterUser && ["manager", "parking_admin", "valet", "valet_attendant"].includes(reporterUser.role)) {
    const scope = ["valet", "valet_attendant"].includes(reporterUser.role)
      ? await getValetAssignmentScope(reporterUser)
      : await getAreaScope(reporterUser);
    if (scope?.buildingIds?.length === 1) branchId = scope.buildingIds[0];
  }
  if (!branchId && incident?.reported_by) {
    const { data: assignments, error } = await supabase
      .from("valet_assignments")
      .select("floor:parking_floors ( building_id )")
      .eq("valet_id", incident.reported_by)
      .eq("is_active", true);
    if (error) throw error;
    const branches = [...new Set((assignments || []).map((row) => row.floor?.building_id).filter(Boolean))];
    if (branches.length === 1) branchId = branches[0];
  }
  const recipients = [...await getAdmins(), ...await getManagersForBranch(branchId)];
  const kind = String(incident.incident_type || "other").replace(/[_-]+/g, " ");
  return createInAppNotifications({
    recipients,
    title: "New incident reported",
    message: `${kind}: ${String(incident.description || "").trim()}`,
    notificationType: "incident_created",
    relatedEntityId: incident.id,
    branchId,
    parkingSessionId
  });
});

const notifyManagerAssigned = ({ managerId, branchId }) => safely("manager-assigned", async () => {
  if (!managerId || !branchId) return [];
  const { data: floors, error: floorsError } = await supabase
    .from("parking_floors")
    .select("id")
    .eq("building_id", branchId);
  if (floorsError) throw floorsError;
  const floorIds = (floors || []).map((floor) => floor.id).filter(Boolean);
  if (!floorIds.length) return [];
  const { data: assignments, error: assignmentsError } = await supabase
    .from("manager_assignments")
    .select("manager_id")
    .eq("manager_id", managerId)
    .in("floor_id", floorIds)
    .eq("is_active", true);
  if (assignmentsError) throw assignmentsError;
  if (!assignments?.length) return [];
  const [recipient, branch] = await Promise.all([
    getUsersByIds([managerId]),
    branchId
      ? supabase.from("parking_buildings").select("building_name").eq("id", branchId).maybeSingle()
      : Promise.resolve({ data: null, error: null })
  ]);
  if (branch.error) throw branch.error;
  const branchName = branch.data?.building_name || "a hotel branch";
  return createInAppNotifications({
    recipients: recipient,
    title: "Hotel branch assigned",
    message: `You have been assigned to manage ${branchName}.`,
    notificationType: "hotel_manager_assigned",
    relatedEntityId: branchId,
    branchId
  });
});

const notifyValetAssigned = ({ valetUser, branchId }) => safely("valet-assigned", async () => {
  if (!valetUser?.id || !branchId) return [];
  const [valetRecipients, managers, branch] = await Promise.all([
    getUsersByIds([valetUser.id]),
    getManagersForBranch(branchId),
    supabase.from("parking_buildings").select("building_name").eq("id", branchId).maybeSingle()
  ]);
  if (branch.error) throw branch.error;
  const branchName = branch.data?.building_name || "your assigned hotel branch";
  return createInAppNotifications({
    recipients: [...valetRecipients, ...managers],
    title: "Valet assignment created",
    message: `${valetUser.name || "A valet"} has been assigned to ${branchName}.`,
    notificationType: "valet_assigned",
    relatedEntityId: valetUser.id,
    branchId
  });
});

const notifyJoiningRequest = ({ user, requestedRole, branchId = null }) => safely("joining-request", async () => {
  const recipients = await getAdmins();
  if (requestedRole === "valet" && branchId) {
    recipients.push(...await getManagersForBranch(branchId));
  }
  const branch = branchId
    ? await supabase.from("parking_buildings").select("building_name").eq("id", branchId).maybeSingle()
    : { data: null, error: null };
  if (branch.error) throw branch.error;
  const label = requestedRole === "manager" ? "Manager" : "Valet";
  const branchText = branch.data?.building_name ? ` for ${branch.data.building_name}` : "";
  return createInAppNotifications({
    recipients,
    title: `${label} joining request`,
    message: `${user.name || "A staff member"} submitted a ${label.toLowerCase()} joining request${branchText}.`,
    notificationType: requestedRole === "manager" ? "manager_joining_request" : "valet_joining_request",
    relatedEntityId: user.id,
    branchId
  });
});

const notifyRetrievalRequested = (sessionId) => safely("retrieval-requested", async () => {
  const { session, branchId } = await getSessionLocation(sessionId);
  if (!session) return [];
  const recipients = await getValetUsersForSession(sessionId, session);
  return createInAppNotifications({
    recipients,
    title: "Vehicle retrieval requested",
    message: "A customer has requested retrieval of a vehicle assigned to you.",
    notificationType: "retrieval_requested",
    relatedEntityId: sessionId,
    branchId,
    parkingSessionId: sessionId
  });
});

module.exports = {
  createInAppNotifications,
  notifyIncidentCreated,
  notifyManagerAssigned,
  notifyValetAssigned,
  notifyJoiningRequest,
  notifyRetrievalRequested,
  safely,
  getManagersForBranch,
  getAdmins
};
