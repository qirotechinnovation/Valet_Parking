
const supabase = require("../config/supabase");
const { getAreaScope } = require("../utils/areaScope");
const { notifyManagerAssigned, notifyValetAssigned } = require("../services/inAppNotificationService");

const allowedRoles = [
  "super_admin",
  "manager",
  "valet",
];

const findEmployeeByEmail = async (email) => {
  if (!email) return null;

  const {
    data,
    error
  } = await supabase
    .from("employees")
    .select("id, name, role, phone, email, is_active")
    .eq("email", email)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
};

const findEmployeeByPhone = async (phone) => {
  if (!phone) return null;

  const {
    data,
    error
  } = await supabase
    .from("employees")
    .select("id, name, role, phone, email, is_active")
    .eq("phone", phone)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
};

const syncValetEmployee = async ({
  name,
  email,
  phone,
  is_active
}) => {
  if (!phone) {
    throw new Error(
      "Phone number is required for valet staff."
    );
  }

  const employeeByPhone =
    await findEmployeeByPhone(phone);

  const employeeByEmail =
    await findEmployeeByEmail(email);

  if (
    employeeByPhone &&
    employeeByEmail &&
    employeeByPhone.id !== employeeByEmail.id
  ) {
    const error = new Error(
      "The phone number and email already belong to different employee records."
    );

    error.statusCode = 409;

    throw error;
  }

  const existingEmployee =
    employeeByPhone || employeeByEmail;

  if (existingEmployee) {
    const {
      data: employee,
      error
    } = await supabase
      .from("employees")
      .update({
        name,
        role: "valet",
        phone,
        email,
        is_active
      })
      .eq("id", existingEmployee.id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    return employee;
  }

  const {
    data: employee,
    error
  } = await supabase
    .from("employees")
    .insert([
      {
        name,
        role: "valet",
        phone,
        email,
        is_active
      }
    ])
    .select()
    .single();

  if (error) {
    throw error;
  }

  return employee;
};

const getEmployeeByEmail = async (email) => {
  if (!email) return null;

  const {
    data,
    error
  } = await supabase
    .from("employees")
    .select("id, name, role, phone, email, is_active")
    .eq("email", email)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
};

const createStaff = async (req, res) => {
  let authUserId = null;
  let createdUserId = null;
  let createdEmployeeId = null;

  try {
    const {
      name,
      email,
      password,
      role,
      phone,
      hotel_id,
      floor_id,
      block_id,
      position_name,
    } = req.body;

    if (
      !name ||
      !email ||
      !password ||
      !role
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Name, email, password and role are required."
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff role."
      });
    }

    let targetHotelId = hotel_id;
    let selectedValetBlock = null;
    if (req.user?.role === "manager") {
      if (role !== "valet") {
        return res.status(403).json({
          success: false,
          message: "Managers can only add valet staff to their branch."
        });
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from("manager_assignments")
        .select("floor:parking_floors ( building_id )")
        .eq("manager_id", req.user.id)
        .eq("is_active", true);

      if (assignmentError) throw assignmentError;

      const buildingIds = [
        ...new Set((assignments || []).map((assignment) => assignment.floor?.building_id).filter(Boolean))
      ];

      if (buildingIds.length !== 1) {
        return res.status(403).json({
          success: false,
          message: buildingIds.length
            ? "Your account must be assigned to one branch before adding staff."
            : "Your account is not assigned to a branch."
        });
      }

      targetHotelId = buildingIds[0];
    }

    if (role === "valet" && !phone) {
      return res.status(400).json({
        success: false,
        message:
          "Phone number is required for valet staff."
      });
    }

    if (role === "valet") {
      const existingEmployeeByPhone =
        await findEmployeeByPhone(phone);

      if (existingEmployeeByPhone) {
        return res.status(409).json({
          success: false,
          message:
            "An employee with this phone number already exists."
        });
      }

      const existingEmployeeByEmail =
        await findEmployeeByEmail(email);

      if (existingEmployeeByEmail) {
        return res.status(409).json({
          success: false,
          message:
            "An employee with this email already exists."
        });
      }
    }

    if (role === "valet" && floor_id) {
      if (!targetHotelId) {
        return res.status(400).json({
          success: false,
          message: "A hotel branch is required to assign a valet floor."
        });
      }

      if (block_id) {
        const { data: block, error: blockError } = await supabase
          .from("parking_areas")
          .select("id, floor_id, block_code")
          .eq("id", block_id)
          .eq("floor_id", floor_id)
          .maybeSingle();
        if (blockError) throw blockError;
        if (!block) {
          return res.status(400).json({
            success: false,
            message: "The selected block does not belong to the selected floor."
          });
        }
        selectedValetBlock = block;
      }

      const { data: selectedFloor, error: selectedFloorError } = await supabase
        .from("parking_floors")
        .select("id, floor_name")
        .eq("id", floor_id)
        .eq("building_id", targetHotelId)
        .maybeSingle();

      if (selectedFloorError) throw selectedFloorError;
      if (!selectedFloor) {
        return res.status(400).json({
          success: false,
          message: "The selected floor does not belong to the selected hotel branch."
        });
      }

      // Check if this floor is already assigned to an active valet
      const { data: existingFloorAssignments, error: existingAssignError } = await supabase
        .from("valet_assignments")
        .select("id, valet_id, is_active")
        .eq("floor_id", floor_id)
        .eq("is_active", true);

      if (existingAssignError) throw existingAssignError;

      if (existingFloorAssignments && existingFloorAssignments.length > 0) {
        let valetName = "";
        try {
          const { data: emp } = await supabase
            .from("employees")
            .select("name")
            .eq("id", existingFloorAssignments[0].valet_id)
            .maybeSingle();
          if (emp?.name) valetName = ` (${emp.name})`;
        } catch (_) {}

        return res.status(409).json({
          success: false,
          message: `Floor "${selectedFloor.floor_name || "selected floor"}" is already assigned to active valet${valetName}. Duplicate valet assignments to the same floor are not allowed.`
        });
      }
    }
    if (role === "valet" && block_id && !floor_id) {
      return res.status(400).json({
        success: false,
        message: "Select a floor before assigning a block."
      });
    }

    const {
      data: authData,
      error: authError
    } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true
    });

    if (authError) {
      return res.status(400).json({
        success: false,
        message: authError.message
      });
    }

    authUserId = authData.user.id;

    const {
      data: user,
      error: userError
    } = await supabase
      .from("users")
      .insert([
        {
          auth_user_id: authData.user.id,
          name,
          email,
          role,
          phone: phone || null,
          approval_status: "approved"
        }
      ])
      .select()
      .single();

    if (userError) {
      await supabase.auth.admin.deleteUser(
        authUserId
      );

      return res.status(400).json({
        success: false,
        message: userError.message
      });
    }

    createdUserId = user.id;

    let employee = null;

    if (role === "valet") {
      try {
        employee =
          await syncValetEmployee({
            name,
            email,
            phone,
            is_active: true
          });
        createdEmployeeId = employee?.id || null;
      } catch (employeeError) {
        await supabase
          .from("users")
          .delete()
          .eq("id", createdUserId);

        await supabase.auth.admin.deleteUser(
          authUserId
        );

        if (employeeError.statusCode === 409) {
          return res.status(409).json({
            success: false,
            message: employeeError.message
          });
        }

        return res.status(400).json({
          success: false,
          message:
            employeeError.message ||
            "Failed to create valet employee record."
        });
      }
    }

    if (targetHotelId) {
      try {
        let { data: floors, error: floorsError } = await supabase
          .from("parking_floors")
          .select("id, floor_number")
          .eq("building_id", targetHotelId)
          .order("floor_number", { ascending: true });

        if (floorsError) throw floorsError;

        // Staff creation must not provision infrastructure. Floors and slots
        // are created only by the explicit Configure save action.
        if (floors && floors.length > 0) {
          const assignedFloor = floor_id
            ? floors.find((floor) => floor.id === floor_id)
            : floors.find((floor) => Number(floor.floor_number) >= 0) || floors[0];
          const assignedFloorId = assignedFloor?.id;
          if (role === "valet" && !assignedFloorId) {
            throw new Error("The selected floor is no longer available for this hotel branch.");
          }
          if (role === "manager" || role === "parking_admin") {
            // Deactivate any existing manager assignments for this hotel branch
            await supabase
              .from("manager_assignments")
              .update({ is_active: false })
              .in("floor_id", floors.map((f) => f.id));

            // Assign this manager to ALL floors of this hotel branch
            const managerRecords = floors.map((f) => ({
              manager_id: user.id,
              floor_id: f.id,
              assigned_by: req.user?.id || null,
              is_active: true
            }));
            const { error: managerAssignmentError } = await supabase.from("manager_assignments").insert(managerRecords);
            if (managerAssignmentError) throw managerAssignmentError;
          } else if (role === "valet" && employee?.id) {
            const positionName = String(position_name || "").trim();
            let targetPostName = [
              selectedValetBlock ? `Block ${selectedValetBlock.block_code}` : "",
              positionName
            ].filter(Boolean).join(" · ") || "Main Post";
            const slotId = req.body.slot_id;
            if (slotId) {
              try {
                const { data: slot } = await supabase
                  .from("parking_slots")
                  .select("id, slot_number, status")
                  .eq("id", slotId)
                  .maybeSingle();
                if (slot) {
                  targetPostName = `Slot ${slot.slot_number}`;
                  await supabase
                    .from("parking_slots")
                    .update({ status: "assigned" })
                    .eq("id", slot.id);
                }
              } catch (slotErr) {
                console.warn("Slot assignment warning:", slotErr.message);
              }
            }

            let { data: post, error: postError } = await supabase
              .from("valet_posts")
              .select("id")
              .eq("floor_id", assignedFloorId)
              .ilike("post_name", targetPostName)
              .limit(1)
              .maybeSingle();

            if (postError) throw postError;

            if (!post) {
              const { data: newPost, error: newPostError } = await supabase
                .from("valet_posts")
                .insert([{ floor_id: assignedFloorId, post_name: targetPostName }])
                .select()
                .single();
              if (newPostError) throw newPostError;
              post = newPost;
            }

            if (!post) {
              throw new Error("Unable to find or create a valet post for this branch.");
            }

            const { error: valetAssignmentError } = await supabase
              .from("valet_assignments")
              .insert([{
                valet_id: employee.id,
                floor_id: assignedFloorId,
                post_id: post.id,
                assigned_by: req.user?.id || null,
                is_active: true
              }]);
            if (valetAssignmentError) throw valetAssignmentError;
          }
        }
      } catch (assignErr) {
        console.error("Auto hotel assign error:", assignErr);
        throw assignErr;
      }
    }

    if (["manager", "parking_admin"].includes(role) && targetHotelId) {
      await notifyManagerAssigned({ managerId: user.id, branchId: targetHotelId });
    } else if (role === "valet" && targetHotelId) {
      await notifyValetAssigned({ valetUser: user, branchId: targetHotelId });
    }

    return res.status(201).json({
      success: true,
      message:
        "Staff member created successfully.",
      user,
      employee
    });
  } catch (error) {
    console.error(
      "Create staff error:",
      error
    );

    if (createdEmployeeId) {
      await supabase
        .from("valet_assignments")
        .delete()
        .eq("valet_id", createdEmployeeId);
      await supabase
        .from("employees")
        .delete()
        .eq("id", createdEmployeeId);
    }

    if (createdUserId) {
      await supabase
        .from("users")
        .delete()
        .eq("id", createdUserId);
    }

    if (authUserId) {
      await supabase.auth.admin.deleteUser(
        authUserId
      );
    }

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Internal server error."
    });
  }
};

const getAllStaff = async (req, res) => {
  try {
    const hotelId = req.query.hotelId || req.query.building_id;
    const roleFilter = req.query.role;
    const requestedStaffRoles = req.query.staffScope === "infra_management"
      ? ["manager", "valet"]
      : [
          "super_admin",
          "manager",
          "parking_admin",
          "valet_attendant",
          "reception_security",
          "valet",
          "cashier"
        ];

    let { data: users, error } = await supabase
      .from("users")
      .select(
        "id, name, email, phone, role, created_at, auth_user_id, is_active, approval_status, admin_approval_status, manager_approval_status, approved_by, approved_by_role, approved_at"
      )
      .in("role", requestedStaffRoles)
      .order("created_at", {
        ascending: false
      });

    const missingApprovalMetadataColumn = error && error.code === "42703" &&
      /approved_by|approved_by_role|approved_at/i.test(error.message || "");
    if (missingApprovalMetadataColumn) {
      const approvalResult = await supabase
        .from("users")
        .select("id, name, email, phone, role, created_at, auth_user_id, is_active, approval_status, admin_approval_status, manager_approval_status")
        .in("role", requestedStaffRoles)
        .order("created_at", { ascending: false });
      users = (approvalResult.data || []).map((user) => ({
        ...user,
        approved_by: null,
        approved_by_role: null,
        approved_at: null,
      }));
      error = approvalResult.error;
    }

    // Older Supabase databases may not have had the staff approval migration
    // applied yet. Keep the staff directory available using the legacy
    // is_active field while clearly deriving its best available status.
    const missingApprovalStatusColumn =
      error &&
      (error.code === "42703" ||
        /approval_status.*does not exist|column .*approval_status/i.test(error.message || ""));

    if (missingApprovalStatusColumn) {
      const legacyResult = await supabase
        .from("users")
        .select("id, name, email, phone, role, created_at, auth_user_id, is_active")
        .in("role", requestedStaffRoles)
        .order("created_at", { ascending: false });

      users = (legacyResult.data || []).map((user) => ({
        ...user,
        approval_status: user.is_active ? "approved" : "pending",
        admin_approval_status: user.is_active ? "accepted" : "pending",
        manager_approval_status: user.is_active ? "accepted" : "pending"
      }));
      error = legacyResult.error;
    }

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    if (req.query.staffScope === "infra_management") {
      users = (users || []).filter((user) => ["manager", "valet"].includes(user.role));
    }

    const userNamesById = new Map((users || []).map((user) => [user.id, user.name]));

    // Include inactive assignments so pending and deactivated staff retain their branch mapping.
    const [managerAssignRes, valetAssignRes] = await Promise.all([
      supabase
        .from("manager_assignments")
        .select(`
          manager_id,
          is_active,
          floor:parking_floors (
            id,
            floor_name,
            building:parking_buildings ( id, building_name )
          )
        `),
      supabase
        .from("valet_assignments")
        .select(`
          valet_id,
          is_active,
          post:valet_posts ( id, post_name ),
          floor:parking_floors (
            id,
            floor_name,
            building:parking_buildings ( id, building_name )
          )
        `)
    ]);

    const managerAssignments = managerAssignRes.data || [];
    const valetAssignments = valetAssignRes.data || [];

    let staff = await Promise.all(
      (users || []).map(async (user) => {
        let phone = user.phone || null;
        let employee_id = null;
        let employee_is_active = null;

        if (user.role === "valet") {
          const employee = await getEmployeeByEmail(user.email);
          phone = employee?.phone || phone;
          employee_id = employee?.id || null;
          employee_is_active = employee?.is_active ?? null;
        }

        // Determine hotel association
        let hotel_id = null;
        let hotel_name = "Unassigned";
        let floor_id = null;
        let floor_name = null;
        let post_name = null;

        if (user.role === "manager" || user.role === "parking_admin") {
          const userAssignments = managerAssignments
            .filter((a) => a.manager_id === user.id)
            .sort((a, b) => Number(b.is_active) - Number(a.is_active));
          const ma = userAssignments[0];
          if (ma?.floor?.building) {
            hotel_id = ma.floor.building.id;
            hotel_name = ma.floor.building.building_name;
            floor_id = ma.floor.id;
            // A manager is assigned to every level in one branch. Restrict the
            // displayed levels to that branch and deduplicate repeated rows
            // left by older reassignments.
            const floorsByName = new Map();
            userAssignments
              .filter((assignment) => assignment.floor?.building?.id === hotel_id)
              .forEach((assignment) => {
                const name = String(assignment.floor?.floor_name || "").trim();
                if (name) {
                  const key = name.toLocaleLowerCase();
                  if (!floorsByName.has(key)) floorsByName.set(key, name);
                }
              });
            const floorNames = [...floorsByName.values()];
            floor_name = floorNames.length > 0 ? floorNames.join(", ") : ma.floor.floor_name;
          }
        } else if (user.role === "valet" && employee_id) {
          const userValetAssignments = valetAssignments
            .filter((a) => a.valet_id === employee_id)
            .sort((a, b) => Number(b.is_active) - Number(a.is_active));
          const va = userValetAssignments[0];
          if (va?.floor?.building) {
            hotel_id = va.floor.building.id;
            hotel_name = va.floor.building.building_name;
            floor_id = va.floor.id;
            floor_name = va.floor.floor_name;
          }
          post_name = va?.post?.post_name || null;
        }

        return {
          ...user,
          approved_by_name: user.approved_by ? userNamesById.get(user.approved_by) || null : null,
          phone,
          employee_id,
          employee_is_active,
          hotel_id,
          hotel_name,
          floor_id,
          floor_name,
          post_name
        };
      })
    );

    // If caller is a manager or parking_admin, they should ONLY see staff from their own hotel branch!
    if (req.user?.role === "manager" || req.user?.role === "parking_admin") {
      const scope = await getAreaScope(req.user);
      if (scope.buildingId) {
        staff = staff.filter(
          (s) => s.hotel_id === scope.buildingId && s.approval_status !== "rejected"
        );
      } else {
        staff = [];
      }
    } else if (hotelId && hotelId !== "all") {
      staff = staff.filter((s) => s.hotel_id === hotelId);
    }

    if (roleFilter && roleFilter !== "all") {
      if (roleFilter === "manager") {
        staff = staff.filter((s) => s.role === "manager" || s.role === "parking_admin");
      } else {
        staff = staff.filter((s) => s.role === roleFilter);
      }
    }

    return res.status(200).json({
      success: true,
      count: staff.length,
      users: staff
    });
  } catch (error) {
    console.error(
      "Get staff error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const getStaffById = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      data: user,
      error
    } = await supabase
      .from("users")
      .select(
        "id, name, email, phone, role, created_at, auth_user_id, is_active, approval_status"
      )
      .eq("id", id)
      .single();

    if (error || !user) {
      return res.status(404).json({
        success: false,
        message: "Staff member not found."
      });
    }

    let employee = null;

    if (user.role === "valet") {
      employee =
        await getEmployeeByEmail(user.email);
    }

    return res.status(200).json({
      success: true,
      user: {
        ...user,
        phone: employee?.phone || null,
        employee_id: employee?.id || null,
        employee_is_active:
          employee?.is_active ?? null
      }
    });
  } catch (error) {
    console.error(
      "Get staff error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const updateStaff = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      role,
      phone
    } = req.body;

    const {
      data: existingUser,
      error: existingUserError
    } = await supabase
      .from("users")
      .select(
        "id, name, email, role, is_active, approval_status, admin_approval_status, manager_approval_status"
      )
      .eq("id", id)
      .single();

    if (
      existingUserError ||
      !existingUser
    ) {
      return res.status(404).json({
        success: false,
        message: "Staff member not found."
      });
    }

    if (!name || !role) {
      return res.status(400).json({
        success: false,
        message:
          "Name and role are required."
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff role."
      });
    }

    if (
      role === "valet" &&
      !phone &&
      existingUser.role !== "valet"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Phone number is required when assigning the valet role."
      });
    }

    const hotel_id = req.body.hotel_id;
    const requestedFloorId = req.body.floor_id;
    const requestedBlockId = req.body.block_id;
    let validatedValetFloor = null;
    let validatedValetBlock = null;
    if (role === "valet" && hotel_id) {
      let floorQuery = supabase
        .from("parking_floors")
        .select("id, building_id")
        .eq("building_id", hotel_id);
      if (requestedFloorId) {
        floorQuery = floorQuery.eq("id", requestedFloorId);
      } else {
        floorQuery = floorQuery.order("floor_number", { ascending: true }).limit(1);
      }

      const { data: targetFloor, error: floorError } = await floorQuery.maybeSingle();
      if (floorError) {
        return res.status(400).json({ success: false, message: floorError.message });
      }
      if (!targetFloor) {
        return res.status(400).json({
          success: false,
          message: requestedFloorId
            ? "The selected floor does not belong to the selected hotel branch. Refresh the branch and floor choices, then try again."
            : "No parking floor is configured for the selected hotel branch. Configure a floor before assigning this Valet."
        });
      }
      validatedValetFloor = targetFloor;
    }

    if (role === "valet" && requestedBlockId) {
      if (!requestedFloorId) {
        return res.status(400).json({ success: false, message: "Select a floor before assigning a block." });
      }
      const { data: block, error: blockError } = await supabase
        .from("parking_areas")
        .select("id, floor_id, block_code")
        .eq("id", requestedBlockId)
        .eq("floor_id", requestedFloorId)
        .maybeSingle();
      if (blockError) return res.status(400).json({ success: false, message: blockError.message });
      if (!block || !validatedValetFloor) {
        return res.status(400).json({ success: false, message: "The selected block does not belong to the selected floor." });
      }
      validatedValetBlock = block;
    }

    const {
      data: user,
      error
    } = await supabase
      .from("users")
      .update({
        name,
        role
      })
      .eq("id", id)
      .select()
      .single();

    if (error || !user) {
      return res.status(400).json({
        success: false,
        message:
          error?.message ||
          "Failed to update staff."
      });
    }

    if (
      existingUser.role === "valet" &&
      role === "valet"
    ) {
      const employee =
        await getEmployeeByEmail(
          existingUser.email
        );

      if (employee) {
        let employeePhone =
          phone || employee.phone;

        const employeeByPhone =
          await findEmployeeByPhone(
            employeePhone
          );

        if (
          employeeByPhone &&
          employeeByPhone.id !== employee.id
        ) {
          return res.status(409).json({
            success: false,
            message:
              "This phone number is already assigned to another employee."
          });
        }

        const {
          error: employeeError
        } = await supabase
          .from("employees")
          .update({
            name,
            phone: employeePhone,
            email: user.email,
            role: "valet",
            is_active: user.is_active
          })
          .eq("id", employee.id);

        if (employeeError) {
          return res.status(400).json({
            success: false,
            message:
              employeeError.message
          });
        }
      } else {
        try {
          await syncValetEmployee({
            name,
            email: user.email,
            phone,
            is_active: user.is_active
          });
        } catch (employeeError) {
          return res.status(400).json({
            success: false,
            message:
              employeeError.message
          });
        }
      }
    }

    if (
      existingUser.role !== "valet" &&
      role === "valet"
    ) {
      try {
        await syncValetEmployee({
          name,
          email: user.email,
          phone,
          is_active: user.is_active
        });
      } catch (employeeError) {
        return res.status(400).json({
          success: false,
          message:
            employeeError.message
        });
      }
    }

    if (
      existingUser.role === "valet" &&
      role !== "valet"
    ) {
      const employee =
        await getEmployeeByEmail(
          existingUser.email
        );

      if (employee) {
        const {
          error: employeeError
        } = await supabase
          .from("employees")
          .update({
            is_active: false
          })
          .eq("id", employee.id);

        if (employeeError) {
          return res.status(400).json({
            success: false,
            message:
              employeeError.message
          });
        }
      }
    }

    if (hotel_id) {
      try {
        let floorId = validatedValetFloor?.id || requestedFloorId;
        if (!floorId && role !== "manager" && role !== "parking_admin") {
          const { data: floors, error: floorsError } = await supabase
            .from("parking_floors")
            .select("id")
            .eq("building_id", hotel_id)
            .order("floor_number", { ascending: true })
            .limit(1);
          if (floorsError) throw floorsError;
          if (floors?.length) floorId = floors[0].id;
        }

        if (role === "manager" || role === "parking_admin") {
          const { data: branchFloors, error: branchFloorsError } = await supabase
            .from("parking_floors")
            .select("id")
            .eq("building_id", hotel_id)
            .order("floor_number", { ascending: true });
          if (branchFloorsError) throw branchFloorsError;
          if (!branchFloors?.length) {
            throw new Error("The selected branch has no configured levels to assign.");
          }

          const { error: deactivateError } = await supabase
            .from("manager_assignments")
            .update({ is_active: false })
            .eq("manager_id", id);
          if (deactivateError) throw deactivateError;

          const assignments = branchFloors.map((floor) => ({
            manager_id: id,
            floor_id: floor.id,
            assigned_by: req.user?.id || null,
            is_active: true
          }));
          const { error: managerAssignmentError } = await supabase
            .from("manager_assignments")
            .insert(assignments);
          if (managerAssignmentError) throw managerAssignmentError;
        } else if (floorId && role === "valet") {
            const employee = await getEmployeeByEmail(user.email);
            if (!employee?.id) throw new Error("Valet employee record not found for this account.");

            const { data: activeOnFloor, error: activeOnFloorError } = await supabase
              .from("valet_assignments")
              .select("id, valet_id")
              .eq("floor_id", floorId)
              .eq("is_active", true);
            if (activeOnFloorError) throw activeOnFloorError;

            if ((activeOnFloor || []).some((assignment) => assignment.valet_id !== employee.id)) {
              return res.status(409).json({
                success: false,
                message: "This floor is already assigned to another active Valet. Choose an available floor."
              });
            }

            const positionName = String(req.body.position_name || "").trim();
            let targetPostName = [
              validatedValetBlock ? `Block ${validatedValetBlock.block_code}` : "",
              positionName
            ].filter(Boolean).join(" · ") || "Main Post";
            const slotId = req.body.slot_id;
            if (slotId) {
              const { data: slot, error: slotError } = await supabase
                .from("parking_slots")
                .select("id, slot_number, floor_id")
                .eq("id", slotId)
                .maybeSingle();
              if (slotError) throw slotError;
              if (slot && slot.floor_id !== floorId) {
                return res.status(400).json({
                  success: false,
                  message: "The selected parking slot does not belong to the selected branch floor."
                });
              }
              if (slot) targetPostName = `Slot ${slot.slot_number}`;
            }

            let { data: post, error: postError } = await supabase
              .from("valet_posts")
              .select("id")
              .eq("floor_id", floorId)
              .ilike("post_name", targetPostName)
              .limit(1)
              .maybeSingle();
            if (postError) throw postError;

            if (!post) {
              const { data: newPost, error: newPostError } = await supabase
                .from("valet_posts")
                .insert([{ floor_id: floorId, post_name: targetPostName }])
                .select("id")
                .single();
              if (newPostError) throw newPostError;
              post = newPost;
            }

            const { data: previousAssignments, error: previousError } = await supabase
              .from("valet_assignments")
              .select("id")
              .eq("valet_id", employee.id)
              .eq("is_active", true);
            if (previousError) throw previousError;

            if (previousAssignments?.length) {
              const { error: deactivateError } = await supabase
                .from("valet_assignments")
                .update({ is_active: false })
                .in("id", previousAssignments.map((assignment) => assignment.id));
              if (deactivateError) throw deactivateError;
            }

            const { error: assignmentError } = await supabase
              .from("valet_assignments")
              .insert([{
                valet_id: employee.id,
                floor_id: floorId,
                post_id: post.id,
                assigned_by: req.user?.id || null,
                is_active: true
              }]);
            if (assignmentError) {
              if (previousAssignments?.length) {
                await supabase
                  .from("valet_assignments")
                  .update({ is_active: true })
                  .in("id", previousAssignments.map((assignment) => assignment.id));
              }
              throw assignmentError;
            }
          }
      } catch (uAssignErr) {
        console.error("Update hotel assignment error:", uAssignErr);
        return res.status(400).json({
          success: false,
          message: uAssignErr.message || "Failed to update staff branch assignment."
        });
      }
    }

    return res.status(200).json({
      success: true,
      message:
        "Staff updated successfully.",
      user
    });
  } catch (error) {
    console.error(
      "Update staff error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Internal server error."
    });
  }
};

const updateStaffStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { is_active } = req.body;

    if (typeof is_active !== "boolean") {
      return res.status(400).json({
        success: false,
        message:
          "is_active must be a boolean."
      });
    }

    const {
      data: existingUser,
      error: existingUserError
    } = await supabase
      .from("users")
      .select(
        "id, name, email, role, is_active, approval_status"
      )
      .eq("id", id)
      .single();

    if (
      existingUserError ||
      !existingUser
    ) {
      return res.status(404).json({
        success: false,
        message: "Staff member not found."
      });
    }

    if (is_active && existingUser.approval_status === "rejected") {
      return res.status(409).json({
        success: false,
        message: "A rejected joining request cannot be approved or activated."
      });
    }

    let approvalBranchId = null;
    const isManagerApprover = ["manager", "parking_admin"].includes(req.user?.role);
    if (isManagerApprover) {
      if (
        !is_active ||
        existingUser.role !== "valet" ||
        (existingUser.is_active && existingUser.approval_status !== "pending" && existingUser.approval_status !== "approved")
      ) {
        return res.status(403).json({
          success: false,
          message: "Managers can only approve pending valet staff assigned to their branch."
        });
      }

      const scope = await getAreaScope(req.user);
      const employee = await getEmployeeByEmail(existingUser.email);
      if (!employee) {
        return res.status(404).json({
          success: false,
          message: "The pending valet staff record could not be found."
        });
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from("valet_assignments")
        .select("floor:parking_floors ( building_id )")
        .eq("valet_id", employee.id);

      if (assignmentError) throw assignmentError;

      const assignedBranchIds = (assignments || [])
        .map((assignment) => assignment.floor?.building_id)
        .filter(Boolean);

      if (!scope.buildingId || !assignedBranchIds.includes(scope.buildingId)) {
        return res.status(403).json({
          success: false,
          message: "You can only approve valet staff assigned to your branch."
        });
      }
      approvalBranchId = scope.buildingId;

      if (existingUser.is_active && existingUser.approval_status === "approved") {
        return res.status(200).json({
          success: true,
          message: `${existingUser.name}'s Valet request is already approved and active.`,
          user: existingUser,
        });
      }
    }

    // A single Admin or authorized Manager decision atomically approves and
    // activates a pending Valet request. The database function locks the user
    // row so a concurrent second approval becomes an idempotent no-op.
    if (
      existingUser.role === "valet" &&
      existingUser.approval_status === "pending"
    ) {
      if (!is_active) {
        return res.status(400).json({
          success: false,
          message: "A pending Valet request must be approved or rejected, not deactivated."
        });
      }

      const approver = isManagerApprover ? "manager" : "admin";
      const { data: approvalResult, error: approvalError } = await supabase.rpc(
        "approve_valet_joining_request",
        { p_user_id: id, p_approver: approver, p_approver_id: req.user.id }
      );

      if (approvalError) {
        if (approvalError.code === "P0001") {
          return res.status(409).json({ success: false, message: approvalError.message });
        }
        throw approvalError;
      }

      const user = approvalResult?.user;
      if (!user) {
        return res.status(500).json({ success: false, message: "The approval result was incomplete." });
      }

      const fullyApproved = user.approval_status === "approved" && user.is_active;
      const approverLabel = approver === "admin" ? "Admin" : "Manager";
      let message = fullyApproved
        ? approvalResult.activated
          ? `${existingUser.name}'s Valet request was approved by ${approverLabel} and the account is active.`
          : `${existingUser.name}'s Valet request is already approved and active.`
        : !approvalResult.changed
          ? `${approverLabel} approval is already recorded.`
          : "Approval recorded.";

      // Keep the existing in-app Admin notice when a Manager approves a request.
      if (approvalBranchId && approvalResult.changed) {
        const [{ data: admins, error: adminsError }, { data: building, error: buildingError }] = await Promise.all([
          supabase.from("users").select("id").eq("role", "super_admin").eq("is_active", true),
          supabase.from("parking_buildings").select("building_name").eq("id", approvalBranchId).maybeSingle()
        ]);
        if (!adminsError && !buildingError && admins?.length) {
          const notifications = admins.map((admin) => ({
            parking_session_id: null,
            recipient_type: "super_admin",
            recipient_id: admin.id,
            message: `${req.user.name || "The Branch Manager"} recorded Manager approval for ${existingUser.name}'s Valet joining request at ${building?.building_name || "the assigned branch"}.`,
            channel: "in_app",
            status: "sent",
            sent_at: new Date().toISOString()
          }));
          const { error: notificationError } = await supabase.from("notifications").insert(notifications);
          if (notificationError) console.error("Admin approval notification insert error:", notificationError);
        } else if (adminsError || buildingError) {
          console.error("Admin approval notification lookup error:", adminsError || buildingError);
        }
      }

      return res.status(200).json({ success: true, message, user });
    }

    if (is_active && existingUser.role === "valet" && existingUser.is_active && existingUser.approval_status === "approved") {
      return res.status(200).json({
        success: true,
        message: `${existingUser.name}'s Valet request is already approved and active.`,
        user: existingUser,
      });
    }

    const {
      data: user,
      error
    } = await supabase
      .from("users")
      .update({
        is_active,
        ...(is_active ? { approval_status: "approved" } : {})
      })
      .eq("id", id)
      .eq("approval_status", existingUser.approval_status)
      .select()
      .maybeSingle();

    if (error || !user) {
      if (!error && !user) {
        return res.status(409).json({
          success: false,
          message: "This staff request changed while it was being processed. Refresh and try again."
        });
      }
      return res.status(400).json({
        success: false,
        message:
          error?.message ||
          "Failed to update staff status."
      });
    }

    if (existingUser.role === "valet") {
      const employee =
        await getEmployeeByEmail(
          existingUser.email
        );

      if (employee) {
        const {
          error: employeeError
        } = await supabase
          .from("employees")
          .update({
            is_active
          })
          .eq("id", employee.id);

        if (employeeError) {
          return res.status(400).json({
            success: false,
            message:
              employeeError.message
          });
        }

        // Also update valet assignments active status
        await supabase
          .from("valet_assignments")
          .update({ is_active })
          .eq("valet_id", employee.id);
      }
    } else if (existingUser.role === "manager" || existingUser.role === "parking_admin") {
      // Also update manager assignments active status
      await supabase
        .from("manager_assignments")
        .update({ is_active })
        .eq("manager_id", existingUser.id);
    }

    let approvalMessage = `Staff ${is_active ? "activated" : "deactivated"} successfully.`;
    if (approvalBranchId) {
      const [{ data: admins, error: adminsError }, { data: building, error: buildingError }] = await Promise.all([
        supabase
          .from("users")
          .select("id")
          .eq("role", "super_admin")
          .eq("is_active", true),
        supabase
          .from("parking_buildings")
          .select("building_name")
          .eq("id", approvalBranchId)
          .maybeSingle()
      ]);

      if (adminsError || buildingError) {
        const notificationError = adminsError || buildingError;
        console.error("Admin staff approval notification lookup error:", notificationError);
        approvalMessage = "Staff approved, but the Admin notification could not be prepared.";
      } else if (!admins?.length) {
        approvalMessage = "Staff approved, but no active Admin account was found to notify.";
      } else {
        const managerName = req.user.name || "The Branch Manager";
        const branchName = building?.building_name || "the assigned branch";
        const notifications = admins.map((admin) => ({
          parking_session_id: null,
          recipient_type: "super_admin",
          recipient_id: admin.id,
          message: `${managerName} approved ${existingUser.name} to join ${branchName} as valet staff.`,
          channel: "in_app",
          status: "sent",
          sent_at: new Date().toISOString()
        }));
        const { error: notificationError } = await supabase
          .from("notifications")
          .insert(notifications);

        if (notificationError) {
          console.error("Admin staff approval notification insert error:", notificationError);
          approvalMessage = "Staff approved, but the Admin notification could not be sent.";
        } else {
          approvalMessage = `Approved ${existingUser.name}. The Admin has been notified.`;
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: approvalMessage,
      user
    });
  } catch (error) {
    console.error(
      "Update staff status error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Internal server error."
    });
  }
};

const rejectStaffRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const { data: staffMember, error: lookupError } = await supabase
      .from("users")
      .select("id, name, email, role, is_active, approval_status, admin_approval_status, manager_approval_status")
      .eq("id", id)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!staffMember) {
      return res.status(404).json({ success: false, message: "Staff request not found." });
    }
    if (!["manager", "parking_admin", "valet"].includes(staffMember.role)) {
      return res.status(400).json({ success: false, message: "This account is not a staff joining request." });
    }
    if (staffMember.approval_status !== "pending") {
      return res.status(409).json({ success: false, message: "Only pending joining requests can be rejected." });
    }

    const { data: rejectedStaff, error: updateError } = await supabase
      .from("users")
      .update({
        approval_status: "rejected",
        is_active: false,
        ...(staffMember.role === "valet" ? { admin_approval_status: "rejected" } : {})
      })
      .eq("id", id)
      .eq("approval_status", "pending")
      .select("id, name, email, role, is_active, approval_status, admin_approval_status, manager_approval_status")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!rejectedStaff) {
      return res.status(409).json({ success: false, message: "This joining request has already been processed." });
    }

    if (staffMember.role === "valet") {
      const employee = await getEmployeeByEmail(staffMember.email);
      if (employee) {
        const { error: employeeError } = await supabase
          .from("employees")
          .update({ is_active: false })
          .eq("id", employee.id);
        if (employeeError) throw employeeError;
        const { error: assignmentError } = await supabase
          .from("valet_assignments")
          .update({ is_active: false })
          .eq("valet_id", employee.id);
        if (assignmentError) throw assignmentError;
      }
    } else {
      const { error: assignmentError } = await supabase
        .from("manager_assignments")
        .update({ is_active: false })
        .eq("manager_id", staffMember.id);
      if (assignmentError) throw assignmentError;
    }

    return res.status(200).json({
      success: true,
      message: `${staffMember.name}'s joining request was rejected.`,
      user: rejectedStaff
    });
  } catch (error) {
    console.error("Reject staff request error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to reject staff request."
    });
  }
};

module.exports = {
  createStaff,
  getAllStaff,
  getStaffById,
  updateStaff,
  updateStaffStatus,
  rejectStaffRequest
};
