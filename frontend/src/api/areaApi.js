import apiClient from "./apiClient";

const json = (method, body) => ({ method, body: JSON.stringify(body) });

// ---- Super admin: buildings/hotels, floors, manager assignment ----------------
export const getBuildings = async () => {
  try {
    const res = await apiClient("/api/areas/buildings");
    if (res?.buildings?.length) return res;
  } catch (err) {
    console.warn("Primary getBuildings failed, attempting fallback:", err?.message);
  }
  return apiClient("/api/admin/hotels").catch(() => ({ success: false, buildings: [] }));
};
export const getBuildingById = async (id) => {
  try {
    const res = await apiClient(`/api/areas/buildings/${id}`);
    if (res?.success) return res;
  } catch (err) {
    console.warn("Primary getBuildingById failed, falling back to full building composition:", err?.message);
  }

  // Fallback if backend server hasn't been restarted with the new route yet
  const [buildingsRes, floorsRes, staffRes] = await Promise.allSettled([
    getBuildings(),
    getFloors(id),
    apiClient("/api/users"),
  ]);

  const buildings = buildingsRes.status === "fulfilled" ? (buildingsRes.value?.buildings || []) : [];
  const targetBuilding = buildings.find((b) => b.id === id) || null;

  if (!targetBuilding) {
    throw new Error("Hotel branch not found.");
  }

  const floors = floorsRes.status === "fulfilled" ? (floorsRes.value?.floors || []) : [];
  const allStaff = staffRes.status === "fulfilled" ? (staffRes.value?.users || []) : [];
  const branchStaff = allStaff.filter(
    (s) => s.hotel_id === id || s.assigned_hotel_id === id
  );

  const totalSlots = floors.reduce((acc, f) => acc + (f.total_slots || 0), 0) || (targetBuilding.slots_count || 0);
  const occupiedSlots = floors.reduce((acc, f) => acc + (f.occupied_slots || 0), 0) || (targetBuilding.occupied_slots || 0);
  const availableSlots = floors.reduce((acc, f) => acc + (f.available_slots || 0), 0) || (targetBuilding.available_slots || 0);

  return {
    success: true,
    branch: {
      ...targetBuilding,
      summary: {
        total_levels: floors.length || targetBuilding.floors_count || 0,
        total_slots: totalSlots,
        available_slots: availableSlots,
        occupied_slots: occupiedSlots,
        total_staff: branchStaff.length || targetBuilding.staff_count || 0,
      },
      floors,
      staff: branchStaff,
    },
  };
};
const buildingRequest = (method, data) =>
  data instanceof FormData ? { method, body: data } : json(method, data);

export const createBuilding = (data) =>
  apiClient("/api/areas/buildings", buildingRequest("POST", data));
export const updateBuilding = (id, data) =>
  apiClient(`/api/areas/buildings/${id}`, buildingRequest("PUT", data));
export const deleteBuilding = (id) => apiClient(`/api/areas/buildings/${id}`, { method: "DELETE" });
export const configureHotel = (data) => apiClient("/api/areas/configure-hotel", json("POST", data));

export const getFloors = (buildingId) => {
  const query = buildingId && buildingId !== "all" ? `?building_id=${encodeURIComponent(buildingId)}` : "";
  return apiClient(`/api/areas/floors${query}`);
};
export const createFloor = (data) => apiClient("/api/areas/floors", json("POST", data));

export const getManagersWithAreas = () => apiClient("/api/areas/managers");
export const assignManagerToFloor = (managerId, floorId) =>
  apiClient("/api/areas/manager-assignments", json("POST", { manager_id: managerId, floor_id: floorId }));
export const removeManagerAssignment = (id) =>
  apiClient(`/api/areas/manager-assignments/${id}`, { method: "DELETE" });

export const getUnassignedSlots = () => apiClient("/api/areas/unassigned-slots");
export const assignSlotsToFloor = (slotIds, floorId) =>
  apiClient("/api/areas/slots/assign", json("PATCH", { slot_ids: slotIds, floor_id: floorId }));

// ---- Super admin: parking areas (Block A, slot 1 to 50 -> A-01 ... A-50) --
export const getParkingAreas = () => apiClient("/api/areas/parking-areas");
export const createParkingArea = (data) =>
  apiClient("/api/areas/parking-areas", json("POST", data));
export const deleteParkingArea = (id) =>
  apiClient(`/api/areas/parking-areas/${id}`, { method: "DELETE" });

// ---- Manager: own floors and entry / exit gates --------------------------
export const getMyAreas = () => apiClient("/api/areas/my-areas");
export const getFloorMap = (floorId) => apiClient(`/api/areas/floors/${floorId}/map`);

export const createGate = (data) => apiClient("/api/areas/gates", json("POST", data));
export const updateGate = (id, data) => apiClient(`/api/areas/gates/${id}`, json("PATCH", data));
export const deleteGate = (id) => apiClient(`/api/areas/gates/${id}`, { method: "DELETE" });

// ---- Manager: valet posts and assignments ------------------------------
export const createPost = (data) => apiClient("/api/areas/posts", json("POST", data));
export const updatePost = (id, data) => apiClient(`/api/areas/posts/${id}`, json("PATCH", data));
export const deletePost = (id) => apiClient(`/api/areas/posts/${id}`, { method: "DELETE" });

export const getAssignableValets = () => apiClient("/api/areas/valets");
export const assignValetToPost = (valetId, postId) =>
  apiClient("/api/areas/valet-assignments", json("POST", { valet_id: valetId, post_id: postId }));
export const removeValetAssignment = (id) =>
  apiClient(`/api/areas/valet-assignments/${id}`, { method: "DELETE" });

// ---- Valet ---------------------------------------------------------------
export const getMyPost = () => apiClient("/api/areas/my-post");

// ---- Manager: blocks & slots for staff assignment -----------------------
export const getBlocksByFloor = (floorId) =>
  apiClient(`/api/areas/blocks?floor_id=${encodeURIComponent(floorId)}`);
export const getSlotsByFloor = (floorId, areaId) => {
  let url = `/api/areas/slots-by-floor?floor_id=${encodeURIComponent(floorId)}`;
  if (areaId) url += `&area_id=${encodeURIComponent(areaId)}`;
  return apiClient(url);
};
