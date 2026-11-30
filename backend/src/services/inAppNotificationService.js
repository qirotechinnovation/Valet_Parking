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
      .select("system_id")
      .eq("id", session.parking_position_id)
      .maybeSingle();
    if (positionError) throw positionError;
    if (position?.system_id) {
      const { data: system, error: systemError } = await supabase
        .from("parking_systems")
        .select("floor_id")
        .eq("id", position.system_id)
        .maybeSingle();
      if (systemError) throw systemError;
      floorId = system?.floor_id || null;
    }
  }

  if (!floorId && session.parking_slot) {
    const { data: slots, error: slotsError } = await supabase
      .from("parking_slots")
      .select("floor_id")
      .eq("slot_number", session.parking_slot);
    if (slotsError) throw slotsError;

    if (slots?.length === 1) {
      floorId = slots[0].floor_id || null;
    } else if (slots?.length > 1 && session.valet_id) {
      // Slot labels can repeat between branches. Resolve the session's floor
      // using its assigned Valet's active assignment instead of assuming the
      // slot number is globally unique.
      const { data: assignments, error: assignmentsError } = await supabase
        .from("valet_assignments")
        .select("floor_id")
        .eq("valet_id", session.valet_id)
        .eq("is_active", true);
      if (assignmentsError) throw assignmentsError;
      const assignedFloors = new Set((assignments || []).map((row) => row.floor_id).filter(Boolean));
      const matchingSlots = (slots || []).filter((slot) => assignedFloors.has(slot.floor_id));
      if (matchingSlots.length === 1) floorId = matchingSlots[0].floor_id;
    }
  }

  return {
    session,
    floorId,
    branchId: await getBranchFromFloor(floorId)
  };
};

const getValetUsersForSession = async (session, floorId = null) => {
  const assignedValetId = session?.valet_id;
  // Retrieval requests go only to the valet assigned to the session. If the
  // session has no valet owner, do not fan out to every valet on its floor.
  if (!assignedValetId) {
    return { users: [], branchId: null, reason: "session_has_no_assigned_valet" };
  }
  if (!floorId) {
    return { users: [], branchId: null, reason: "session_floor_not_resolved" };
  }
  let assignmentQuery = supabase
    .from("valet_assignments")
    .select("valet_id, floor_id, floor:parking_floors ( building_id )")
    .eq("valet_id", assignedValetId)
    .eq("is_active", true)
    .limit(1);
  assignmentQuery = assignmentQuery.eq("floor_id", floorId);
  const { data: activeAssignment, error: activeAssignmentError } = await assignmentQuery.maybeSingle();
  if (activeAssignmentError) throw activeAssignmentError;
  if (!activeAssignment) {
    return { users: [], branchId: null, reason: "active_valet_assignment_not_found" };
  }

  const { data: employees, error: employeesError } = await supabase
    .from("employees")
    .select("id, email")
    .eq("id", assignedValetId)
    .limit(1);
  if (employeesError) throw employeesError;
  const emails = [...new Set((employees || []).map((employee) => employee.email?.trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) {
    return { users: [], branchId: null, reason: "assigned_employee_email_not_found" };
  }
  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, auth_user_id, name, email, role, is_active")
    .in("email", emails)
    .in("role", ["valet", "valet_attendant"]);
  if (usersError) throw usersError;
  const usersWithAuth = uniqueUsers(users || []);
  const branchId = activeAssignment.floor?.building_id || null;
  return {
    users: usersWithAuth,
    branchId,
    reason: !usersWithAuth.length
      ? "active_auth_user_mapping_not_found"
      : !branchId
        ? "assigned_valet_branch_not_found"
        : null
  };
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

const notifyRetrievalRequested = async (sessionId) => {
  let phase = "session_lookup";
  try {
    const location = await getSessionLocation(sessionId);
    const { session, branchId: sessionBranchId, floorId } = location;
    if (!session) {
      console.error("Retrieval notification skipped:", {
        phase,
        reason: "parking_session_not_found",
        sessionId
      });
      return { success: false, reason: "parking_session_not_found" };
    }

    phase = "recipient_resolution";
    const {
      users: recipients,
      branchId: assignmentBranchId,
      reason: recipientReason
    } = await getValetUsersForSession(session, floorId);
    if (
      !recipients.length ||
      !sessionBranchId ||
      !assignmentBranchId ||
      sessionBranchId !== assignmentBranchId
    ) {
      console.error("Retrieval notification recipient not resolved:", {
        phase,
        reason: recipientReason || (!recipients.length
          ? "assigned_valet_user_not_found"
          : !assignmentBranchId
            ? "assigned_valet_branch_not_found"
            : !sessionBranchId
              ? "session_branch_not_resolved"
              : "session_and_valet_branch_mismatch"),
        sessionId,
        assignedValetPresent: Boolean(session.valet_id),
        floorResolved: Boolean(floorId)
      });
      return { success: false, reason: recipientReason || "assigned_valet_user_not_found" };
    }

    phase = "notification_insert";
    const inserted = await createInAppNotifications({
      recipients,
      title: "Vehicle retrieval requested",
      message: "A customer has requested retrieval of a vehicle assigned to you.",
      notificationType: "retrieval_requested",
      relatedEntityId: sessionId,
      branchId: sessionBranchId,
      parkingSessionId: sessionId
    });
    return { success: true, createdCount: inserted.length };
  } catch (error) {
    console.error("Retrieval notification creation failed:", {
      phase,
      code: error?.code || null,
      message: String(error?.message || "Unknown notification error").slice(0, 200),
      sessionId
    });
    return { success: false, reason: "notification_creation_failed" };
  }
};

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
