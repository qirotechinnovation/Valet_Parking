import React, { useState, useEffect, useMemo, useCallback, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  Users,
  Plus,
  Edit2,
  Trash2,
  Layers,
  MapPin,
  Car,
  CarFront,
  Search,
  Check,
  AlertCircle,
  RefreshCw,
  X,
  Info,
  Shield,
  Briefcase,
  Sliders,
  ChevronDown,
  Eye,
} from "lucide-react";
import {
  getBuildings,
  createBuilding,
  updateBuilding,
  deleteBuilding,
  configureHotel,
  getFloors,
  getBlocksByFloor,
} from "../../api/areaApi";
import {
  getAllStaff,
} from "../../api/adminApi";
import {
  createStaff,
  updateStaff,
  updateStaffStatus,
  rejectStaffRequest,
} from "../../api/staffApi";
import BranchSelector from "../common/BranchSelector";
import BranchDetails from "./BranchDetails";
import { getApiBaseUrl } from "../../api/apiConfig";
import "./InfraManagement.css";

const hotelImageSrc = (imagePath) => {
  if (!imagePath) return "";
  if (/^https?:\/\//i.test(imagePath) || imagePath.startsWith("data:")) return imagePath;
  return `${getApiBaseUrl()}${imagePath.startsWith("/") ? "" : "/"}${imagePath}`;
};

const hotelFormData = (fields, imageFile, clearImage = false) => {
  const formData = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined && value !== null) formData.append(key, String(value));
  });
  if (imageFile) formData.append("image", imageFile);
  else if (clearImage) formData.append("remove_image", "true");
  return formData;
};

const isPendingStaffRequest = (staff) => {
  if (!["manager", "parking_admin", "valet"].includes(staff?.role)) return false;
  return staff?.approval_status === "pending" ||
    (!staff?.approval_status && staff?.is_active === false);
};

const isInfraStaffRecord = (staff) => ["manager", "valet"].includes(staff?.role);

const isAdminDecisionPending = (staff) => {
  if (!isPendingStaffRequest(staff)) return false;
  return staff?.role === "valet"
    ? staff.admin_approval_status !== "accepted"
    : true;
};

const formatStaffRequestDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};

function InfraSelect({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
  disabled = false,
  required = false,
}) {
  const id = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState(null);
  const normalizedValue = String(value ?? "");
  const selectedIndex = options.findIndex(
    (option) => String(option.value ?? "") === normalizedValue
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setMenuPosition(null);
  }, []);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const preferredHeight = Math.min(280, Math.max(40, options.length * 40));
    const spaceAbove = rect.top - 8;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const opensAbove = spaceBelow < preferredHeight && spaceAbove > spaceBelow;

    setMenuPosition({
      left: rect.left,
      top: opensAbove ? rect.top - 6 : rect.bottom + 6,
      width: rect.width,
      maxHeight: Math.max(
        96,
        Math.min(280, opensAbove ? spaceAbove : spaceBelow)
      ),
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
    const handleOutsidePointer = (event) => {
      if (
        !triggerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        closeMenu();
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [isOpen, closeMenu]);

  const getNextEnabledIndex = (currentIndex, direction) => {
    for (let offset = 1; offset <= options.length; offset += 1) {
      const index = (currentIndex + direction * offset + options.length) % options.length;
      if (!options[index]?.disabled) return index;
    }
    return currentIndex;
  };

  const openMenu = () => {
    if (disabled) return;
    const firstEnabled = options.findIndex((option) => !option.disabled);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : Math.max(firstEnabled, 0));
    setIsOpen(true);
  };

  const chooseOption = (option) => {
    if (option.disabled) return;
    onChange(String(option.value ?? ""));
    closeMenu();
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!isOpen) {
        openMenu();
      } else {
        setActiveIndex((index) => getNextEnabledIndex(index, direction));
      }
      return;
    }

    if (event.key === "Home" || event.key === "End") {
      if (!isOpen) return;
      event.preventDefault();
      const indices = options
        .map((option, index) => (!option.disabled ? index : -1))
        .filter((index) => index >= 0);
      if (indices.length) {
        setActiveIndex(event.key === "Home" ? indices[0] : indices[indices.length - 1]);
      }
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (isOpen) {
        const option = options[activeIndex];
        if (option) chooseOption(option);
      } else {
        openMenu();
      }
      return;
    }

    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "Tab" && isOpen) {
      closeMenu();
    }
  };

  const menu = isOpen && menuPosition ? createPortal(
    <div
      ref={menuRef}
      id={`${id}-listbox`}
      className={`infra-dropdown-menu${menuPosition.opensAbove ? " infra-dropdown-menu--above" : ""}`}
      role="listbox"
      aria-label={ariaLabel}
      aria-required={required || undefined}
      style={{
        left: `${menuPosition.left}px`,
        top: `${menuPosition.top}px`,
        width: `${menuPosition.width}px`,
        maxHeight: `${menuPosition.maxHeight}px`,
      }}
    >
      {options.map((option, index) => {
        const optionValue = String(option.value ?? "");
        const isSelected = optionValue === normalizedValue;
        return (
          <div
            key={`${optionValue}-${option.label}`}
            id={`${id}-option-${index}`}
            className={`infra-dropdown-option${option.disabled ? " is-disabled" : ""}`}
            role="option"
            aria-selected={isSelected}
            aria-disabled={Boolean(option.disabled)}
            data-active={activeIndex === index}
            onMouseEnter={() => !option.disabled && setActiveIndex(index)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => chooseOption(option)}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "8px" }}>
              <span>{option.label}</span>
              {option.badge && (
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "9999px",
                    backgroundColor: option.badge === "assigned" ? "#fef2f2" : "#ecfdf5",
                    color: option.badge === "assigned" ? "#dc2626" : "#16a34a",
                    border: `1px solid ${option.badge === "assigned" ? "#fca5a5" : "#86efac"}`,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {option.badgeText || (option.badge === "assigned" ? "Assigned" : "Available")}
                </span>
              )}
            </div>
            {isSelected && <Check size={15} aria-hidden="true" style={{ marginLeft: "8px", flexShrink: 0 }} />}
          </div>
        );
      })}
    </div>,
    document.body
  ) : null;

  return (
    <div className={`infra-select ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className="infra-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={isOpen ? `${id}-option-${activeIndex}` : undefined}
        disabled={disabled}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="infra-select-value" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", paddingRight: "4px" }}>
          <span>{selectedOption?.label || options[0]?.label || ""}</span>
          {selectedOption?.badge && (
            <span
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                padding: "1px 7px",
                borderRadius: "9999px",
                backgroundColor: selectedOption.badge === "assigned" ? "#fef2f2" : "#ecfdf5",
                color: selectedOption.badge === "assigned" ? "#dc2626" : "#16a34a",
                border: `1px solid ${selectedOption.badge === "assigned" ? "#fca5a5" : "#86efac"}`,
                marginLeft: "8px",
                flexShrink: 0,
              }}
            >
              {selectedOption.badgeText || (selectedOption.badge === "assigned" ? "Assigned" : "Available")}
            </span>
          )}
        </span>
        <ChevronDown
          size={15}
          className={`infra-select-chevron${isOpen ? " is-open" : ""}`}
          aria-hidden="true"
        />
      </button>
      {menu}
    </div>
  );
}

export default function InfraManagement({ initialTab = "hotels" }) {
  const [activeTab, setActiveTab] = useState(initialTab); // "hotels" | "staff"
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Hotels state
  const [hotels, setHotels] = useState([]);
  const [hotelSearch, setHotelSearch] = useState("");
  const [hotelLocationFilter, setHotelLocationFilter] = useState("all");
  const [hotelStatusFilter, setHotelStatusFilter] = useState("all");
  const [hotelPage, setHotelPage] = useState(1);
  const [viewingBranch, setViewingBranch] = useState(null);

  // Staff state
  const [staffList, setStaffList] = useState([]);
  const [selectedStaffHotel, setSelectedStaffHotel] = useState("all");
  const [staffRoleFilter, setStaffRoleFilter] = useState("all");
  const [staffSearch, setStaffSearch] = useState("");

  // Hotel Modals
  const [showAddHotelModal, setShowAddHotelModal] = useState(false);
  const [showEditHotelModal, setShowEditHotelModal] = useState(false);
  const [editingHotel, setEditingHotel] = useState(null);
  const [hotelForm, setHotelForm] = useState({
    hotel_name: "",
    location: "",
    address: "",
    manager_id: "",
    image_url: "",
  });
  const [hotelImagePreview, setHotelImagePreview] = useState(null);
  const [hotelImageFile, setHotelImageFile] = useState(null);

  // Configure Infra Modal
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configHotel, setConfigHotel] = useState(null);
  const [configLevels, setConfigLevels] = useState([
    { floor_name: "Ground Floor", floor_number: 0, slot_count: 20, block_code: "G", parking_type: "car" },
  ]);
  const configSaveInProgress = useRef(false);

  // Staff Modals
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [showEditStaffModal, setShowEditStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [statusStaff, setStatusStaff] = useState(null);
  const [staffForm, setStaffForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    role: "manager",
    hotel_id: "",
    floor_id: "",
    block_id: "",
    position_name: "",
  });
  const [staffFloors, setStaffFloors] = useState([]);
  const [staffFloorsLoading, setStaffFloorsLoading] = useState(false);
  const [staffFloorsError, setStaffFloorsError] = useState("");
  const [staffBlocks, setStaffBlocks] = useState([]);
  const [staffBlocksLoading, setStaffBlocksLoading] = useState(false);
  const [staffBlocksError, setStaffBlocksError] = useState("");

  // Action loading flags
  const [actionLoading, setActionLoading] = useState(false);

  // Load all initial data
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [hotelsRes, staffRes] = await Promise.all([
        getBuildings(),
        getAllStaff({ staffScope: "infra_management" }),
      ]);

      if (hotelsRes?.buildings) {
        setHotels(hotelsRes.buildings);
      }
      if (staffRes?.users) {
        setStaffList(staffRes.users.filter(isInfraStaffRecord));
      }
    } catch (err) {
      console.error("Error loading infra data:", err);
      setError(err?.message || "Failed to load infrastructure data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Refresh the request list whenever Admin opens Staff Members, so requests
  // submitted while Infra Management is already mounted are included.
  useEffect(() => {
    if (activeTab === "staff") loadData();
  }, [activeTab, loadData]);

  useEffect(() => {
    setActiveTab(initialTab === "staff" ? "staff" : "hotels");
  }, [initialTab]);

  const isFloorAssignedToOtherValet = useCallback(
    (floor) => {
      if (!floor || !staffForm.hotel_id) return false;

      // 1. Check if backend flagged this floor as assigned to an active valet
      if (floor.is_assigned) {
        // If editing a valet, their currently assigned floor remains available to themselves
        if (editingStaff) {
          const valetInfo = floor.assigned_valet;
          if (
            valetInfo &&
            (valetInfo.user_id === editingStaff.id ||
              valetInfo.email === editingStaff.email ||
              valetInfo.id === editingStaff.employee_id)
          ) {
            return false;
          }
        }
        return true;
      }

      // 2. Cross-reference with in-memory staffList
      const activeValet = staffList.find((s) => {
        if (s.role !== "valet" || s.is_active === false) return false;
        if (s.hotel_id !== staffForm.hotel_id) return false;
        if (editingStaff && (s.id === editingStaff.id || s.email === editingStaff.email)) {
          return false;
        }
        return (
          (s.floor_id && s.floor_id === floor.id) ||
          (s.floor_name && s.floor_name.toLowerCase() === (floor.floor_name || "").toLowerCase())
        );
      });

      return Boolean(activeValet);
    },
    [staffForm.hotel_id, staffList, editingStaff]
  );

  useEffect(() => {
    let active = true;
    const isModalOpen = showAddStaffModal || showEditStaffModal;
    if (!isModalOpen || staffForm.role !== "valet" || !staffForm.hotel_id) {
      setStaffFloors([]);
      setStaffFloorsLoading(false);
      setStaffFloorsError("");
      return () => {
        active = false;
      };
    }

    setStaffFloors([]);
    setStaffFloorsLoading(true);
    setStaffFloorsError("");
    getFloors(staffForm.hotel_id)
      .then((res) => {
        if (!active) return;
        if (res?.success === false || !Array.isArray(res?.floors)) {
          throw new Error(res?.message || "Failed to load floors for the selected branch.");
        }
        const floors = res.floors;
        setStaffFloors(floors);
        setStaffForm((current) => {
          const currentFloor = floors.find((f) => f.id === current.floor_id);
          const currentFloorAvailable = currentFloor && !isFloorAssignedToOtherValet(currentFloor);
          if (currentFloorAvailable) {
            return current;
          }
          const firstAvailable = floors.find((f) => !isFloorAssignedToOtherValet(f));
          return {
            ...current,
            floor_id: firstAvailable ? firstAvailable.id : (floors[0]?.id || ""),
          };
        });
      })
      .catch((err) => {
        if (!active) return;
        console.error("Error loading floors for staff assignment:", err);
        const message = err?.message || "Failed to load floors for the selected branch.";
        setStaffFloorsError(message);
        setError(message);
      })
      .finally(() => {
        if (active) setStaffFloorsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [showAddStaffModal, showEditStaffModal, staffForm.role, staffForm.hotel_id, isFloorAssignedToOtherValet]);

  // Load the blocks for the selected floor and automatically choose the first
  // configured block. Admin can still change the selection in the dropdown.
  useEffect(() => {
    let active = true;
    const isModalOpen = showAddStaffModal || showEditStaffModal;
    if (!isModalOpen || staffForm.role !== "valet" || !staffForm.floor_id) {
      setStaffBlocks([]);
      setStaffBlocksLoading(false);
      setStaffBlocksError("");
      return () => { active = false; };
    }

    const floorId = staffForm.floor_id;
    setStaffBlocks([]);
    setStaffBlocksLoading(true);
    setStaffBlocksError("");
    getBlocksByFloor(floorId)
      .then((res) => {
        if (!active) return;
        if (res?.success === false || !Array.isArray(res?.blocks)) {
          throw new Error(res?.message || "Failed to load blocks for the selected floor.");
        }
        const blocks = res.blocks;
        setStaffBlocks(blocks);
        setStaffForm((current) => {
          if (current.floor_id !== floorId) return current;
          const selectedBlock = blocks.find((block) => block.id === current.block_id);
          const currentPost = String(editingStaff?.post_name || "");
          const previouslyAssignedBlock = blocks.find((block) =>
            currentPost === `Block ${block.block_code}` || currentPost.startsWith(`Block ${block.block_code} ·`)
          );
          return {
            ...current,
            block_id: selectedBlock?.id || previouslyAssignedBlock?.id || blocks[0]?.id || "",
          };
        });
      })
      .catch((err) => {
        if (!active) return;
        setStaffBlocksError(err?.message || "Failed to load blocks for the selected floor.");
      })
      .finally(() => {
        if (active) setStaffBlocksLoading(false);
      });

    return () => { active = false; };
  }, [showAddStaffModal, showEditStaffModal, staffForm.role, staffForm.floor_id, editingStaff?.post_name]);

  const showNotification = (msg, isErr = false) => {
    if (isErr) {
      setError(msg);
      setTimeout(() => setError(""), 5000);
    } else {
      setSuccess(msg);
      setTimeout(() => setSuccess(""), 4000);
    }
  };

  // -------------------------------------------------------------
  // HOTEL ACTIONS
  // -------------------------------------------------------------

  const handleCreateHotel = async (e) => {
    e.preventDefault();
    if (!hotelForm.hotel_name.trim()) {
      showNotification("Hotel name is required.", true);
      return;
    }
    try {
      setActionLoading(true);
      const res = await createBuilding(hotelFormData({
        hotel_name: hotelForm.hotel_name,
        location: hotelForm.location,
        address: hotelForm.address,
        manager_id: hotelForm.manager_id,
      }, hotelImageFile));
      if (res?.success) {
        showNotification("Hotel branch added successfully.");
        setShowAddHotelModal(false);
        setHotelForm({ hotel_name: "", location: "", address: "", manager_id: "", image_url: "" });
        setHotelImagePreview(null);
        setHotelImageFile(null);
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to create hotel.");
      }
    } catch (err) {
      showNotification(err.message || "Failed to create hotel branch.", true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdateHotel = async (e) => {
    e.preventDefault();
    if (!editingHotel) return;
    try {
      setActionLoading(true);
      const res = await updateBuilding(editingHotel.id, hotelFormData({
        building_name: hotelForm.hotel_name,
        address: hotelForm.address,
        location: hotelForm.location,
        status: editingHotel.status || "active",
        manager_id: hotelForm.manager_id,
      }, hotelImageFile, !hotelForm.image_url));
      if (res?.success) {
        showNotification("Hotel branch updated successfully.");
        setShowEditHotelModal(false);
        setEditingHotel(null);
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to update hotel.");
      }
    } catch (err) {
      showNotification(err.message || "Failed to update hotel branch.", true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteHotel = async (hotel) => {
    if (!window.confirm(`Are you sure you want to delete "${hotel.building_name}"?`)) return;
    try {
      setActionLoading(true);
      const res = await deleteBuilding(hotel.id);
      if (res?.success) {
        showNotification("Hotel branch deleted successfully.");
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to delete hotel.");
      }
    } catch (err) {
      showNotification(err.message || "Cannot delete hotel branch.", true);
    } finally {
      setActionLoading(false);
    }
  };

  // Configure parking levels
  const openConfigModal = async (hotel) => {
    setConfigHotel(hotel);
    setShowConfigModal(true);
    try {
      const res = await getFloors(hotel.id);
      if (res?.floors && Array.isArray(res.floors) && res.floors.length > 0) {
        setConfigLevels(
          res.floors.map((f) => {
            const blockCode = f.block_code || (f.floor_name || "L").replace(/[^a-zA-Z0-9]/g, "").slice(0, 2).toUpperCase() || "L1";
            return {
              id: f.id,
              floor_name: f.floor_name,
              floor_number: f.floor_number ?? 0,
              slot_count: f.total_slots || 20,
              block_code: blockCode,
              parking_type: "car",
            };
          })
        );
      } else {
        setConfigLevels([
          { floor_name: "Ground Floor", floor_number: 0, slot_count: 20, block_code: "G", parking_type: "car" },
        ]);
      }
    } catch {
      setConfigLevels([
        { floor_name: "Ground Floor", floor_number: 0, slot_count: 20, block_code: "G", parking_type: "car" },
      ]);
    }
  };

  const addConfigLevelRow = () => {
    const validNums = configLevels.map((l) => Number(l.floor_number)).filter((n) => !isNaN(n));
    const nextNum = validNums.length > 0 ? Math.max(...validNums) + 1 : 1;
    setConfigLevels([
      ...configLevels,
      {
        floor_name: `Level ${nextNum}`,
        floor_number: nextNum,
        slot_count: 20,
        block_code: `L${nextNum}`,
        parking_type: "car",
      },
    ]);
  };

  const removeConfigLevelRow = (index) => {
    if (configLevels.length <= 1) {
      showNotification("At least one level is required.", true);
      return;
    }
    setConfigLevels(configLevels.filter((_, idx) => idx !== index));
  };

  const handleSaveInfraConfig = async () => {
    if (!configHotel || configSaveInProgress.current) return;
    if (configLevels.length < 1 || configLevels.length > 20) {
      showNotification("Configure between 1 and 20 floors.", true);
      return;
    }
    const floorNumbers = configLevels.map((level) => Number(level.floor_number));
    const blockCodes = configLevels.map((level) => String(level.block_code || "").trim().toUpperCase());
    if (configLevels.some((level, index) =>
      !String(level.floor_name || "").trim() ||
      !Number.isInteger(floorNumbers[index]) ||
      !Number.isInteger(Number(level.slot_count)) || Number(level.slot_count) < 1 || Number(level.slot_count) > 200 ||
      !/^[A-Z0-9_-]{1,12}$/.test(blockCodes[index])
    )) {
      showNotification("Each floor needs a name, whole-number floor number, valid block code, and 1–200 slots.", true);
      return;
    }
    if (new Set(floorNumbers).size !== floorNumbers.length || new Set(blockCodes).size !== blockCodes.length) {
      showNotification("Floor numbers and block codes must be unique within this branch.", true);
      return;
    }
    try {
      configSaveInProgress.current = true;
      setActionLoading(true);
      const res = await configureHotel({
        building_id: configHotel.id,
        levels: configLevels,
      });
      if (res?.success) {
        showNotification(`Parking infrastructure configured for ${configHotel.building_name}!`);
        setShowConfigModal(false);
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to configure infrastructure.");
      }
    } catch (err) {
      showNotification(err.message || "Failed to configure infrastructure.", true);
    } finally {
      configSaveInProgress.current = false;
      setActionLoading(false);
    }
  };

  // -------------------------------------------------------------
  // STAFF ACTIONS
  // -------------------------------------------------------------

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    if (!staffForm.name || !staffForm.email || !staffForm.password) {
      showNotification("Name, email, and password are required.", true);
      return;
    }
    if (!staffForm.hotel_id) {
      showNotification("Select a hotel branch for this staff member.", true);
      return;
    }
    if (staffForm.role === "valet" && staffFloorsError) {
      showNotification(staffFloorsError, true);
      return;
    }
    if (staffForm.role === "valet" && staffFloorsLoading) {
      showNotification("Wait for the selected branch floors to finish loading.", true);
      return;
    }
    if (staffForm.role === "valet" && staffFloors.length > 0) {
      if (!staffForm.floor_id) {
        showNotification("Select a floor for this valet.", true);
        return;
      }
      const selectedFloor = staffFloors.find((f) => f.id === staffForm.floor_id);
      if (selectedFloor && isFloorAssignedToOtherValet(selectedFloor)) {
        showNotification(`The floor "${selectedFloor.floor_name || "selected"}" is already assigned to another active Valet. Please choose an available floor.`, true);
        return;
      }
    }
    if (staffForm.role === "valet" && (staffBlocksLoading || staffBlocksError)) {
      showNotification(staffBlocksError || "Wait for the selected floor blocks to finish loading.", true);
      return;
    }
    if (staffForm.role === "valet" && staffBlocks.length > 0 && !staffForm.block_id) {
      showNotification("Select a block for this valet.", true);
      return;
    }
    try {
      setActionLoading(true);
      const res = await createStaff(staffForm);
      if (res?.success) {
        showNotification("Staff member created and assigned successfully.");
        setShowAddStaffModal(false);
        setStaffForm({
          name: "",
          email: "",
          phone: "",
          password: "",
          role: "manager",
          hotel_id: hotels[0]?.id || "",
          floor_id: "",
          block_id: "",
          position_name: "",
        });
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to create staff member.");
      }
    } catch (err) {
      showNotification(err.message || "Failed to create staff member.", true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdateStaff = async (e) => {
    e.preventDefault();
    if (!editingStaff) return;
    if (staffForm.role === "valet") {
      if (!staffForm.hotel_id) {
        showNotification("Select the hotel branch for this Valet.", true);
        return;
      }
      if (staffFloorsLoading || staffFloorsError) {
        showNotification(staffFloorsError || "Wait for the selected branch floors to finish loading.", true);
        return;
      }
      const selectedFloor = staffFloors.find((floor) => floor.id === staffForm.floor_id);
      if (!selectedFloor) {
        showNotification("Select a floor from the selected hotel branch.", true);
        return;
      }
      if (isFloorAssignedToOtherValet(selectedFloor)) {
        showNotification(`The floor "${selectedFloor.floor_name || "selected"}" is assigned to another active Valet. Choose an available floor.`, true);
        return;
      }
      if (staffBlocksLoading || staffBlocksError) {
        showNotification(staffBlocksError || "Wait for the selected floor blocks to finish loading.", true);
        return;
      }
      if (staffBlocks.length > 0 && !staffForm.block_id) {
        showNotification("Select a block for this Valet.", true);
        return;
      }
    }
    try {
      setActionLoading(true);
      const res = await updateStaff(editingStaff.id, {
        name: staffForm.name,
        email: staffForm.email,
        phone: staffForm.phone,
        role: staffForm.role,
        hotel_id: staffForm.hotel_id,
        floor_id: staffForm.floor_id,
        block_id: staffForm.block_id,
        position_name: staffForm.position_name,
      });
      if (res?.success) {
        showNotification("Staff details and assignment updated.");
        setShowEditStaffModal(false);
        setEditingStaff(null);
        await loadData();
      } else {
        throw new Error(res?.message || "Failed to update staff.");
      }
    } catch (err) {
      showNotification(err.message || "Failed to update staff member.", true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleStaffStatus = (staff) => {
    setStatusStaff(staff);
  };

  const handleConfirmStaffStatus = async () => {
    if (!statusStaff) return;

    try {
      setActionLoading(true);
      const newStatus = !statusStaff.is_active;
      const res = await updateStaffStatus(statusStaff.id, newStatus);

      if (!res?.success) {
        throw new Error(res?.message || "Failed to change staff status.");
      }

      showNotification(
        res.message || `Staff ${newStatus ? "activated" : "deactivated"} successfully.`
      );
      setStatusStaff(null);
      await loadData();
    } catch (err) {
      showNotification(err?.message || "Failed to change staff status.", true);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectStaffRequest = async (staff) => {
    const confirmed = window.confirm(
      `Reject ${staff.name}'s ${staff.role === "manager" ? "Manager" : "Valet"} joining request?`
    );
    if (!confirmed) return;

    try {
      setActionLoading(true);
      const res = await rejectStaffRequest(staff.id);
      if (!res?.success) {
        throw new Error(res?.message || "Failed to reject the joining request.");
      }
      showNotification(res.message || "Joining request rejected.");
      await loadData();
    } catch (err) {
      showNotification(err?.message || "Failed to reject the joining request.", true);
    } finally {
      setActionLoading(false);
    }
  };

  // Filtered lists
  const hotelLocations = useMemo(
    () => [...new Set(hotels.map((hotel) => hotel.location?.trim()).filter(Boolean))].sort(),
    [hotels]
  );

  const filteredHotels = useMemo(() => {
    const query = hotelSearch.trim().toLowerCase();
    return hotels.filter((hotel) => {
      const location = hotel.location?.trim() || "";
      const status = String(hotel.status || "active").toLowerCase();
      const matchesSearch =
        !query ||
        hotel.building_name?.toLowerCase().includes(query) ||
        location.toLowerCase().includes(query) ||
        hotel.display_address?.toLowerCase().includes(query) ||
        hotel.address?.toLowerCase().includes(query) ||
        hotel.manager?.name?.toLowerCase().includes(query) ||
        hotel.manager?.email?.toLowerCase().includes(query);
      const matchesLocation =
        hotelLocationFilter === "all" || location === hotelLocationFilter;
      const matchesStatus =
        hotelStatusFilter === "all" || status === hotelStatusFilter;
      return matchesSearch && matchesLocation && matchesStatus;
    });
  }, [hotels, hotelSearch, hotelLocationFilter, hotelStatusFilter]);

  const hotelPageSize = 10;
  const hotelPageCount = Math.max(1, Math.ceil(filteredHotels.length / hotelPageSize));
  const paginatedHotels = filteredHotels.slice(
    (hotelPage - 1) * hotelPageSize,
    hotelPage * hotelPageSize
  );

  const hotelSummary = useMemo(() => {
    const locationsCount = new Set(
      hotels.map((hotel) => hotel.location?.trim().toLowerCase()).filter(Boolean)
    ).size;
    const parkingSlots = hotels.reduce(
      (total, hotel) => total + Number(hotel.slots_count || 0),
      0
    );
    return { locationsCount, parkingSlots };
  }, [hotels]);

  useEffect(() => {
    setHotelPage(1);
  }, [hotelSearch, hotelLocationFilter, hotelStatusFilter]);

  useEffect(() => {
    if (hotelPage > hotelPageCount) setHotelPage(hotelPageCount);
  }, [hotelPage, hotelPageCount]);

  const filteredStaff = useMemo(() => {
    return staffList.filter((s) => {
      // This page lists only Manager and Valet accounts.
      if (!isInfraStaffRecord(s)) return false;

      // Hotel branch filter
      if (selectedStaffHotel !== "all") {
        if (s.hotel_id !== selectedStaffHotel) return false;
      }

      // Role filter
      if (staffRoleFilter !== "all") {
        if (s.role !== staffRoleFilter) return false;
      }

      // Search term
      if (staffSearch.trim()) {
        const query = staffSearch.toLowerCase();
        const matchesName = s.name?.toLowerCase().includes(query);
        const matchesEmail = s.email?.toLowerCase().includes(query);
        const matchesPhone = s.phone?.toLowerCase().includes(query);
        const matchesHotel = s.hotel_name?.toLowerCase().includes(query);
        if (!matchesName && !matchesEmail && !matchesPhone && !matchesHotel) return false;
      }

      return true;
    });
  }, [staffList, selectedStaffHotel, staffRoleFilter, staffSearch]);

  if (viewingBranch) {
    return (
      <BranchDetails
        branchId={viewingBranch.id}
        initialBranch={viewingBranch}
        fontScopeClass="infra-hotels-font-scope"
        onBack={() => setViewingBranch(null)}
      />
    );
  }

  return (
    <div className={`infra-container ${activeTab === "hotels" ? "infra-hotels-font-scope" : ""}`}>
      <div className="infra-header">
        <div className="infra-header-row">
          <div className="infra-title-section">
            <span className="infra-title-accent" aria-hidden="true" />
            <div>
              <h1 className="admin-page-title">Infra Management</h1>
            </div>
          </div>

          <div className="infra-tabs" role="tablist" aria-label="Infrastructure management">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "hotels"}
              className={`infra-tab-btn ${activeTab === "hotels" ? "active" : ""}`}
              onClick={() => setActiveTab("hotels")}
            >
              <Building2 size={16} />
              Add &amp; Manage Hotels ({hotels.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "staff"}
              className={`infra-tab-btn ${activeTab === "staff" ? "active" : ""}`}
              onClick={() => setActiveTab("staff")}
            >
              <Users size={16} />
              Staff Members ({staffList.filter(isInfraStaffRecord).length})
            </button>
          </div>
        </div>
        {activeTab === "hotels" && (
          <button
            type="button"
            className="infra-btn-primary infra-add-hotel"
            onClick={() => {
              setHotelForm({ hotel_name: "", location: "", address: "", manager_id: "", image_url: "" });
              setHotelImagePreview(null);
              setHotelImageFile(null);
              setShowAddHotelModal(true);
            }}
          >
            <Plus size={16} />
            Add New Hotel Branch
          </button>
        )}
      </div>

      {/* Notifications */}
      {success && (
        <div className="infra-alert success">
          <Check size={16} />
          <span>{success}</span>
        </div>
      )}
      {error && (
        <div className="infra-alert error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* ========================================================
          TAB A: HOTELS & INFRASTRUCTURE
          ======================================================== */}
      {activeTab === "hotels" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="infra-summary-grid">
            <div className="infra-summary-card">
              <div className="infra-summary-icon"><Building2 size={26} strokeWidth={2} /></div>
              <div className="infra-summary-copy">
                <strong>{hotels.length}</strong>
                <span>Total Branches</span>
              </div>
              <Building2 className="infra-summary-decoration" size={72} strokeWidth={2} aria-hidden="true" />
            </div>
            <div className="infra-summary-card">
              <div className="infra-summary-icon"><MapPin size={26} strokeWidth={2} /></div>
              <div className="infra-summary-copy">
                <strong>{hotelSummary.locationsCount}</strong>
                <span>Total Locations</span>
              </div>
              <MapPin className="infra-summary-decoration" size={72} strokeWidth={2} aria-hidden="true" />
            </div>
            <div className="infra-summary-card">
              <div className="infra-summary-icon"><Users size={26} strokeWidth={2} /></div>
              <div className="infra-summary-copy">
                <strong>{staffList.filter(isInfraStaffRecord).length}</strong>
                <span>Total Staff</span>
              </div>
              <Users className="infra-summary-decoration" size={72} strokeWidth={2} aria-hidden="true" />
            </div>
            <div className="infra-summary-card">
              <div className="infra-summary-icon"><CarFront size={26} strokeWidth={2} /></div>
              <div className="infra-summary-copy">
                <strong>{hotelSummary.parkingSlots.toLocaleString()}</strong>
                <span>Total Parking Slots</span>
              </div>
              <CarFront className="infra-summary-decoration" size={72} strokeWidth={2} aria-hidden="true" />
            </div>
          </div>

          <div className="infra-actions-bar infra-hotel-toolbar">
            <div className="infra-search-box">
              <Search size={17} />
              <input
                type="text"
                placeholder="Search hotel name, location or address..."
                value={hotelSearch}
                onChange={(e) => setHotelSearch(e.target.value)}
              />
            </div>
            <InfraSelect
              className="infra-filter-select"
              ariaLabel="Filter by location"
              value={hotelLocationFilter}
              onChange={setHotelLocationFilter}
              options={[
                { value: "all", label: "All Locations" },
                ...hotelLocations.map((location) => ({ value: location, label: location })),
              ]}
            />
            <InfraSelect
              className="infra-filter-select"
              ariaLabel="Filter by status"
              value={hotelStatusFilter}
              onChange={setHotelStatusFilter}
              options={[
                { value: "all", label: "All Status" },
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
            />
          </div>

          <div className="infra-hotel-table-wrap">
            <table className="infra-hotel-table">
              <thead>
                <tr>
                  <th>Hotel Branch</th>
                  <th>Location</th>
                  <th>Levels</th>
                  <th>Parking Slots</th>
                  <th>Staff Count</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td className="infra-table-message" colSpan="7"><RefreshCw size={18} className="spin" /> Loading hotel branches...</td></tr>
                ) : paginatedHotels.length === 0 ? (
                  <tr><td className="infra-table-message" colSpan="7">No hotel branches match the selected criteria.</td></tr>
                ) : paginatedHotels.map((hotel) => {
                  const imageUrl = hotelImageSrc(hotel.image_url || hotel.building_image_url || hotel.photo_url || hotel.image);
                  const isInactive = String(hotel.status || "active").toLowerCase() === "inactive";
                  const staffCount = staffList.filter(
                    (staff) => staff.hotel_id === hotel.id && isInfraStaffRecord(staff)
                  ).length;
                  return (
                    <tr key={hotel.id}>
                      <td>
                        <div className="infra-branch-cell">
                          <div className="infra-branch-image">
                            {imageUrl ? (
                              <img src={imageUrl} alt="" />
                            ) : (
                              <Building2 size={22} />
                            )}
                          </div>
                          <div className="infra-branch-copy">
                            <strong>{hotel.building_name}</strong>
                            <span className="infra-manager-name">
                              {hotel.manager?.name || "No manager assigned"}
                            </span>
                            {hotel.manager?.email && (
                              <span className="infra-manager-email">{hotel.manager.email}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="infra-location-cell">
                          <MapPin size={15} />
                          <div>
                            <strong>{hotel.location || "Location not provided"}</strong>
                            <span>{hotel.display_address || hotel.address || "Address not provided"}</span>
                          </div>
                        </div>
                      </td>
                      <td><span className="infra-table-metric"><Layers size={16} />{hotel.floors_count ?? 0} Levels</span></td>
                      <td><span className="infra-table-metric"><Car size={16} />{hotel.slots_count ?? 0} Slots</span></td>
                      <td><span className="infra-table-metric"><Users size={16} />{staffCount} Staff</span></td>
                      <td>
                        <span className={`infra-hotel-status ${isInactive ? "inactive" : "active"}`}>
                          <i />
                          {isInactive ? "Inactive" : "Active"}
                        </span>
                      </td>
                      <td>
                        <div className="infra-row-actions">
                          <button
                            type="button"
                            className="infra-btn-config"
                            onClick={() => openConfigModal(hotel)}
                          >
                            <Layers size={13} /> Configure
                          </button>
                          <button
                            type="button"
                            className="infra-btn-view"
                            onClick={() => setViewingBranch(hotel)}
                            title="View Branch Details"
                          >
                            <Eye size={13} /> View
                          </button>
                          <button
                            type="button"
                            className="infra-btn-edit"
                            onClick={() => {
                              setEditingHotel(hotel);
                              const existingImg = hotel.image_url || hotel.building_image_url || hotel.photo_url || hotel.image || "";
                              setHotelForm({
                                hotel_name: hotel.building_name,
                                location: hotel.location || "",
                                address: hotel.display_address || hotel.address || "",
                                manager_id: hotel.manager?.id || "",
                                image_url: existingImg,
                              });
                              setHotelImageFile(null);
                              setHotelImagePreview(hotelImageSrc(existingImg) || null);
                              setShowEditHotelModal(true);
                            }}
                          >
                            <Edit2 size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            className="infra-btn-del"
                            onClick={() => handleDeleteHotel(hotel)}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="infra-pagination">
            <span>
              Showing {filteredHotels.length === 0 ? 0 : (hotelPage - 1) * hotelPageSize + 1}–{Math.min(hotelPage * hotelPageSize, filteredHotels.length)} of {filteredHotels.length} hotels
            </span>
            <div className="infra-pagination-controls">
              <button
                type="button"
                aria-label="Previous page"
                disabled={hotelPage <= 1}
                onClick={() => setHotelPage((page) => Math.max(1, page - 1))}
              >
                <ChevronDown size={16} />
              </button>
              <strong>{hotelPage}</strong>
              <button
                type="button"
                aria-label="Next page"
                disabled={hotelPage >= hotelPageCount}
                onClick={() => setHotelPage((page) => Math.min(hotelPageCount, page + 1))}
              >
                <ChevronDown size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          TAB B: STAFF MEMBERS WITH HOTEL ASSIGNMENT
          ======================================================== */}
      {activeTab === "staff" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Controls Bar */}
          <div className="infra-staff-controls" style={{ display: "flex", flexDirection: "column", gap: "12px", background: "#fff", padding: "16px 20px", borderRadius: "14px", border: "1px solid #f1e4e6" }}>
            {/* Row 1: Branch pills — all visible, wrap if needed */}
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "12px", fontWeight: "700", color: "#42235e", whiteSpace: "nowrap" }}>Hotel Branch:</span>
              {/* All Branches pill */}
              <button
                type="button"
                onClick={() => setSelectedStaffHotel("all")}
                style={{
                  display: "inline-flex", alignItems: "center", gap: "6px",
                  padding: "6px 14px", borderRadius: "9999px", border: "1.5px solid",
                  borderColor: selectedStaffHotel === "all" ? "#bc9b6a" : "#ebdcf3",
                  background: selectedStaffHotel === "all" ? "linear-gradient(135deg,#42235e,#5b2f82)" : "#fff",
                  color: selectedStaffHotel === "all" ? "#fff" : "#4b5563",
                  fontSize: "12px", fontWeight: "600", cursor: "pointer", whiteSpace: "nowrap"
                }}
              >
                All Branches
                <span style={{ background: selectedStaffHotel === "all" ? "#bc9b6a" : "#f5edf9", color: selectedStaffHotel === "all" ? "#3b0714" : "#42235e", fontSize: "10px", fontWeight: "700", padding: "1px 6px", borderRadius: "10px" }}>
                  {hotels.length}
                </span>
              </button>
              {/* Individual hotel pills */}
              {hotels.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setSelectedStaffHotel(h.id)}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: "6px",
                    padding: "6px 14px", borderRadius: "9999px", border: "1.5px solid",
                    borderColor: selectedStaffHotel === h.id ? "#bc9b6a" : "#ebdcf3",
                    background: selectedStaffHotel === h.id ? "linear-gradient(135deg,#42235e,#5b2f82)" : "#fff",
                    color: selectedStaffHotel === h.id ? "#fff" : "#4b5563",
                    fontSize: "12px", fontWeight: "600", cursor: "pointer", whiteSpace: "nowrap"
                  }}
                >
                  <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: selectedStaffHotel === h.id ? "#bc9b6a" : "#cbd5e1", flexShrink: 0 }} />
                  {h.building_name}
                  {h.location && <span style={{ fontSize: "10px", opacity: 0.75 }}>{h.location}</span>}
                </button>
              ))}
            </div>

            {/* Row 2: Role filter + Search + Add button */}
            <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
              {/* Role Filter */}
              <InfraSelect
                className="infra-role-filter"
                ariaLabel="Filter staff by role"
                value={staffRoleFilter}
                onChange={setStaffRoleFilter}
                options={[
                  { value: "all", label: "All Roles" },
                  { value: "manager", label: "Managers Only" },
                  { value: "valet", label: "Valets Only" },
                ]}
              />

              {/* Search */}
              <div className="infra-search-box" style={{ minWidth: "220px", flex: 1 }}>
                <Search size={15} color="#9ca3af" />
                <input
                  type="text"
                  placeholder="Search name, email, phone, or branch..."
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                />
              </div>

              <span className="infra-pending-request-count">
                Pending requests: <strong>{staffList.filter((staff) => isInfraStaffRecord(staff) && isPendingStaffRequest(staff)).length}</strong>
              </span>

              <button
                type="button"
                className="infra-btn-primary"
                style={{ marginLeft: "auto", whiteSpace: "nowrap" }}
                onClick={() => {
                  setStaffForm({
                    name: "",
                    email: "",
                    phone: "",
                    password: "",
                    role: "manager",
                    hotel_id: hotels[0]?.id || "",
                    floor_id: "",
                    block_id: "",
                    position_name: "",
                  });
                  setShowAddStaffModal(true);
                }}
              >
                <Plus size={16} />
                Add Staff Member
              </button>
            </div>
          </div>

          {/* Staff Table */}
          <div className="infra-staff-table-wrap" style={{ background: "#fff", borderRadius: "16px", border: "1px solid #e5e7eb", overflow: "auto", boxShadow: "0 4px 16px rgba(0,0,0,0.02)" }}>
            <table className="infra-staff-table" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Staff Member</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Requested Role</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Contact</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Hotel Branch</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Assigned Level</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Request Date</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase" }}>Approval Status</th>
                  <th style={{ padding: "14px 18px", fontSize: "12px", fontWeight: "700", color: "#475569", textTransform: "uppercase", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: "center", padding: "40px", color: "#6b7280" }}>
                      <RefreshCw size={20} className="spin" style={{ margin: "0 auto 8px auto" }} />
                      Loading staff...
                    </td>
                  </tr>
                ) : filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan="8" style={{ textAlign: "center", padding: "40px", color: "#6b7280" }}>
                      No staff members or pending joining requests match the selected criteria.
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((staff) => (
                    <tr key={staff.id} style={{ borderBottom: "1px solid #f1f5f9", transition: "background 0.15s" }}>
                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <div style={{
                            width: "36px",
                            height: "36px",
                            borderRadius: "50%",
                            background: staff.role === "manager" ? "#fef3c7" : "#e0f2fe",
                            color: staff.role === "manager" ? "#92400e" : "#0369a1",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontWeight: "700",
                            fontSize: "13px"
                          }}>
                            {staff.name ? staff.name.charAt(0).toUpperCase() : "U"}
                          </div>
                          <div>
                            <div style={{ fontWeight: "600", fontSize: "13.5px", color: "#111827" }}>{staff.name}</div>
                            <div style={{ fontSize: "12px", color: "#6b7280" }}>{staff.email}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "14px 18px" }}>
                        <span style={{
                          padding: "4px 10px",
                          borderRadius: "20px",
                          fontSize: "12px",
                          fontWeight: "600",
                          background: staff.role === "manager" ? "#f7f2fb" : "#f0fdf4",
                          color: staff.role === "manager" ? "#42235e" : "#15803d",
                        }}>
                          {staff.role === "manager" ? "Manager" : "Valet"}
                        </span>
                      </td>
                      <td style={{ padding: "14px 18px", fontSize: "13px", color: "#4b5563" }}>
                        {staff.phone || "Not provided"}
                      </td>
                      <td style={{ padding: "14px 18px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: "600", color: "#374151", fontSize: "13px" }}>
                          <Building2 size={15} color="#42235e" />
                          <span>{staff.hotel_name || "Unassigned"}</span>
                        </div>
                      </td>
                      <td style={{ padding: "14px 18px", fontSize: "13px", color: "#4b5563" }}>
                        {staff.floor_name || "All Levels / Main"}
                      </td>
                      <td style={{ padding: "14px 18px", fontSize: "12px", color: "#4b5563" }}>
                        {formatStaffRequestDate(staff.created_at)}
                      </td>
                      <td style={{ padding: "14px 18px" }}>
                        {(() => {
                          const pending = isPendingStaffRequest(staff);
                          const rejected = staff.approval_status === "rejected";
                          const label = pending && staff.role === "valet"
                            ? "Awaiting Request"
                            : pending
                            ? "Pending Approval"
                            : rejected
                              ? "Rejected"
                              : staff.is_active
                                ? "Approved · Active"
                                : "Approved · Inactive";
                          const statusClass = pending
                            ? "is-pending"
                            : rejected
                              ? "is-rejected"
                              : staff.is_active
                                ? "is-active"
                                : "is-inactive";
                          return (
                            <span className={`infra-staff-status-badge ${statusClass}`} aria-label={label}>{label}</span>
                          );
                        })()}
                      </td>
                      <td style={{ padding: "14px 18px", textAlign: "right" }}>
                        <div className="infra-staff-row-actions">
                          {isAdminDecisionPending(staff) && (
                            <button
                              type="button"
                              className="infra-btn-activate-staff"
                              onClick={() => handleToggleStaffStatus(staff)}
                              disabled={actionLoading}
                              aria-label={`Approve ${staff.name}'s joining request`}
                            >
                              Approve
                            </button>
                          )}
                          {isAdminDecisionPending(staff) && (
                            <button
                              type="button"
                              className="infra-btn-reject-staff"
                              onClick={() => handleRejectStaffRequest(staff)}
                              disabled={actionLoading}
                              aria-label={`Reject ${staff.name}'s joining request`}
                            >
                              Reject
                            </button>
                          )}
                          {!isPendingStaffRequest(staff) && staff.approval_status !== "rejected" && !staff.is_active && (
                            <button
                              type="button"
                              className="infra-btn-activate-staff"
                              onClick={() => handleToggleStaffStatus(staff)}
                              disabled={actionLoading}
                              aria-label={`Activate ${staff.name}`}
                            >
                              Activate
                            </button>
                          )}
                          {!isPendingStaffRequest(staff) && staff.approval_status !== "rejected" && staff.is_active && (
                            <button
                              type="button"
                              className="infra-btn-deactivate-staff"
                              onClick={() => handleToggleStaffStatus(staff)}
                              disabled={actionLoading}
                              aria-label={`Deactivate ${staff.name}`}
                            >
                              Deactivate
                            </button>
                          )}
                          {staff.approval_status !== "rejected" && !isPendingStaffRequest(staff) && <button
                            type="button"
                            className="infra-btn-reassign-staff"
                            onClick={() => {
                              setEditingStaff(staff);
                              setStaffForm({
                                name: staff.name || "",
                                email: staff.email || "",
                                phone: staff.phone || "",
                                password: "",
                                role: staff.role || "manager",
                                hotel_id: staff.hotel_id || "",
                                floor_id: staff.floor_id || "",
                                block_id: staff.block_id || "",
                                position_name: staff.position_name || "",
                              });
                              setShowEditStaffModal(true);
                            }}
                          >
                            Reassign Hotel
                          </button>}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: ADD HOTEL
          ======================================================== */}
      {showAddHotelModal && (
        <div className="infra-modal-overlay">
          <div className="infra-modal infra-hotel-modal infra-add-hotel-modal">
            <div className="infra-modal-head">
              <h3>Add New Hotel Branch</h3>
              <button
                type="button"
                className="infra-close-btn"
                onClick={() => { setShowAddHotelModal(false); setHotelImagePreview(null); }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateHotel} className="infra-form-grid infra-hotel-form">
              <div className="infra-form-group">
                <label>Hotel Branch Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Pune Grand, Mumbai Regency, Vadodara Royal, Delhi Central"
                  value={hotelForm.hotel_name}
                  onChange={(e) => setHotelForm({ ...hotelForm, hotel_name: e.target.value })}
                  required
                />
              </div>

              <div className="infra-form-group">
                <label>City / Location *</label>
                <input
                  type="text"
                  placeholder="e.g. Pune, Mumbai, Vadodara, Delhi"
                  value={hotelForm.location}
                  onChange={(e) => setHotelForm({ ...hotelForm, location: e.target.value })}
                  required
                />
              </div>

              <div className="infra-form-group">
                <label>Full Address</label>
                <textarea
                  rows="3"
                  placeholder="Street address, landmark, PIN code"
                  value={hotelForm.address}
                  onChange={(e) => setHotelForm({ ...hotelForm, address: e.target.value })}
                />
              </div>

              {/* Hotel Branch Image Upload */}
              <div className="infra-form-group">
                <label>
                  Hotel Branch Image <span className="infra-optional-tag">(Optional)</span>
                </label>
                <div className="infra-img-upload-wrap">
                  <label className="infra-img-upload-label" htmlFor="hotel-img-upload">
                    <span className="infra-img-upload-icon">📷</span>
                    <span>{hotelImagePreview ? "Change Image" : "Upload Image"}</span>
                    <input
                      id="hotel-img-upload"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="infra-img-upload-input"
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (!file) return;
                        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                          showNotification("Choose a JPEG, PNG, or WebP image.", true);
                          e.target.value = "";
                          return;
                        }
                        setHotelImageFile(file);
                        setHotelImagePreview(URL.createObjectURL(file));
                        setHotelForm((current) => ({ ...current, image_url: file.name }));
                      }}
                    />
                  </label>
                  {hotelImagePreview && (
                    <div className="infra-img-preview-wrap">
                      <img src={hotelImagePreview} alt="Hotel preview" className="infra-img-preview" />
                      <button
                        type="button"
                        className="infra-img-remove-btn"
                        onClick={() => {
                          setHotelImagePreview(null);
                          setHotelImageFile(null);
                          setHotelForm({ ...hotelForm, image_url: "" });
                        }}
                      >
                        ✕ Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="infra-form-group">
                <label>Assign Branch Manager</label>
                <InfraSelect
                  className="infra-form-select"
                  ariaLabel="Assign branch manager"
                  value={hotelForm.manager_id || ""}
                  onChange={(managerId) => setHotelForm({ ...hotelForm, manager_id: managerId })}
                  options={[
                    { value: "", label: "-- No Manager Assigned --" },
                    ...staffList
                      .filter((s) => s.role === "manager" || s.role === "parking_admin")
                      .map((m) => ({
                        value: m.id,
                        label: `${m.name} (${m.email}) ${m.hotel_name ? `- Current: ${m.hotel_name}` : ""}`,
                      })),
                  ]}
                />
              </div>

              <div className="infra-modal-foot">
                <button
                  type="button"
                  className="infra-btn-secondary"
                  onClick={() => {
                    setShowAddHotelModal(false);
                    setHotelImagePreview(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="infra-btn-primary"
                  disabled={actionLoading}
                >
                  {actionLoading ? "Saving..." : "Create Hotel Branch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: EDIT HOTEL
          ======================================================== */}
      {showEditHotelModal && (
        <div className="infra-modal-overlay">
          <div
            className="infra-modal infra-hotel-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infra-edit-hotel-title"
          >
            <div className="infra-modal-head">
              <h3 id="infra-edit-hotel-title">Edit Hotel Branch</h3>
              <button
                type="button"
                className="infra-close-btn"
                onClick={() => {
                  setShowEditHotelModal(false);
                  setHotelImagePreview(null);
                }}
                aria-label="Close edit hotel branch form"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleUpdateHotel} className="infra-form-grid infra-hotel-form">
              <div className="infra-form-group">
                <label>Hotel Branch Name *</label>
                <input
                  type="text"
                  value={hotelForm.hotel_name}
                  onChange={(e) => setHotelForm({ ...hotelForm, hotel_name: e.target.value })}
                  required
                />
              </div>

              <div className="infra-form-group">
                <label>City / Location *</label>
                <input
                  type="text"
                  value={hotelForm.location}
                  onChange={(e) => setHotelForm({ ...hotelForm, location: e.target.value })}
                  required
                />
              </div>

              <div className="infra-form-group">
                <label>Full Address</label>
                <textarea
                  rows="3"
                  value={hotelForm.address}
                  onChange={(e) => setHotelForm({ ...hotelForm, address: e.target.value })}
                />
              </div>

              {/* Hotel Branch Image Upload */}
              <div className="infra-form-group">
                <label>
                  Hotel Branch Image <span className="infra-optional-tag">(Optional)</span>
                </label>
                <div className="infra-img-upload-wrap">
                  <label className="infra-img-upload-label" htmlFor="hotel-img-upload-edit">
                    <span className="infra-img-upload-icon">📷</span>
                    <span>{hotelImagePreview ? "Change Image" : "Upload Image"}</span>
                    <input
                      id="hotel-img-upload-edit"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="infra-img-upload-input"
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (!file) return;
                        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                          showNotification("Choose a JPEG, PNG, or WebP image.", true);
                          e.target.value = "";
                          return;
                        }
                        setHotelImageFile(file);
                        setHotelImagePreview(URL.createObjectURL(file));
                        setHotelForm((current) => ({ ...current, image_url: file.name }));
                      }}
                    />
                  </label>
                  {hotelImagePreview && (
                    <div className="infra-img-preview-wrap">
                      <img src={hotelImagePreview} alt="Hotel preview" className="infra-img-preview" />
                      <button
                        type="button"
                        className="infra-img-remove-btn"
                        onClick={() => {
                          setHotelImagePreview(null);
                          setHotelImageFile(null);
                          setHotelForm({ ...hotelForm, image_url: "" });
                        }}
                      >
                        ✕ Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="infra-form-group">
                <label>Assign Branch Manager</label>
                <InfraSelect
                  className="infra-form-select"
                  ariaLabel="Assign branch manager"
                  value={hotelForm.manager_id || ""}
                  onChange={(managerId) => setHotelForm({ ...hotelForm, manager_id: managerId })}
                  options={[
                    { value: "", label: "-- No Manager Assigned --" },
                    ...staffList
                      .filter((s) => s.role === "manager" || s.role === "parking_admin")
                      .map((m) => ({
                        value: m.id,
                        label: `${m.name} (${m.email}) ${m.hotel_name ? `- Current: ${m.hotel_name}` : ""}`,
                      })),
                  ]}
                />
              </div>

              <div className="infra-modal-foot">
                <button
                  type="button"
                  className="infra-btn-secondary"
                  onClick={() => {
                    setShowEditHotelModal(false);
                    setHotelImagePreview(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="infra-btn-primary"
                  disabled={actionLoading}
                >
                  {actionLoading ? "Updating..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: CONFIGURE PARKING LEVELS & SLOTS
          ======================================================== */}
      {showConfigModal && configHotel && (
        <div className="infra-modal-overlay">
          <div
            className="infra-modal infra-modal-lg infra-config-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infra-config-title"
          >
            <div className="infra-modal-head infra-config-head">
              <div>
                <h3 id="infra-config-title">Configure Parking Infrastructure</h3>
                <p className="infra-config-hotel-meta">
                  Hotel: <strong>{configHotel.building_name}</strong> ({configHotel.location || "City"})
                </p>
              </div>
              <button
                type="button"
                className="infra-close-btn infra-config-close"
                onClick={() => setShowConfigModal(false)}
                aria-label="Close parking infrastructure configuration"
              >
                <X size={18} />
              </button>
            </div>

            <div className="infra-config-content">
              <div className="infra-config-table-wrap">
                <table className="infra-levels-table">
                  <thead>
                    <tr>
                      <th>Floor / Level Name</th>
                      <th style={{ width: "90px" }}>Floor #</th>
                      <th style={{ width: "110px" }}>Block Code</th>
                      <th style={{ width: "110px" }}>Slot Count</th>
                      <th style={{ width: "120px" }}>Vehicle Type</th>
                      <th style={{ width: "40px" }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {configLevels.map((lvl, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            type="text"
                            value={lvl.floor_name}
                            onChange={(e) => {
                              const updated = [...configLevels];
                              updated[idx].floor_name = e.target.value;
                              setConfigLevels(updated);
                            }}
                            placeholder="e.g. Basement 1, Ground Floor"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            value={lvl.floor_number}
                            onChange={(e) => {
                              const updated = [...configLevels];
                              updated[idx].floor_number = Number(e.target.value);
                              setConfigLevels(updated);
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={lvl.block_code}
                            onChange={(e) => {
                              const updated = [...configLevels];
                              updated[idx].block_code = e.target.value.toUpperCase();
                              setConfigLevels(updated);
                            }}
                            placeholder="B1, G, L1"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="1"
                            max="200"
                            value={lvl.slot_count}
                            onChange={(e) => {
                              const updated = [...configLevels];
                              updated[idx].slot_count = Number(e.target.value);
                              setConfigLevels(updated);
                            }}
                          />
                        </td>
                        <td>
                          <InfraSelect
                            className="infra-level-select"
                            ariaLabel={`Parking type for level ${idx + 1}`}
                            value={lvl.parking_type}
                            onChange={(parkingType) => {
                              const updated = [...configLevels];
                              updated[idx].parking_type = parkingType;
                              setConfigLevels(updated);
                            }}
                            options={[
                              { value: "car", label: "Car" },
                              { value: "suv", label: "SUV" },
                              { value: "bike", label: "Bike" },
                              { value: "ev", label: "EV" },
                            ]}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="infra-config-delete-button"
                            onClick={() => removeConfigLevelRow(idx)}
                            aria-label={`Remove level ${lvl.floor_name || idx + 1}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="infra-config-add-row">
                <button
                  type="button"
                  className="infra-btn-secondary infra-config-add-level"
                  onClick={addConfigLevelRow}
                >
                  <Plus size={15} /> Add Another Level
                </button>
              </div>
            </div>

            <div className="infra-modal-foot infra-config-footer">
              <button
                type="button"
                className="infra-btn-secondary"
                onClick={() => setShowConfigModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="infra-btn-primary"
                onClick={handleSaveInfraConfig}
                disabled={actionLoading}
              >
                {actionLoading ? "Configuring..." : "Generate Parking Slots"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: CHANGE STAFF ACCESS
          ======================================================== */}
      {statusStaff && (
        <div
          className="infra-modal-overlay"
          onClick={() => !actionLoading && setStatusStaff(null)}
        >
          <div
            className="infra-modal infra-staff-status-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infra-staff-status-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="infra-modal-head">
              <div>
                <p className="infra-status-eyebrow">STAFF ACCESS</p>
                <h3 id="infra-staff-status-title">
                  {isPendingStaffRequest(statusStaff)
                    ? "Approve Joining Request?"
                    : statusStaff.is_active
                      ? "Deactivate Staff?"
                      : "Activate Staff?"}
                </h3>
              </div>
              <button
                type="button"
                className="infra-close-btn"
                onClick={() => setStatusStaff(null)}
                disabled={actionLoading}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            <p className="infra-staff-status-message">
              {isPendingStaffRequest(statusStaff)
                ? statusStaff.role === "valet"
                  ? `Approving ${statusStaff.name}'s Valet joining request at ${statusStaff.hotel_name || "the selected branch"} will activate the account and its existing branch/floor assignments immediately.`
                  : `Approve ${statusStaff.name}'s Manager joining request for ${statusStaff.hotel_name || "the selected branch"}? This will activate their staff account and branch assignments.`
                : statusStaff.is_active
                  ? `Deactivate ${statusStaff.name}? They will lose access to their account. Their staff record will remain and can be reactivated later.`
                  : `Activate ${statusStaff.name}? They will regain access to their account.`}
            </p>

            <div className="infra-modal-foot">
              <button
                type="button"
                className="infra-btn-secondary"
                onClick={() => setStatusStaff(null)}
                disabled={actionLoading}
              >
                Cancel
              </button>
              <button
                type="button"
                className={
                  statusStaff.is_active
                    ? "infra-btn-deactivate-confirm"
                    : "infra-btn-primary"
                }
                onClick={handleConfirmStaffStatus}
                disabled={actionLoading}
              >
                {actionLoading
                  ? "Updating..."
                  : isPendingStaffRequest(statusStaff)
                    ? "Approve Request"
                    : statusStaff.is_active
                      ? "Deactivate Staff"
                      : "Activate Staff"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: ADD STAFF MEMBER
          ======================================================== */}
      {showAddStaffModal && (
        <div className="infra-modal-overlay">
          <div
            className="infra-modal infra-staff-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infra-add-staff-title"
          >
            <div className="infra-modal-head infra-staff-head">
              <div>
                <p className="infra-modal-eyebrow">STAFF MANAGEMENT</p>
                <h3 id="infra-add-staff-title">Add New Staff Member</h3>
              </div>
              <button
                type="button"
                className="infra-close-btn infra-staff-close"
                onClick={() => setShowAddStaffModal(false)}
                aria-label="Close add staff member form"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateStaff} className="infra-staff-form">
              {/* Row 1: Full Name + Email */}
              <div className="infra-form-row2">
                <div className="infra-form-group">
                  <label>Full Name <span className="infra-req">*</span></label>
                  <input
                    type="text"
                    placeholder="e.g. Rahul Sharma"
                    value={staffForm.name}
                    onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                    required
                  />
                </div>
                <div className="infra-form-group">
                  <label>Email Address <span className="infra-req">*</span></label>
                  <input
                    type="email"
                    placeholder="staff@conradpune.com"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                    required
                  />
                </div>
              </div>

              {/* Row 2: Phone + Password */}
              <div className="infra-form-row2">
                <div className="infra-form-group">
                  <label>Phone Number</label>
                  <input
                    type="text"
                    placeholder="+91 9876543210"
                    value={staffForm.phone}
                    onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                  />
                </div>
                <div className="infra-form-group">
                  <label>Password <span className="infra-req">*</span></label>
                  <input
                    type="password"
                    placeholder="Minimum 6 characters"
                    value={staffForm.password}
                    onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                    required
                  />
                </div>
              </div>

              {/* Row 3: Role + Hotel Branch */}
              <div className="infra-form-row2">
                <div className="infra-form-group">
                  <label>Role <span className="infra-req">*</span></label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Staff role"
                    value={staffForm.role}
                    onChange={(role) => setStaffForm({ ...staffForm, role, floor_id: "", block_id: "" })}
                    options={[
                      { value: "manager", label: "Manager" },
                      { value: "valet", label: "Valet" },
                    ]}
                  />
                </div>
                <div className="infra-form-group">
                  <label>Assign to Hotel Branch <span className="infra-req">*</span></label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Assign staff to hotel branch"
                    value={staffForm.hotel_id}
                    required
                    onChange={(hotelId) => setStaffForm({ ...staffForm, hotel_id: hotelId, floor_id: "", block_id: "" })}
                    options={[
                      { value: "", label: "-- Select Hotel Branch --" },
                      ...hotels.map((h) => ({
                        value: h.id,
                        label: `${h.building_name} (${h.location || "City"})`,
                      })),
                    ]}
                  />
                </div>
              </div>

              {/* Valet position (conditional) */}
              {staffForm.role === "valet" && (
                <>
                  <div className="infra-form-group">
                    <label>Assign to Floor <span className="infra-req">*</span></label>
                    <InfraSelect
                      className="infra-form-select"
                      ariaLabel="Assign valet to floor"
                      value={staffForm.floor_id}
                      required={staffFloors.length > 0}
                      onChange={(floorId) => setStaffForm({ ...staffForm, floor_id: floorId, block_id: "" })}
                      disabled={staffFloorsLoading || Boolean(staffFloorsError) || !staffForm.hotel_id || staffFloors.length === 0}
                      options={
                        staffFloorsLoading
                          ? [{ value: "", label: "Loading floors..." }]
                          : staffFloorsError
                            ? [{ value: "", label: "Unable to load floors" }]
                            : staffFloors.length > 0
                              ? staffFloors.map((floor) => {
                                  const isAssigned = isFloorAssignedToOtherValet(floor);
                                  return {
                                    value: floor.id,
                                    label: floor.floor_name || `Floor ${floor.floor_number}`,
                                    disabled: isAssigned,
                                    badge: isAssigned ? "assigned" : "available",
                                    badgeText: isAssigned ? "Assigned" : "Available",
                                  };
                                })
                              : [{ value: "", label: "No floors configured" }]
                      }
                    />
                    {(staffFloorsLoading || staffFloorsError || (staffFloors.length > 0 && staffFloors.every((f) => isFloorAssignedToOtherValet(f))) || (!staffFloors.length && staffForm.hotel_id)) && (
                      <small style={{ color: "#6b7280", fontSize: "11.5px" }}>
                        {staffFloorsLoading
                          ? "Loading available floors..."
                          : staffFloorsError
                          ? staffFloorsError
                          : staffFloors.length > 0
                            ? staffFloors.every((f) => isFloorAssignedToOtherValet(f))
                              ? "⚠️ All floors in this branch are currently assigned to other active valets."
                              : ""
                            : staffForm.hotel_id
                              ? "No floors are configured yet. Configure this branch before assigning a Valet."
                              : ""}
                      </small>
                    )}
                  </div>
                  <div className="infra-form-group">
                    <label>Assign Block</label>
                    <InfraSelect
                      className="infra-form-select"
                      ariaLabel="Assign valet to block"
                      value={staffForm.block_id}
                      onChange={(blockId) => setStaffForm({ ...staffForm, block_id: blockId })}
                      disabled={staffBlocksLoading || Boolean(staffBlocksError) || !staffForm.floor_id || staffBlocks.length === 0}
                      options={
                        staffBlocksLoading
                          ? [{ value: "", label: "Loading blocks..." }]
                          : staffBlocksError
                            ? [{ value: "", label: "Unable to load blocks" }]
                            : staffBlocks.length > 0
                              ? staffBlocks.map((block) => ({
                                  value: block.id,
                                  label: `Block ${block.block_code} (${block.start_number}–${block.end_number})`,
                                }))
                              : [{ value: "", label: staffForm.floor_id ? "No blocks configured" : "Select a floor first" }]
                      }
                    />
                    {(staffBlocksLoading || staffBlocksError || (!staffBlocks.length && staffForm.floor_id)) && (
                      <small style={{ color: "#6b7280", fontSize: "11.5px" }}>
                        {staffBlocksLoading
                          ? "Loading blocks for the selected floor..."
                          : staffBlocksError
                            ? staffBlocksError
                            : "No blocks are configured for this floor. Configure a block before assigning one."}
                      </small>
                    )}
                  </div>
                  <div className="infra-form-group">
                    <label>Position / Standing Post</label>
                    <input
                      type="text"
                      placeholder="e.g. Front Entrance, Main Gate, Basement Entry"
                      value={staffForm.position_name}
                      onChange={(e) => setStaffForm({ ...staffForm, position_name: e.target.value })}
                    />
                  </div>
                </>
              )}

              {/* Info box */}
              {staffForm.role === "manager" && (
                <div className="infra-role-info">
                  <Info size={16} aria-hidden="true" />
                  <p>This staff member will be assigned as the <strong>Dedicated Branch Manager</strong> for the selected hotel branch. They will only see and manage parking operations for that specific branch.</p>
                </div>
              )}

              <div className="infra-modal-foot">
                <button type="button" className="infra-btn-secondary" onClick={() => setShowAddStaffModal(false)}>Cancel</button>
                <button type="submit" className="infra-btn-primary" disabled={actionLoading}>
                  {actionLoading ? "Creating..." : "Create & Assign Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: EDIT & REASSIGN STAFF MEMBER
          ======================================================== */}
      {showEditStaffModal && editingStaff && (
        <div className="infra-modal-overlay">
          <div
            className="infra-modal infra-staff-modal infra-edit-staff-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="infra-edit-staff-title"
          >
            <div className="infra-modal-head infra-staff-head">
              <div>
                <p className="infra-modal-eyebrow">STAFF MANAGEMENT</p>
                <h3 id="infra-edit-staff-title">Edit Staff &amp; Hotel Assignment</h3>
                <p className="infra-modal-sub">Update staff details and branch assignment.</p>
              </div>
              <button
                type="button"
                className="infra-close-btn infra-staff-close"
                onClick={() => setShowEditStaffModal(false)}
                aria-label="Close edit staff form"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleUpdateStaff} className="infra-staff-form infra-edit-staff-form">
              <div className="infra-form-row2">
                <div className="infra-form-group">
                  <label>Full Name</label>
                  <input
                    type="text"
                    value={staffForm.name}
                    onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                    required
                  />
                </div>

                <div className="infra-form-group">
                  <label>Email Address</label>
                  <input
                    type="email"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="infra-form-row2">
                <div className="infra-form-group">
                  <label>Role</label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Staff role"
                    value={staffForm.role}
                    onChange={(role) => setStaffForm({ ...staffForm, role })}
                    options={[
                      { value: "manager", label: "Manager" },
                      { value: "valet", label: "Valet" },
                    ]}
                  />
                </div>

                <div className="infra-form-group">
                  <label>Assign to Hotel Branch</label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Assign staff to hotel branch"
                    value={staffForm.hotel_id}
                    onChange={(hotelId) => setStaffForm({ ...staffForm, hotel_id: hotelId, floor_id: "", block_id: "" })}
                    options={[
                      { value: "", label: "-- Select Hotel Branch --" },
                      ...hotels.map((h) => ({
                        value: h.id,
                        label: `${h.building_name} (${h.location || "City"})`,
                      })),
                    ]}
                  />
                </div>
              </div>

              {staffForm.role === "valet" && (
                <>
                <div className="infra-form-group">
                  <label>Assign to Floor <span className="infra-req">*</span></label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Assign valet to floor"
                    value={staffForm.floor_id}
                    required={staffFloors.length > 0}
                    onChange={(floorId) => setStaffForm({ ...staffForm, floor_id: floorId, block_id: "" })}
                    disabled={staffFloorsLoading || Boolean(staffFloorsError) || !staffForm.hotel_id || staffFloors.length === 0}
                    options={
                      staffFloorsLoading
                        ? [{ value: "", label: "Loading floors..." }]
                        : staffFloorsError
                          ? [{ value: "", label: "Unable to load floors" }]
                          : staffFloors.length > 0
                            ? staffFloors.map((floor) => {
                                const isAssigned = isFloorAssignedToOtherValet(floor);
                                return {
                                  value: floor.id,
                                  label: floor.floor_name || `Floor ${floor.floor_number}`,
                                  disabled: isAssigned,
                                  badge: isAssigned ? "assigned" : "available",
                                  badgeText: isAssigned ? "Assigned" : "Available",
                                };
                              })
                            : [{ value: "", label: "No floors configured" }]
                    }
                  />
                  {(staffFloorsLoading || staffFloorsError || (staffFloors.length > 0 && staffFloors.every((f) => isFloorAssignedToOtherValet(f))) || (!staffFloors.length && staffForm.hotel_id)) && (
                    <small style={{ color: "#6b7280", fontSize: "11.5px" }}>
                      {staffFloorsLoading
                        ? "Loading available floors..."
                        : staffFloorsError
                        ? staffFloorsError
                        : staffFloors.length > 0
                          ? staffFloors.every((f) => isFloorAssignedToOtherValet(f))
                            ? "⚠️ All other floors in this branch are currently assigned to active valets."
                            : ""
                          : staffForm.hotel_id
                            ? "No floors are configured yet. Configure this branch before assigning a Valet."
                            : ""}
                    </small>
                  )}
                </div>
                <div className="infra-form-group">
                  <label>Assign Block</label>
                  <InfraSelect
                    className="infra-form-select"
                    ariaLabel="Assign valet to block"
                    value={staffForm.block_id}
                    onChange={(blockId) => setStaffForm({ ...staffForm, block_id: blockId })}
                    disabled={staffBlocksLoading || Boolean(staffBlocksError) || !staffForm.floor_id || staffBlocks.length === 0}
                    options={
                      staffBlocksLoading
                        ? [{ value: "", label: "Loading blocks..." }]
                        : staffBlocksError
                          ? [{ value: "", label: "Unable to load blocks" }]
                          : staffBlocks.length > 0
                            ? staffBlocks.map((block) => ({
                                value: block.id,
                                label: `Block ${block.block_code} (${block.start_number}–${block.end_number})`,
                              }))
                            : [{ value: "", label: staffForm.floor_id ? "No blocks configured" : "Select a floor first" }]
                    }
                  />
                  {(staffBlocksLoading || staffBlocksError || (!staffBlocks.length && staffForm.floor_id)) && (
                    <small style={{ color: "#6b7280", fontSize: "11.5px" }}>
                      {staffBlocksLoading
                        ? "Loading blocks for the selected floor..."
                        : staffBlocksError
                          ? staffBlocksError
                          : "No blocks are configured for this floor. Configure a block before assigning one."}
                    </small>
                  )}
                </div>
                </>
              )}

              <div className="infra-modal-foot">
                <button
                  type="button"
                  className="infra-btn-secondary"
                  onClick={() => setShowEditStaffModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="infra-btn-primary"
                  disabled={actionLoading}
                >
                  {actionLoading ? "Updating..." : "Save Assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
