const supabase = require("../config/supabase");

/** Keep one valet's active assignments aligned to every floor in one branch. */
const syncValetBranchAssignments = async ({
  employeeId,
  buildingId,
  assignedBy = null,
  positionName = "",
  slotId = null,
  isActive = true
}) => {
  if (!employeeId || !buildingId) {
    throw new Error("A Valet and hotel branch are required for level assignments.");
  }

  const { data: floors, error: floorsError } = await supabase
    .from("parking_floors")
    .select("id, floor_name, floor_number")
    .eq("building_id", buildingId)
    .order("floor_number", { ascending: true });
  if (floorsError) throw floorsError;
  if (!floors?.length) {
    throw new Error("Configure at least one level for this hotel branch before assigning a Valet.");
  }

  let selectedSlot = null;
  if (slotId) {
    const { data: slot, error: slotError } = await supabase
      .from("parking_slots")
      .select("id, slot_number, floor_id")
      .eq("id", slotId)
      .maybeSingle();
    if (slotError) throw slotError;
    if (!slot || !floors.some((floor) => floor.id === slot.floor_id)) {
      throw new Error("The selected parking slot does not belong to the selected hotel branch.");
    }
    selectedSlot = slot;
  }

  const normalizedPosition = String(positionName || "").trim();
  const floorPosts = await Promise.all(floors.map(async (floor) => {
    const postName = selectedSlot?.floor_id === floor.id
      ? `Slot ${selectedSlot.slot_number}`
      : normalizedPosition || "Main Post";

    const { data: post, error: postError } = await supabase
      .from("valet_posts")
      .upsert([{ floor_id: floor.id, post_name: postName }], { onConflict: "floor_id,post_name" })
      .select("id")
      .single();
    if (postError) throw postError;
    return { floor, post };
  }));

  const { data: existingAssignments, error: assignmentsError } = await supabase
    .from("valet_assignments")
    .select("id, floor_id, is_active, assigned_at")
    .eq("valet_id", employeeId)
    .order("is_active", { ascending: false })
    .order("assigned_at", { ascending: false });
  if (assignmentsError) throw assignmentsError;

  const previousActiveIds = (existingAssignments || [])
    .filter((assignment) => assignment.is_active)
    .map((assignment) => assignment.id);
  const { error: deactivateError } = await supabase
    .from("valet_assignments")
    .update({ is_active: false })
    .eq("valet_id", employeeId)
    .eq("is_active", true);
  if (deactivateError) throw deactivateError;

  const persistAssignments = async (activeFloorLimit, useLatestRows = false) => {
    let assignmentRows = existingAssignments || [];
    if (useLatestRows) {
      const { data, error } = await supabase
        .from("valet_assignments")
        .select("id, floor_id, is_active, assigned_at")
        .eq("valet_id", employeeId)
        .order("is_active", { ascending: false })
        .order("assigned_at", { ascending: false });
      if (error) throw error;
      assignmentRows = data || [];
    }

    const existingByFloor = new Map();
    assignmentRows.forEach((assignment) => {
      if (!existingByFloor.has(assignment.floor_id)) {
        existingByFloor.set(assignment.floor_id, assignment);
      }
    });

    for (const [index, { floor, post }] of floorPosts.entries()) {
      const existing = existingByFloor.get(floor.id);
      const assignmentData = {
        post_id: post.id,
        is_active: Boolean(isActive && index < activeFloorLimit),
        assigned_by: assignedBy
      };

      const result = existing
        ? await supabase.from("valet_assignments").update(assignmentData).eq("id", existing.id)
        : await supabase.from("valet_assignments").insert([{
            valet_id: employeeId,
            floor_id: floor.id,
            ...assignmentData
          }]);
      if (result.error) throw result.error;
    }
  };

  try {
    await persistAssignments(Number.POSITIVE_INFINITY);
  } catch (error) {
    await supabase
      .from("valet_assignments")
      .update({ is_active: false })
      .eq("valet_id", employeeId)
      .eq("is_active", true);

    // Older deployed databases have a partial unique index allowing only one
    // active row per valet. Keep a single active branch anchor on those
    // deployments; getValetAssignmentScope expands it to every floor in that
    // branch. After the migration removes the legacy index, all rows are active.
    if (error.code === "23505" && isActive) {
      try {
        await persistAssignments(1, true);
      } catch (compatibilityError) {
        if (previousActiveIds.length) {
          await supabase
            .from("valet_assignments")
            .update({ is_active: true })
            .in("id", previousActiveIds);
        }
        throw compatibilityError;
      }
    } else {
      if (previousActiveIds.length) {
        await supabase
          .from("valet_assignments")
          .update({ is_active: true })
          .in("id", previousActiveIds);
      }
      throw error;
    }
  }

  if (selectedSlot) {
    const { error: slotUpdateError } = await supabase
      .from("parking_slots")
      .update({ status: "assigned" })
      .eq("id", selectedSlot.id);
    if (slotUpdateError) throw slotUpdateError;
  }

  return floors;
};

module.exports = { syncValetBranchAssignments };
