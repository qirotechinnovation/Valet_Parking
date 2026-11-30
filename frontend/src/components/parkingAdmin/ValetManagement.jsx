import { useCallback, useEffect, useMemo, useState, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, Search, Users, UserCheck, Shield, Car, Check, CircleDot, Clock, TriangleAlert, Plus, ChevronDown, X } from "lucide-react";
import { getParkingStaff, getParkingSessions, assignValet } from "../../api/parkingApi";
import { createStaff, updateStaff, updateStaffStatus } from "../../api/staffApi";
import { getBuildings, getFloors, getBlocksByFloor, getSlotsByFloor } from "../../api/areaApi";
import "./css/ValetManagement.css";

function ManagerSelect({
  value,
  options = [],
  onChange,
  placeholder = "-- Select --",
  disabled = false,
  ariaLabel = "Select option",
  className = "",
}) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);

  const normalizedValue = String(value ?? "");
  const selectedOption = options.find(
    (opt) => String(opt.value ?? "") === normalizedValue && opt.value !== ""
  );

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setMenuPosition(null);
  }, []);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const preferredHeight = Math.min(280, Math.max(48, options.length * 42));
    const spaceAbove = rect.top - 8;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const opensAbove = spaceBelow < preferredHeight && spaceAbove > spaceBelow;

    setMenuPosition({
      left: rect.left,
      top: opensAbove ? rect.top - 6 : rect.bottom + 6,
      width: rect.width,
      maxHeight: Math.max(96, Math.min(280, opensAbove ? spaceAbove : spaceBelow)),
      opensAbove,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [isOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutside = (event) => {
      if (
        !triggerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        closeMenu();
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [isOpen, closeMenu]);

  const chooseOption = (opt) => {
    if (opt.disabled) return;
    onChange(opt.value);
    closeMenu();
    triggerRef.current?.focus();
  };

  const menu = isOpen && menuPosition && typeof document !== "undefined" ? createPortal(
    <div
      ref={menuRef}
      className={`manager-dropdown-menu${menuPosition.opensAbove ? " manager-dropdown-menu--above" : ""}`}
      style={{
        left: `${menuPosition.left}px`,
        top: `${menuPosition.top}px`,
        width: `${menuPosition.width}px`,
        maxHeight: `${menuPosition.maxHeight}px`,
      }}
    >
      {options.map((opt, idx) => {
        const isSelected = String(opt.value ?? "") === normalizedValue && opt.value !== "";
        return (
          <div
            key={`${opt.value}-${idx}`}
            className={`manager-dropdown-option${opt.disabled ? " is-disabled" : ""}`}
            aria-selected={isSelected}
            onClick={() => chooseOption(opt)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "8px" }}>
              <span>{opt.label}</span>
              {opt.badge && (
                <span className={`manager-select-badge manager-select-badge--${opt.badge}`}>
                  {opt.badgeText || (opt.badge === "assigned" ? "Assigned" : "Available")}
                </span>
              )}
            </div>
            {isSelected && <Check size={14} style={{ marginLeft: "8px", flexShrink: 0 }} />}
          </div>
        );
      })}
    </div>,
    document.body
  ) : null;

  return (
    <div className={`manager-select ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`manager-select-trigger${isOpen ? " is-open" : ""}`}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (isOpen ? closeMenu() : !disabled && setIsOpen(true))}
      >
        <span className="manager-select-value">
          {selectedOption ? (
            <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", paddingRight: "4px" }}>
              <span>{selectedOption.label}</span>
              {selectedOption.badge && (
                <span className={`manager-select-badge manager-select-badge--${selectedOption.badge}`}>
                  {selectedOption.badgeText || (selectedOption.badge === "assigned" ? "Assigned" : "Available")}
                </span>
              )}
            </span>
          ) : (
            <span className="manager-select-placeholder">{placeholder}</span>
          )}
        </span>
        <ChevronDown size={15} className={`manager-select-chevron${isOpen ? " is-open" : ""}`} />
      </button>
      {menu}
    </div>
  );
}



const OPEN_JOB_STATUSES = ["checked_in", "retrieval_requested", "retrieving"];

const getInitials = (name) => {
  if (!name) return "NA";
  return name
    .split(" ")
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
};

const formatRoleLabel = (role) => {
  const labels = {
    valet: "Valet",
    reception_security: "Valet",
    cashier: "Valet",
    parking_admin: "Manager",
    manager: "Manager",
  };
  return labels[role] || role || "Staff";
};

function ValetManagement() {
  const [staff, setStaff] = useState([]);
  const [activeSessions, setActiveSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [approvingStaffId, setApprovingStaffId] = useState(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");

  const [selectedStaff, setSelectedStaff] = useState(null);
  const [showCreateStaff, setShowCreateStaff] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [createStaffError, setCreateStaffError] = useState("");
  const [newStaff, setNewStaff] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    hotel_id: "",
    floor_id: "",
    block_id: "",
    slot_id: "",
  });

  // Dynamic assignment data for Add Staff
  const [branches, setBranches] = useState([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [floors, setFloors] = useState([]);
  const [floorsLoading, setFloorsLoading] = useState(false);
  const [blocks, setBlocks] = useState([]);
  const [blocksLoading, setBlocksLoading] = useState(false);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  // Edit Staff states
  const [showEditStaff, setShowEditStaff] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [updatingStaff, setUpdatingStaff] = useState(false);
  const [editStaffError, setEditStaffError] = useState("");
  const [editStaffData, setEditStaffData] = useState({
    name: "",
    email: "",
    phone: "",
    hotel_id: "",
    floor_id: "",
    block_id: "",
    slot_id: "",
  });
  const [editFloors, setEditFloors] = useState([]);
  const [editFloorsLoading, setEditFloorsLoading] = useState(false);
  const [editBlocks, setEditBlocks] = useState([]);
  const [editBlocksLoading, setEditBlocksLoading] = useState(false);
  const [editSlots, setEditSlots] = useState([]);
  const [editSlotsLoading, setEditSlotsLoading] = useState(false);

  const [assigningStaff, setAssigningStaff] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [submittingAssign, setSubmittingAssign] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const [staffRes, sessionsRes] = await Promise.all([
        getParkingStaff(),
        getParkingSessions({
          status: "checked_in,parked,retrieval_requested,retrieving,ready_for_pickup"
        }),
      ]);

      if (staffRes && staffRes.success) {
        setStaff(staffRes.staff || []);
      } else {
        throw new Error(staffRes?.message || "Failed to load staff.");
      }

      if (sessionsRes && sessionsRes.success) {
        setActiveSessions(sessionsRes.sessions || []);
      }
    } catch (err) {
      console.error("Load valet management data error:", err);
      setError(err.message || "Failed to load valet staff and operations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load branches when Add or Edit Staff modal opens
  useEffect(() => {
    if (!showCreateStaff && !showEditStaff) return;
    let active = true;
    setBranchesLoading(true);
    getBuildings()
      .then((res) => {
        if (!active) return;
        setBranches(res?.buildings || []);
      })
      .catch(() => {
        if (active) setBranches([]);
      })
      .finally(() => {
        if (active) setBranchesLoading(false);
      });
    return () => { active = false; };
  }, [showCreateStaff, showEditStaff]);

  // Load floors when branch changes (Add Staff)
  useEffect(() => {
    if (!showCreateStaff || !newStaff.hotel_id) {
      setFloors([]);
      return;
    }
    let active = true;
    setFloorsLoading(true);
    setBlocks([]);
    setSlots([]);
    getFloors(newStaff.hotel_id)
      .then((res) => {
        if (!active) return;
        setFloors(res?.floors || []);
      })
      .catch(() => {
        if (active) setFloors([]);
      })
      .finally(() => {
        if (active) setFloorsLoading(false);
      });
    return () => { active = false; };
  }, [showCreateStaff, newStaff.hotel_id]);

  // Load blocks when floor changes (Add Staff)
  useEffect(() => {
    if (!showCreateStaff || !newStaff.floor_id) {
      setBlocks([]);
      return;
    }
    let active = true;
    setBlocksLoading(true);
    setSlots([]);
    getBlocksByFloor(newStaff.floor_id)
      .then((res) => {
        if (!active) return;
        setBlocks(res?.blocks || []);
      })
      .catch(() => {
        if (active) setBlocks([]);
      })
      .finally(() => {
        if (active) setBlocksLoading(false);
      });
    return () => { active = false; };
  }, [showCreateStaff, newStaff.floor_id]);

  // Load slots when block changes (Add Staff)
  useEffect(() => {
    if (!showCreateStaff || !newStaff.floor_id) {
      setSlots([]);
      return;
    }
    if (blocks.length > 0 && !newStaff.block_id) {
      setSlots([]);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    getSlotsByFloor(newStaff.floor_id, newStaff.block_id || undefined)
      .then((res) => {
        if (!active) return;
        setSlots(res?.slots || []);
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });
    return () => { active = false; };
  }, [showCreateStaff, newStaff.floor_id, newStaff.block_id, blocks.length]);

  // Load floors when branch changes (Edit Staff)
  useEffect(() => {
    if (!showEditStaff || !editStaffData.hotel_id) {
      setEditFloors([]);
      return;
    }
    let active = true;
    setEditFloorsLoading(true);
    getFloors(editStaffData.hotel_id)
      .then((res) => {
        if (!active) return;
        setEditFloors(res?.floors || []);
      })
      .catch(() => {
        if (active) setEditFloors([]);
      })
      .finally(() => {
        if (active) setEditFloorsLoading(false);
      });
    return () => { active = false; };
  }, [showEditStaff, editStaffData.hotel_id]);

  // Load blocks when floor changes (Edit Staff)
  useEffect(() => {
    if (!showEditStaff || !editStaffData.floor_id) {
      setEditBlocks([]);
      return;
    }
    let active = true;
    setEditBlocksLoading(true);
    getBlocksByFloor(editStaffData.floor_id)
      .then((res) => {
        if (!active) return;
        setEditBlocks(res?.blocks || []);
      })
      .catch(() => {
        if (active) setEditBlocks([]);
      })
      .finally(() => {
        if (active) setEditBlocksLoading(false);
      });
    return () => { active = false; };
  }, [showEditStaff, editStaffData.floor_id]);

  // Load slots when block changes (Edit Staff)
  useEffect(() => {
    if (!showEditStaff || !editStaffData.floor_id) {
      setEditSlots([]);
      return;
    }
    if (editBlocks.length > 0 && !editStaffData.block_id) {
      setEditSlots([]);
      return;
    }
    let active = true;
    setEditSlotsLoading(true);
    getSlotsByFloor(editStaffData.floor_id, editStaffData.block_id || undefined)
      .then((res) => {
        if (!active) return;
        setEditSlots(res?.slots || []);
      })
      .catch(() => {
        if (active) setEditSlots([]);
      })
      .finally(() => {
        if (active) setEditSlotsLoading(false);
      });
    return () => { active = false; };
  }, [showEditStaff, editStaffData.floor_id, editStaffData.block_id, editBlocks.length]);

  // Derive staff status and active assignment
  const staffWithStatus = useMemo(() => {
    return staff.map((member) => {
      // Same rule the server uses for automatic assignment: a valet is busy only
      // while a car waits to be parked or a retrieval is under way. Cars they
      // have already parked do not make them busy.
      const activeAssignment = activeSessions.find(
        (s) =>
          s.valet?.id === member.id &&
          OPEN_JOB_STATUSES.includes(s.status)
      );

      let availability = "Offline";
      if (member.is_active) {
        availability = activeAssignment ? "Busy" : "Available";
      }

      return {
        ...member,
        displayRole: formatRoleLabel(member.role),
        availability,
        assignment: activeAssignment
          ? activeAssignment.vehicle?.license_plate || `Session #${activeAssignment.id}`
          : "No assignment",
        status: member.is_active
          ? "Active"
          : member.approval_status === "rejected"
            ? "Rejected"
            : member.role === "valet" && member.approval_status === "pending"
              ? member.manager_approval_status === "accepted"
                ? "Accepted · Awaiting Admin"
                : "Pending Approval"
              : "Inactive",
        canApproveRequest:
          member.role === "valet" &&
          !member.is_active &&
          (member.approval_status === "approved" ||
            (member.approval_status === "pending" && member.manager_approval_status !== "accepted")),
      };
    });
  }, [staff, activeSessions]);

  const filteredStaff = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();

    return staffWithStatus.filter((member) => {
      const matchesSearch =
        !search ||
        member.name?.toLowerCase().includes(search) ||
        member.email?.toLowerCase().includes(search) ||
        member.assignment?.toLowerCase().includes(search);

      const matchesRole =
        roleFilter === "all" ||
        member.role === roleFilter ||
        member.displayRole === roleFilter;

      const matchesAvailability =
        availabilityFilter === "all" ||
        member.availability.toLowerCase() === availabilityFilter.toLowerCase();

      return matchesSearch && matchesRole && matchesAvailability;
    });
  }, [staffWithStatus, searchTerm, roleFilter, availabilityFilter]);

  const totalStaff = staffWithStatus.length;
  const activeCount = staffWithStatus.filter((m) => m.status === "Active").length;
  const availableCount = staffWithStatus.filter((m) => m.availability === "Available").length;
  const busyCount = staffWithStatus.filter((m) => m.availability === "Busy").length;

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!assigningStaff || !selectedSessionId) return;

    try {
      setSubmittingAssign(true);
      setError("");

      const res = await assignValet(selectedSessionId, assigningStaff.id);
      if (res && res.success) {
        setSuccessMessage(`Valet ${assigningStaff.name} assigned successfully.`);
        setTimeout(() => setSuccessMessage(""), 3500);
        setAssigningStaff(null);
        setSelectedSessionId("");
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to assign valet.");
      }
    } catch (err) {
      console.error("Assign valet error:", err);
      setError(err.message || "Failed to assign valet to session.");
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setCreateStaffError("");

    try {
      setCreatingStaff(true);
      const response = await createStaff({
        name: newStaff.name.trim(),
        email: newStaff.email.trim(),
        password: newStaff.password,
        phone: newStaff.phone.trim(),
        role: "valet",
        hotel_id: newStaff.hotel_id || undefined,
        floor_id: newStaff.floor_id || undefined,
        block_id: newStaff.block_id || undefined,
        slot_id: newStaff.slot_id || undefined,
      });

      if (!response?.success) {
        throw new Error(response?.message || "Failed to add staff member.");
      }

      setShowCreateStaff(false);
      setNewStaff({ name: "", email: "", password: "", phone: "", hotel_id: "", floor_id: "", block_id: "", slot_id: "" });
      setFloors([]);
      setBlocks([]);
      setSlots([]);
      setSuccessMessage(`${newStaff.name.trim()} added successfully.`);
      setTimeout(() => setSuccessMessage(""), 3500);
      await loadData();
    } catch (err) {
      console.error("Create branch staff error:", err);
      setCreateStaffError(err.message || "Failed to add staff member.");
    } finally {
      setCreatingStaff(false);
    }
  };

  const handleOpenEditStaff = (member) => {
    setEditingStaff(member);
    setEditStaffError("");
    setEditStaffData({
      name: member.name || "",
      email: member.email || "",
      phone: member.phone || "",
      hotel_id: member.hotel_id || "",
      floor_id: member.floor_id || "",
      block_id: member.block_id || "",
      slot_id: member.slot_id || "",
    });
    setShowEditStaff(true);
  };

  const handleUpdateStaff = async (e) => {
    e.preventDefault();
    if (!editingStaff) return;
    setEditStaffError("");

    try {
      setUpdatingStaff(true);
      const targetUserId = editingStaff.user_id || editingStaff.id;
      const response = await updateStaff(targetUserId, {
        name: editStaffData.name.trim(),
        email: editStaffData.email.trim(),
        phone: editStaffData.phone.trim(),
        role: "valet",
        hotel_id: editStaffData.hotel_id || undefined,
        floor_id: editStaffData.floor_id || undefined,
        block_id: editStaffData.block_id || undefined,
        slot_id: editStaffData.slot_id || undefined,
      });

      if (!response?.success) {
        throw new Error(response?.message || "Failed to update staff member.");
      }

      setShowEditStaff(false);
      setEditingStaff(null);
      setSuccessMessage(`${editStaffData.name.trim()} updated successfully.`);
      setTimeout(() => setSuccessMessage(""), 3500);
      await loadData();
    } catch (err) {
      console.error("Update staff error:", err);
      setEditStaffError(err.message || "Failed to update staff member.");
    } finally {
      setUpdatingStaff(false);
    }
  };

  return (
    <div className="parking-staff-page">
      {/* HEADER */}
      <div className="parking-staff-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="parking-staff-heading">
          <span className="parking-staff-title-accent" aria-hidden="true" />
          <h1 className="admin-page-title">Staff Management</h1>
        </div>

        <div className="parking-staff-header-actions">
          <button
            type="button"
            className="manager-add-staff-button"
            onClick={() => {
              setCreateStaffError("");
              setShowCreateStaff(true);
            }}
          >
            <Plus size={15} />
            <span>Add Staff</span>
          </button>
          <button
            type="button"
            className="create-staff-btn staff-refresh-action"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "refresh-spinning" : ""} />
            <span>{loading ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {successMessage && (
        <div className="staff-success-message">
          <Check /> {successMessage}
        </div>
      )}

      {error && (
        <div className="staff-error-message" role="alert">
          <TriangleAlert /> {error}
        </div>
      )}

      {/* SUMMARY CARDS */}
      <div className="parking-staff-summary">
        <div className="parking-staff-summary-card">
          <div className="staff-summary-icon"><Users /></div>
          <div>
            <span>Total Staff</span>
            <strong>{loading ? "--" : totalStaff}</strong>
          </div>
        </div>

        <div className="parking-staff-summary-card">
          <div className="staff-summary-icon"><Check /></div>
          <div>
            <span>Active Staff</span>
            <strong>{loading ? "--" : activeCount}</strong>
          </div>
        </div>

        <div className="parking-staff-summary-card">
          <div className="staff-summary-icon"><CircleDot/></div>
          <div>
            <span>Available</span>
            <strong>{loading ? "--" : availableCount}</strong>
          </div>
        </div>

        <div className="parking-staff-summary-card">
          <div className="staff-summary-icon"><Clock /></div>
          <div>
            <span>Currently Busy</span>
            <strong>{loading ? "--" : busyCount}</strong>
          </div>
        </div>
      </div>

      {/* TABLE CARD */}
      <section className="parking-staff-card">
        <div className="parking-staff-toolbar">
          <div className="parking-staff-search">
            <span>⌕</span>
            <input
              type="text"
              placeholder="Search staff by name, email or vehicle..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="parking-staff-filters">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">All Roles</option>
              <option value="valet">Valet</option>
            </select>

            <select
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value)}
            >
              <option value="all">All Availability</option>
              <option value="available">Available</option>
              <option value="busy">Busy</option>
              <option value="offline">Offline</option>
            </select>
          </div>
        </div>

        <div className="parking-staff-table-wrapper">
          {loading && filteredStaff.length === 0 ? (
            <div style={{ padding: "50px", textAlign: "center", color: "#887479" }}>
              <RefreshCw size={24} className="refresh-spinning" style={{ marginBottom: "12px" }} />
              <div>Loading valet staff...</div>
            </div>
          ) : (
            <table className="parking-staff-table">
              <thead>
                <tr>
                  <th>STAFF MEMBER</th>
                  <th>ROLE</th>
                  <th>EMAIL</th>
                  <th>AVAILABILITY</th>
                  <th>CURRENT ASSIGNMENT</th>
                  <th>STATUS</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="parking-staff-empty">
                      <div>
                        <span><Users /></span>
                        <strong>No staff members found</strong>
                        <p>Try changing your search or filters.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((member) => (
                    <tr key={member.id}>
                      <td>
                        <div className="parking-staff-member">
                          <div className="parking-staff-avatar">{getInitials(member.name)}</div>
                          <div>
                            <strong>{member.name}</strong>
                            <span>Staff #{String(member.id).slice(0, 8)}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className="parking-staff-role">{member.displayRole}</span>
                      </td>

                      <td>
                        <span className="parking-staff-phone">{member.email || "N/A"}</span>
                      </td>

                      <td>
                        <span className={`availability-badge availability-${member.availability.toLowerCase()}`}>
                          <span className="availability-dot"></span>
                          {member.availability}
                        </span>
                      </td>

                      <td>
                        <span className={member.assignment === "No assignment" ? "no-assignment" : "staff-assignment"}>
                          {member.assignment}
                        </span>
                      </td>

                      <td>
                        <span className={`staff-status-badge ${member.status === "Active" ? "staff-status-active" : "staff-status-inactive"}`}>
                          {member.status}
                        </span>
                      </td>

                      <td>
                        <div className="parking-staff-actions">
                          {member.canApproveRequest && (
                            <button
                              type="button"
                              className="staff-accept-btn"
                              disabled={approvingStaffId === (member.user_id || member.id)}
                              onClick={async () => {
                                const targetUserId = member.user_id || member.id;
                                setApprovingStaffId(targetUserId);
                                try {
                                  const response = await updateStaffStatus(targetUserId, true);
                                  setSuccessMessage(response?.message || `Approved ${member.name} to join branch.`);
                                  await loadData();
                                } catch (err) {
                                  setError(err.message || "Failed to approve staff.");
                                } finally {
                                  setApprovingStaffId(null);
                                }
                              }}
                            >
                              {approvingStaffId === (member.user_id || member.id)
                                ? "Approving..."
                                : member.approval_status === "pending" ? "✓ Accept Request" : "Activate Staff"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="view-staff-btn"
                            onClick={() => setSelectedStaff(member)}
                          >
                            View
                          </button>
                          <button
                            type="button"
                            className="edit-staff-btn"
                            onClick={() => handleOpenEditStaff(member)}
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="parking-staff-footer">
          <span>
            Showing <strong>{filteredStaff.length}</strong> of <strong>{staff.length}</strong> staff members
          </span>
        </div>
      </section>

      {/* STAFF DETAILS MODAL */}
      {selectedStaff && (
        <div className="parking-staff-modal-overlay manager-staff-details-overlay" onClick={() => setSelectedStaff(null)}>
          <div className="parking-staff-details-modal" onClick={(e) => e.stopPropagation()}>
            <div className="parking-staff-modal-header">
              <div>
                <p>STAFF PROFILE</p>
                <h2>Staff Details</h2>
                <span>Operational staff information.</span>
              </div>
              <button onClick={() => setSelectedStaff(null)}>×</button>
            </div>

            <div className="parking-staff-profile">
              <div className="parking-staff-large-avatar">{getInitials(selectedStaff.name)}</div>
              <div>
                <h3>{selectedStaff.name}</h3>
                <p>{selectedStaff.displayRole}</p>
                <span className={`availability-badge availability-${selectedStaff.availability.toLowerCase()}`}>
                  <span className="availability-dot"></span>
                  {selectedStaff.availability}
                </span>
              </div>
            </div>

            <div className="parking-staff-details-grid">
              <div>
                <span>Email</span>
                <strong>{selectedStaff.email}</strong>
              </div>
              <div>
                <span>Current Assignment</span>
                <strong>{selectedStaff.assignment}</strong>
              </div>
              <div>
                <span>Account Status</span>
                <strong>{selectedStaff.status}</strong>
              </div>
              <div>
                <span>Staff ID</span>
                <strong>{selectedStaff.id}</strong>
              </div>
            </div>

            <div className="parking-staff-modal-footer">
              <button onClick={() => setSelectedStaff(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN VALET TO SESSION MODAL */}
      {assigningStaff && (
        <div className="parking-staff-modal-overlay" onClick={() => setAssigningStaff(null)}>
          <div className="parking-staff-details-modal" onClick={(e) => e.stopPropagation()}>
            <div className="parking-staff-modal-header">
              <div>
                <p>VALET ASSIGNMENT</p>
                <h2>Assign Valet</h2>
                <span>Select a vehicle session for {assigningStaff.name}</span>
              </div>
              <button onClick={() => setAssigningStaff(null)}>×</button>
            </div>

            <form onSubmit={handleAssignSubmit} style={{ padding: "20px 24px" }}>
              <div style={{ marginBottom: "20px" }}>
                <label style={{ display: "block", fontSize: "12px", fontWeight: "700", color: "#645357", marginBottom: "8px" }}>
                  Select Active Parking Session
                </label>
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  style={{ width: "100%", height: "42px", borderRadius: "10px", border: "1px solid #ece6e7", padding: "0 12px", fontSize: "13px", outline: "none" }}
                  required
                >
                  <option value="">-- Choose a parking session --</option>
                  {activeSessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      {session.vehicle?.license_plate || "No Plate"} - Slot {session.parking_slot || "Unassigned"} ({session.status})
                    </option>
                  ))}
                </select>
                {activeSessions.length === 0 && (
                  <p style={{ fontSize: "12px", color: "#887479", marginTop: "6px" }}>
                    No active parking sessions available for assignment.
                  </p>
                )}
              </div>

              <div className="parking-staff-modal-footer" style={{ padding: "0", borderTop: "none" }}>
                <button type="button" onClick={() => setAssigningStaff(null)} disabled={submittingAssign}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="assign-valet-btn"
                  disabled={!selectedSessionId || submittingAssign}
                >
                  {submittingAssign ? "Assigning..." : "Confirm Assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreateStaff && (
        <div
          className="parking-staff-modal-overlay manager-add-staff-overlay"
          onClick={() => !creatingStaff && setShowCreateStaff(false)}
        >
          <div
            className="parking-staff-details-modal manager-add-staff-modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="parking-staff-modal-header">
              <div>
                <p>BRANCH STAFF</p>
                <h2>Add Staff</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateStaff(false)}
                disabled={creatingStaff}
                aria-label="Close add staff form"
                className="manager-add-staff-close"
              >
                <X size={18} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>

            <form className="manager-add-staff-form" onSubmit={handleCreateStaff}>
              <div className="manager-add-staff-fields">
                <label>
                  Full Name
                  <input
                    name="name"
                    value={newStaff.name}
                    onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
                    autoComplete="name"
                    required
                    disabled={creatingStaff}
                  />
                </label>
                <label>
                  Email Address
                  <input
                    name="email"
                    type="email"
                    value={newStaff.email}
                    onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                    autoComplete="email"
                    required
                    disabled={creatingStaff}
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    value={newStaff.password}
                    onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    disabled={creatingStaff}
                  />
                </label>
                <label>
                  Phone Number
                  <input
                    name="phone"
                    type="tel"
                    value={newStaff.phone}
                    onChange={(e) => setNewStaff({ ...newStaff, phone: e.target.value })}
                    autoComplete="tel"
                    required
                    disabled={creatingStaff}
                  />
                </label>
              </div>

              {/* ---- ASSIGNMENT SECTION ---- */}
              <div className="manager-assign-section">
                <div className="manager-assign-section-title">Parking Assignment</div>
                <div className="manager-add-staff-fields">

                  {/* Branch */}
                  <label>
                    Branch
                    <ManagerSelect
                      value={newStaff.hotel_id}
                      options={[
                        { value: "", label: "-- Select Branch --" },
                        ...branches.map((b) => ({ value: b.id, label: b.building_name }))
                      ]}
                      placeholder={branchesLoading ? "Loading branches..." : "-- Select Branch --"}
                      disabled={creatingStaff || branchesLoading}
                      onChange={(hotelId) => setNewStaff((prev) => ({ ...prev, hotel_id: hotelId, floor_id: "", block_id: "", slot_id: "" }))}
                      ariaLabel="Select Branch"
                    />
                  </label>

                  {/* Level / Floor */}
                  <label>
                    Assign Level / Floor
                    <ManagerSelect
                      value={newStaff.floor_id}
                      options={floors.map((f) => ({
                        value: f.id,
                        label: f.floor_name || `Floor ${f.floor_number}`,
                        disabled: f.is_assigned,
                        badge: f.is_assigned ? "assigned" : "available",
                        badgeText: f.is_assigned ? "Assigned" : "Available",
                      }))}
                      placeholder={
                        !newStaff.hotel_id
                          ? "Select a branch first"
                          : floorsLoading
                            ? "Loading floors..."
                            : floors.length === 0
                              ? "No floors configured"
                              : "-- Select Floor --"
                      }
                      disabled={creatingStaff || floorsLoading || !newStaff.hotel_id}
                      onChange={(floorId) => setNewStaff((prev) => ({ ...prev, floor_id: floorId, block_id: "", slot_id: "" }))}
                      ariaLabel="Assign Level or Floor"
                    />
                    {newStaff.hotel_id && !floorsLoading && floors.length > 0 && floors.every((f) => f.is_assigned) && (
                      <small className="manager-assign-hint manager-assign-hint-warn">⚠️ All floors are currently assigned.</small>
                    )}
                  </label>

                  {/* Block */}
                  <label>
                    Assign Block
                    <ManagerSelect
                      value={newStaff.block_id}
                      options={blocks.map((b) => ({
                        value: b.id,
                        label: `Block ${b.block_code} (${b.start_number}–${b.end_number})`,
                      }))}
                      placeholder={
                        !newStaff.floor_id
                          ? "Select a floor first"
                          : blocksLoading
                            ? "Loading blocks..."
                            : blocks.length === 0
                              ? "No blocks configured"
                              : "-- Select Block --"
                      }
                      disabled={creatingStaff || blocksLoading || !newStaff.floor_id}
                      onChange={(blockId) => setNewStaff((prev) => ({ ...prev, block_id: blockId, slot_id: "" }))}
                      ariaLabel="Assign Block"
                    />
                  </label>

                  {/* Slot / Space */}
                  <label>
                    Assign Slot / Space
                    <ManagerSelect
                      value={newStaff.slot_id}
                      options={slots.map((s) => ({
                        value: s.id,
                        label: `${s.slot_number} (${s.parking_type || "car"})`,
                        disabled: s.is_assigned,
                        badge: s.is_assigned ? "assigned" : "available",
                        badgeText: s.is_assigned ? "Assigned" : "Available",
                      }))}
                      placeholder={
                        !newStaff.floor_id
                          ? "Select a floor first"
                          : blocks.length > 0 && !newStaff.block_id
                            ? "Select a block first"
                            : slotsLoading
                              ? "Loading slots..."
                              : slots.length === 0
                                ? "No slots available"
                                : "-- Select Slot --"
                      }
                      disabled={creatingStaff || slotsLoading || !newStaff.floor_id || (blocks.length > 0 && !newStaff.block_id)}
                      onChange={(slotId) => {
                        const foundSlot = slots.find((s) => s.id === slotId);
                        setNewStaff((prev) => ({
                          ...prev,
                          slot_id: slotId,
                          block_id: foundSlot?.area_id || prev.block_id,
                          floor_id: foundSlot?.floor_id || prev.floor_id,
                        }));
                      }}
                      ariaLabel="Assign Slot or Space"
                    />
                  </label>

                </div>
              </div>

              {createStaffError && (
                <p className="manager-add-staff-error" role="alert">
                  {createStaffError}
                </p>
              )}

              <div className="parking-staff-modal-footer">
                <button
                  type="button"
                  onClick={() => setShowCreateStaff(false)}
                  disabled={creatingStaff}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="assign-valet-btn"
                  disabled={creatingStaff}
                >
                  {creatingStaff ? "Adding..." : "Add Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT STAFF MODAL */}
      {showEditStaff && editingStaff && (
        <div
          className="parking-staff-modal-overlay manager-add-staff-overlay"
          onClick={() => !updatingStaff && setShowEditStaff(false)}
        >
          <div
            className="parking-staff-details-modal manager-add-staff-modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="parking-staff-modal-header">
              <div>
                <p>BRANCH STAFF</p>
                <h2>Edit Staff</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowEditStaff(false)}
                disabled={updatingStaff}
                aria-label="Close edit staff form"
              >
                ×
              </button>
            </div>

            <form className="manager-add-staff-form" onSubmit={handleUpdateStaff}>
              <div className="manager-add-staff-fields">
                <label>
                  Full Name
                  <input
                    name="name"
                    value={editStaffData.name}
                    onChange={(e) => setEditStaffData({ ...editStaffData, name: e.target.value })}
                    autoComplete="name"
                    required
                    disabled={updatingStaff}
                  />
                </label>
                <label>
                  Email Address
                  <input
                    name="email"
                    type="email"
                    value={editStaffData.email}
                    onChange={(e) => setEditStaffData({ ...editStaffData, email: e.target.value })}
                    autoComplete="email"
                    required
                    disabled={updatingStaff}
                  />
                </label>
                <label style={{ gridColumn: "span 2" }}>
                  Phone Number
                  <input
                    name="phone"
                    type="tel"
                    value={editStaffData.phone}
                    onChange={(e) => setEditStaffData({ ...editStaffData, phone: e.target.value })}
                    autoComplete="tel"
                    required
                    disabled={updatingStaff}
                  />
                </label>
              </div>

              {/* ---- ASSIGNMENT SECTION (EDIT) ---- */}
              <div className="manager-assign-section">
                <div className="manager-assign-section-title">Parking Assignment</div>
                <div className="manager-add-staff-fields">

                  {/* Branch */}
                  <label>
                    Branch
                    <ManagerSelect
                      value={editStaffData.hotel_id}
                      options={[
                        { value: "", label: "-- Select Branch --" },
                        ...branches.map((b) => ({ value: b.id, label: b.building_name }))
                      ]}
                      placeholder={branchesLoading ? "Loading branches..." : "-- Select Branch --"}
                      disabled={updatingStaff || branchesLoading}
                      onChange={(hotelId) => setEditStaffData((prev) => ({ ...prev, hotel_id: hotelId, floor_id: "", block_id: "", slot_id: "" }))}
                      ariaLabel="Select Branch"
                    />
                  </label>

                  {/* Level / Floor */}
                  <label>
                    Assign Level / Floor
                    <ManagerSelect
                      value={editStaffData.floor_id}
                      options={editFloors.map((f) => {
                        const isAssigned = (f.is_assigned || false) && f.id !== editingStaff?.floor_id;
                        const isCurrent = f.id === editingStaff?.floor_id;
                        return {
                          value: f.id,
                          label: f.floor_name || `Floor ${f.floor_number}`,
                          disabled: isAssigned,
                          badge: isAssigned ? "assigned" : isCurrent ? "current" : "available",
                          badgeText: isAssigned ? "Assigned" : isCurrent ? "Current" : "Available",
                        };
                      })}
                      placeholder={
                        !editStaffData.hotel_id
                          ? "Select a branch first"
                          : editFloorsLoading
                            ? "Loading floors..."
                            : editFloors.length === 0
                              ? "No floors configured"
                              : "-- Select Floor --"
                      }
                      disabled={updatingStaff || editFloorsLoading || !editStaffData.hotel_id}
                      onChange={(floorId) => setEditStaffData((prev) => ({ ...prev, floor_id: floorId, block_id: "", slot_id: "" }))}
                      ariaLabel="Assign Level or Floor"
                    />
                  </label>

                  {/* Block */}
                  <label>
                    Assign Block
                    <ManagerSelect
                      value={editStaffData.block_id}
                      options={editBlocks.map((b) => ({
                        value: b.id,
                        label: `Block ${b.block_code} (${b.start_number}–${b.end_number})`,
                      }))}
                      placeholder={
                        !editStaffData.floor_id
                          ? "Select a floor first"
                          : editBlocksLoading
                            ? "Loading blocks..."
                            : editBlocks.length === 0
                              ? "No blocks configured"
                              : "-- Select Block --"
                      }
                      disabled={updatingStaff || editBlocksLoading || !editStaffData.floor_id}
                      onChange={(blockId) => setEditStaffData((prev) => ({ ...prev, block_id: blockId, slot_id: "" }))}
                      ariaLabel="Assign Block"
                    />
                  </label>

                  {/* Slot / Space */}
                  <label>
                    Assign Slot / Space
                    <ManagerSelect
                      value={editStaffData.slot_id}
                      options={editSlots.map((s) => {
                        const isAssigned = (s.is_assigned || false) && s.id !== editingStaff?.slot_id;
                        const isCurrent = s.id === editingStaff?.slot_id;
                        return {
                          value: s.id,
                          label: `${s.slot_number} (${s.parking_type || "car"})`,
                          disabled: isAssigned,
                          badge: isAssigned ? "assigned" : isCurrent ? "current" : "available",
                          badgeText: isAssigned ? "Assigned" : isCurrent ? "Current" : "Available",
                        };
                      })}
                      placeholder={
                        !editStaffData.floor_id
                          ? "Select a floor first"
                          : editBlocks.length > 0 && !editStaffData.block_id
                            ? "Select a block first"
                            : editSlotsLoading
                              ? "Loading slots..."
                              : editSlots.length === 0
                                ? "No slots available"
                                : "-- Select Slot --"
                      }
                      disabled={updatingStaff || editSlotsLoading || !editStaffData.floor_id || (editBlocks.length > 0 && !editStaffData.block_id)}
                      onChange={(slotId) => {
                        const foundSlot = editSlots.find((s) => s.id === slotId);
                        setEditStaffData((prev) => ({
                          ...prev,
                          slot_id: slotId,
                          block_id: foundSlot?.area_id || prev.block_id,
                          floor_id: foundSlot?.floor_id || prev.floor_id,
                        }));
                      }}
                      ariaLabel="Assign Slot or Space"
                    />
                  </label>

                </div>
              </div>

              {editStaffError && (
                <p className="manager-add-staff-error" role="alert">
                  {editStaffError}
                </p>
              )}

              <div className="parking-staff-modal-footer">
                <button
                  type="button"
                  onClick={() => setShowEditStaff(false)}
                  disabled={updatingStaff}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="assign-valet-btn"
                  disabled={updatingStaff}
                >
                  {updatingStaff ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default ValetManagement;
