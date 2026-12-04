import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  ChevronDown,
  RefreshCw,
  Search,
  Settings2,
  X,
  CircleParking,
  Loader2,
  CheckCircle2,
  UserCheck,
  Phone,
  Clock,
  Car as CarIcon,
  Ticket,
  ShieldCheck,
  Sparkles,
  Zap,
  Check,
  ArrowDown,
  ArrowUp,
  Maximize2,
  Building2,
  LayoutGrid,
  Grid3X3
} from "lucide-react";

import { useRealtimeSync } from "../../hooks/useRealtimeSync";
import "./css/ParkingSlots.css";
import apiClient from "../../api/apiClient";
import { getValetParkingSlots } from "../../api/parkingApi";
import { getBuildings } from "../../api/areaApi";
import BranchSelector from "../common/BranchSelector";

/* ==========================================================================
   LIVE ELAPSED DURATION HOOK
   Calculates live ticking duration HH:MM:SS matching reference dashboard
   ========================================================================== */
function useElapsedTimer(startTime) {
  const [elapsed, setElapsed] = useState("00:00:00");

  useEffect(() => {
    if (!startTime) {
      // Do not display a fabricated duration when the session has no timestamp.
      setElapsed("--:--:--");
      return;
    }

    const calculate = () => {
      const start = new Date(startTime).getTime();
      const now = Date.now();
      const diffMs = Math.max(0, now - start);

      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

      const pad = (n) => String(n).padStart(2, "0");
      setElapsed(`${pad(hours)}:${pad(minutes)}:${pad(seconds)}`);
    };

    calculate();
    const interval = setInterval(calculate, 1000);
    return () => clearInterval(interval);
  }, [startTime]);

  return elapsed;
}

/* ==========================================================================
   REALISTIC TOP-DOWN CAR SVG
   High-detail bird's-eye view sports sedan with metallic sheen, glass roof,
   headlights, taillights and drop shadow
   ========================================================================== */
const TopDownRealisticCar = ({ color = "white", className = "" }) => {
  // Map car colors to luxury metallic gradients
  const colorNorm = String(color || "").toLowerCase();
  const idPrefix = useId().replace(/:/g, "");

  let bodyGradientStart = "#FFFFFF";
  let bodyGradientMid = "#eae3e5";
  let bodyGradientEnd = "#ae9fa3";
  let highlightColor = "#FFFFFF";

  if (colorNorm.includes("black") || colorNorm.includes("dark")) {
    bodyGradientStart = "#443a3c";
    bodyGradientMid = "#252021";
    bodyGradientEnd = "#120f10";
    highlightColor = "#766569";
  } else if (colorNorm.includes("red") || colorNorm.includes("crimson")) {
    bodyGradientStart = "#EF4444";
    bodyGradientMid = "#B91C1C";
    bodyGradientEnd = "#7F1D1D";
    highlightColor = "#FCA5A5";
  } else if (colorNorm.includes("blue") || colorNorm.includes("navy")) {
    bodyGradientStart = "#e0ac51";
    bodyGradientMid = "#d09125";
    bodyGradientEnd = "#8a621e";
    highlightColor = "#efd2a1";
  } else if (colorNorm.includes("grey") || colorNorm.includes("gray") || colorNorm.includes("silver")) {
    bodyGradientStart = "#e1cbd0";
    bodyGradientMid = "#b399a0";
    bodyGradientEnd = "#644c52";
    highlightColor = "#f9f1f3";
  }

  const gradId = `carBodyGrad_${idPrefix}`;
  const windshieldGradId = `windshieldGrad_${idPrefix}`;
  const sunroofGradId = `sunroofGrad_${idPrefix}`;
  const shadowId = `carDepthShadow_${idPrefix}`;

  return (
    <svg
      className={`topdown-car-svg ${className}`}
      viewBox="0 0 54 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="27" y1="2" x2="27" y2="98" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={bodyGradientStart} />
          <stop offset="30%" stopColor={bodyGradientMid} />
          <stop offset="75%" stopColor={bodyGradientEnd} />
          <stop offset="100%" stopColor={bodyGradientMid} />
        </linearGradient>

        <linearGradient id={windshieldGradId} x1="27" y1="18" x2="27" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#411822" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#2a0f16" />
          <stop offset="100%" stopColor="#150f04" />
        </linearGradient>

        <linearGradient id={sunroofGradId} x1="27" y1="46" x2="27" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#411822" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#16090c" />
        </linearGradient>

        <filter id={shadowId} x="-30%" y="-15%" width="160%" height="135%">
          <feDropShadow dx="0" dy="6" stdDeviation="4.5" floodColor="#2a0f16" floodOpacity="0.4" />
        </filter>
      </defs>

      <g filter={`url(#${shadowId})`}>
        {/* Wheels & Tires */}
        <rect x="2.5" y="16" width="4.5" height="15" rx="2" fill="#272022" stroke="#000" strokeWidth="0.5" />
        <rect x="47" y="16" width="4.5" height="15" rx="2" fill="#272022" stroke="#000" strokeWidth="0.5" />
        <rect x="2.5" y="68" width="4.5" height="16" rx="2" fill="#272022" stroke="#000" strokeWidth="0.5" />
        <rect x="47" y="68" width="4.5" height="16" rx="2" fill="#272022" stroke="#000" strokeWidth="0.5" />

        {/* Side Mirrors */}
        <path d="M4.5 32C2 31.5 1 33 1.5 35.5L3.5 38.5H6.5L6 33.5L4.5 32Z" fill={bodyGradientMid} stroke="#644c52" strokeWidth="0.5" />
        <path d="M49.5 32C52 31.5 53 33 52.5 35.5L50.5 38.5H47.5L48 33.5L49.5 32Z" fill={bodyGradientMid} stroke="#644c52" strokeWidth="0.5" />

        {/* Outer Aerodynamic Car Body */}
        <path
          d="M17 3.5C12.5 4.5 9 9 8 16L5.5 38C5 43.5 5 56.5 5.5 62L8 84C9 91 12.5 95.5 17 96.5C20.5 97.2 33.5 97.2 37 96.5C41.5 95.5 45 91 46 84L48.5 62C49 56.5 49 43.5 48.5 38L46 16C45 9 41.5 4.5 37 3.5C33.5 2.8 20.5 2.8 17 3.5Z"
          fill={`url(#${gradId})`}
          stroke="#644c52"
          strokeWidth="0.8"
        />

        {/* Hood Contours & Center Character Lines */}
        <path d="M16 5.5L19 20M38 5.5L35 20" stroke={highlightColor} strokeWidth="0.8" strokeOpacity="0.6" strokeLinecap="round" />
        <path d="M21 4L22 17M33 4L32 17" stroke="#50383e" strokeWidth="0.5" strokeOpacity="0.4" />

        {/* Front Headlights - Xenon Ice Blue Flare */}
        <polygon points="10,6 16,5 15,10 9,11" fill="#faf2e4" />
        <polygon points="44,6 38,5 39,10 45,11" fill="#faf2e4" />
        <ellipse cx="12.5" cy="8" rx="2" ry="1.2" fill="#38BDF8" />
        <ellipse cx="41.5" cy="8" rx="2" ry="1.2" fill="#38BDF8" />

        {/* Front Windshield */}
        <path
          d="M13.5 21C15 15 19 12.5 27 12.5C35 12.5 39 15 40.5 21L43.5 37C44 39.5 42 41 39.5 41H14.5C12 41 10 39.5 10.5 37L13.5 21Z"
          fill={`url(#${windshieldGradId})`}
          stroke="#411822"
          strokeWidth="0.7"
        />
        {/* Windshield Reflection Sheen */}
        <path d="M15 20C18 15 24 14 27 14" stroke="#FFFFFF" strokeWidth="1.2" strokeOpacity="0.4" strokeLinecap="round" />

        {/* Panoramic Glass Sunroof */}
        <rect x="15" y="44" width="24" height="24" rx="2" fill={`url(#${sunroofGradId})`} stroke="#411822" strokeWidth="0.6" />
        <line x1="17" y1="56" x2="37" y2="56" stroke="#50383e" strokeWidth="0.5" strokeOpacity="0.6" />

        {/* Rear Windshield */}
        <path
          d="M13 71C14 69 16.5 68 20 68H34C37.5 68 40 69 41 71L43 80C43.5 82 41.5 83.5 39.5 83.5H14.5C12.5 83.5 10.5 82 11 80L13 71Z"
          fill={`url(#${windshieldGradId})`}
          stroke="#411822"
          strokeWidth="0.7"
        />

        {/* Rear Spoiler / Trunk Lip */}
        <path d="M13 88C18 89.5 36 89.5 41 88" stroke="#411822" strokeWidth="1.2" strokeLinecap="round" />

        {/* Rear LED Taillight Strip with Red Glow */}
        <rect x="10.5" y="87" width="9" height="3" rx="1.2" fill="#DC2626" />
        <rect x="34.5" y="87" width="9" height="3" rx="1.2" fill="#DC2626" />
        <line x1="19.5" y1="88.5" x2="34.5" y2="88.5" stroke="#EF4444" strokeWidth="1" strokeOpacity="0.8" />
      </g>
    </svg>
  );
};

/* ==========================================================================
   CAR RENDER IN THE SPACE TELEMETRY PANEL
   Reuses the parking-bay illustration to keep both views in sync.
   ========================================================================== */
const InspectorCarIllustration = ({ color = "white" }) => {
  return (
    <div className="inspector-car-visual">
      <div className="inspector-car-ambient-glow" />
      <TopDownRealisticCar color={color} className="inspector-topdown-car-svg" />
    </div>
  );
};

/* ==========================================================================
   PARKING BAY (GRID ITEM)
   ========================================================================== */
const ParkingBayItem = ({ slot, selected, onClick }) => {
  const status = String(slot.status || "available").toLowerCase();
  const isOccupied = status === "occupied" || Boolean(slot.assigned_vehicle);
  const isMaintenance = status === "maintenance";
  const isRetrieval = status === "retrieval";
  const isReady = status === "ready";
  const isReserved = status === "reserved";
  const isCharging = status === "charging";

  return (
    <div className="parking-bay-item-wrap">
      <button
        type="button"
        className={`luxury-parking-bay ${status} ${selected ? "is-selected" : ""}`}
        onClick={() => onClick(slot)}
        aria-label={`Parking slot ${slot.slot_number}, ${status}`}
        aria-pressed={selected}
      >
        <div className="bay-top-row">
          <span className="bay-slot-id">{slot.slot_number}</span>
          <span className={`bay-status-pulse ${status}`} title={status} />
        </div>

        <div className="bay-vehicle-canvas">
          {isOccupied ? (
            <TopDownRealisticCar color={slot.vehicle_color || "white"} />
          ) : isMaintenance ? (
            <div className="bay-maintenance-icon" title="Under Maintenance">
              <Settings2 size={20} />
              <span>SERVICE</span>
            </div>
          ) : (
            <div className="bay-open-target">
              <span className="open-crosshair" />
              <span className="open-label">FREE</span>
            </div>
          )}
        </div>

        <div className="bay-footer-info">
          {slot.assigned_vehicle ? (
            <div className="bay-license-pill">
              <span className="plate-text">{slot.assigned_vehicle}</span>
            </div>
          ) : slot.parking_type === "ev" ? (
            <div className="bay-spec-pill ev">
              <Zap size={10} />
              <span>EV BAY</span>
            </div>
          ) : (
            <span className="bay-available-hint">Vacant</span>
          )}
        </div>

        {selected && <div className="bay-golden-glow-ring" />}
      </button>
    </div>
  );
};

/* ==========================================================================
   ZONE UTILITIES
   ========================================================================== */
const getZoneName = (zone) => {
  const normalized = String(zone || "").toUpperCase();
  if (normalized === "VIP") return "VIP Executive";
  if (normalized === "EV") return "EV Charging";
  if (normalized === "ACCESSIBLE") return "Accessible";
  if (/^[A-Z0-9]{1,6}$/.test(normalized)) return `Block ${normalized}`;
  return zone || "Block";
};

const getZoneKey = (slot) => {
  // 1. Prefer the actual configured block_code from parking_areas (most accurate)
  if (slot?.block_code && String(slot.block_code).trim()) {
    return String(slot.block_code).trim().toUpperCase();
  }

  // 2. Fall back to the zone field if present
  const raw = typeof slot?.zone === "object"
    ? slot.zone.zone_code || slot.zone.zone_name
    : String(slot?.zone || "").trim();
  if (raw) {
    return raw.toUpperCase() === "ACCESSIBLE" ? "Accessible" : raw.toUpperCase();
  }

  // 3. Last resort: parse the slot_number to extract block code
  // Slot numbers are formatted as HOTEL-BLOCKCODE-NUM (e.g. MAN-GR-01)
  // Extract the middle segment (block code) rather than the first segment (hotel prefix)
  const slotNumber = String(slot?.slot_number || "");
  const parts = slotNumber.split("-");
  if (parts.length >= 3) {
    // Format: PREFIX-BLOCKCODE-NUM → return BLOCKCODE
    return parts[1].toUpperCase();
  }
  if (parts.length === 2) {
    // Format: BLOCKCODE-NUM → return BLOCKCODE
    return parts[0].toUpperCase();
  }
  // Single segment: take leading letters
  const match = slotNumber.match(/^[A-Za-z]+/);
  return match?.[0]?.toUpperCase() || "A";
};

// Slots are created by the super admin as blocks (A-01 ... A-50). The grid is
// just those slots laid out block by block, in slot-number order.
const GRID_COLUMNS = 6;

const ParkingFilterDropdown = ({ value, onChange, options, label }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = React.useRef(null);
  const menuId = useId();
  const selectedOption = options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = (event) => {
      if (!dropdownRef.current?.contains(event.target)) setIsOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className={`custom-select-box ${isOpen ? "is-open" : ""}`} ref={dropdownRef}>
      <button
        type="button"
        className="parking-filter-select"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen((open) => !open)}
      >
        <span>{selectedOption?.label}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {isOpen && (
        <div className="parking-filter-options" id={menuId} role="listbox" aria-label={label}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                className={`parking-filter-option ${selected ? "selected" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
              >
                <span>{option.label}</span>
                {selected && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const createBlockLayout = (slots) => {
  const groups = new Map();

  slots.forEach((slot) => {
    const key = getZoneKey(slot);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(slot);
  });

  const zones = [];
  const laidOut = [];

  [...groups.keys()].sort().forEach((key) => {
    const zone = {
      id: key,
      zone_name: getZoneName(key),
      zone_code: key,
      map_cols: GRID_COLUMNS,
    };

    const ordered = [...groups.get(key)].sort((a, b) =>
      String(a.slot_number || "").localeCompare(String(b.slot_number || ""), undefined, { numeric: true })
    );

    ordered.forEach((slot, index) => {
      laidOut.push({
        ...slot,
        zone,
        zone_id: key,
        map_row: Math.floor(index / GRID_COLUMNS),
        map_col: index % GRID_COLUMNS,
      });
    });

    zone.map_rows = Math.max(1, Math.ceil(ordered.length / GRID_COLUMNS));
    zones.push(zone);
  });

  return { zones, slots: laidOut };
};

/* ==========================================================================
   MAIN PARKING SLOTS DASHBOARD COMPONENT
   ========================================================================== */
const ParkingSlots = ({
  scope = "manager",
  hotels: controlledHotels,
  selectedHotel: controlledHotel,
  onHotelChange: controlledOnHotelChange,
  initialStatusFilter = "all",
}) => {
  const isValetScope = scope === "valet";
  const isAdminScope = scope === "admin";
  const [slots, setSlots] = useState([]);
  const [internalHotels, setInternalHotels] = useState([]);
  const [internalSelectedHotel, setInternalSelectedHotel] = useState("all");
  const isControlledBranch =
    !isValetScope &&
    controlledHotel !== undefined &&
    typeof controlledOnHotelChange === "function";
  const selectedHotel = isControlledBranch ? controlledHotel : internalSelectedHotel;
  const setSelectedHotel = isControlledBranch ? controlledOnHotelChange : setInternalSelectedHotel;
  const hotels = !isValetScope && Array.isArray(controlledHotels) && controlledHotels.length > 0
    ? controlledHotels
    : internalHotels;
  const [areaMap, setAreaMap] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [zoneFilter, setZoneFilter] = useState("all");
  const [activeZone, setActiveZone] = useState("all");

  const [selectedSlot, setSelectedSlot] = useState(null);
  const [slotViewMode, setSlotViewMode] = useState("cinema"); // "map" or "cinema"
  const [selectedStatus, setSelectedStatus] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusUpdateError, setStatusUpdateError] = useState("");
  const [maintenanceDialogSlotId, setMaintenanceDialogSlotId] = useState(null);
  const [maintenanceDialogMode, setMaintenanceDialogMode] = useState("view");
  const [maintenanceReason, setMaintenanceReason] = useState("");
  const [maintenanceNotes, setMaintenanceNotes] = useState("");
  const [maintenanceSaving, setMaintenanceSaving] = useState(false);
  const [maintenanceError, setMaintenanceError] = useState("");
  const slotsRequestVersion = React.useRef(0);
  const slotsAbortRef = React.useRef(null);
  const shouldAutoSelectFirstBlock = React.useRef(true);

  useEffect(() => {
    setStatusFilter(["all", "available", "occupied", "maintenance", "retrieval"].includes(initialStatusFilter)
      ? initialStatusFilter
      : "all");
    setSearch("");
  }, [initialStatusFilter]);

  useEffect(() => {
    if (isValetScope) return undefined;
    if (Array.isArray(controlledHotels) && controlledHotels.length > 0) {
      setInternalHotels(controlledHotels);
      return undefined;
    }
    let active = true;
    getBuildings()
      .then((res) => {
        if (active && res?.buildings) setInternalHotels(res.buildings);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Error loading buildings for slots:", err);
        }
      });
    return () => {
      active = false;
    };
  }, [isValetScope, controlledHotels]);

  // Fetch slots data
  const fetchSlots = useCallback(async (silent = false) => {
    slotsAbortRef.current?.abort();
    const controller = new AbortController();
    slotsAbortRef.current = controller;
    const requestVersion = ++slotsRequestVersion.current;
    const selectingNewBranch = shouldAutoSelectFirstBlock.current;
    try {
      if (!silent) setLoading(true);
      setError("");

      const hotelQuery = !isValetScope && selectedHotel && selectedHotel !== "all"
        ? `?hotelId=${encodeURIComponent(selectedHotel)}`
        : "";

      const response = isValetScope
        ? await getValetParkingSlots()
        : await apiClient(`/api/parking-slots${hotelQuery}`, { signal: controller.signal });

      if (controller.signal.aborted || requestVersion !== slotsRequestVersion.current) return;

      if (!response || response.success !== true) {
        throw new Error(response?.message || "Failed to fetch parking slots.");
      }

      const layout = createBlockLayout(
        Array.isArray(response.slots) ? response.slots : []
      );
      setAssignment(isValetScope ? response.assignment || null : null);
      setAreaMap({ ...layout, gates: response.gates || [] });

      const fetchedSlots = layout.slots;
      setSlots(fetchedSlots);

      // Reset block selection to "All Spaces" whenever a branch is fetched/selected
      setActiveZone("all");
      setZoneFilter("all");
      shouldAutoSelectFirstBlock.current = false;

      // Select the first ordered slot on page entry/branch change regardless
      // of availability. Ordinary refreshes preserve a manual selection.
      setSelectedSlot((prev) => {
        if (selectingNewBranch) return fetchedSlots[0] || null;

        // If prev slot is still in fetchedSlots, keep it updated with fresh backend data
        const stillPresent = prev ? fetchedSlots.find((slot) => slot.id === prev.id) : null;
        if (stillPresent) return stillPresent;

        // If the selected bay disappeared, fall back to the first ordered bay.
        return fetchedSlots[0] || null;
      });
    } catch (err) {
      if (err?.name === "AbortError" || requestVersion !== slotsRequestVersion.current) return;
      console.error("Fetch parking slots error:", err);
      if (!silent) setError(err?.message || "Failed to fetch parking slots.");
      setSlots([]);
      setAreaMap(null);
      setAssignment(null);
      setActiveZone("all");
      setZoneFilter("all");
      shouldAutoSelectFirstBlock.current = false;
      if (isValetScope) setSelectedSlot(null);
    } finally {
      if (!controller.signal.aborted && requestVersion === slotsRequestVersion.current && !silent) setLoading(false);
    }
  }, [isValetScope, selectedHotel]);

  const handleHotelChange = useCallback((hotelId) => {
    slotsAbortRef.current?.abort();
    slotsRequestVersion.current += 1;
    shouldAutoSelectFirstBlock.current = true;
    setSelectedHotel(hotelId);
    setLoading(true);
    setSlots([]);
    setAreaMap(null);
    setAssignment(null);
    setSelectedSlot(null);
    setSelectedStatus("");
    setStatusUpdateError("");
    setActiveZone("all");
    setZoneFilter("all");
    setStatusFilter("all");
    setSearch("");
  }, [setSelectedHotel]);

  useEffect(() => {
    shouldAutoSelectFirstBlock.current = true;
    setActiveZone("all");
    setZoneFilter("all");
    fetchSlots();
    return () => {
      slotsAbortRef.current?.abort();
    };
  }, [fetchSlots]);

  useRealtimeSync({
    tables: ["parking_slots", "parking_sessions"],
    onUpdate: () => fetchSlots(true),
    interval: 3500,
    enabled: !isAdminScope,
  });

  // Calculate distinct facility zones with live occupancy counts
  const availableZones = useMemo(() => {
    const zoneMap = new Map();

    slots.forEach((slot) => {
      const key = getZoneKey(slot);
      if (!zoneMap.has(key)) {
        zoneMap.set(key, {
          key,
          label: getZoneName(key),
          total: 0,
          occupied: 0,
        });
      }
      const data = zoneMap.get(key);
      data.total += 1;
      if (slot.status === "occupied" || slot.assigned_vehicle) {
        data.occupied += 1;
      }
    });

    const preferredOrder = ["A", "B", "C", "D", "VIP", "EV", "Accessible"];

    return [...zoneMap.values()].sort((a, b) => {
      const indexA = preferredOrder.indexOf(a.key);
      const indexB = preferredOrder.indexOf(b.key);
      if (indexA === -1 && indexB === -1) return a.label.localeCompare(b.label);
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
  }, [slots]);

  // Handle bay selection
  const handleSlotClick = (slot) => {
    setSelectedSlot(slot);
    setSelectedStatus(slot.status || "available");
    setStatusUpdateError("");
  };

  const openMaintenanceDetails = (slot, mode = "view") => {
    setMaintenanceDialogSlotId(slot.id);
    setMaintenanceDialogMode(mode);
    setMaintenanceReason("");
    setMaintenanceNotes("");
    setMaintenanceError("");
  };

  const maintenanceDialogSlot = maintenanceDialogSlotId
    ? slots.find((slot) => slot.id === maintenanceDialogSlotId) || null
    : null;

  // Live duration timer for selected parked vehicle
  const activeDuration = useElapsedTimer(selectedSlot?.parked_at || selectedSlot?.checked_in_at);

  // Status update
  const handleStatusUpdate = async (overrideStatus) => {
    const targetStatus = overrideStatus || selectedStatus;
    if (!selectedSlot || !targetStatus) return;

    if (targetStatus === "maintenance") {
      openMaintenanceDetails(selectedSlot, "report");
      return;
    }

    try {
      setUpdatingStatus(true);
      setStatusUpdateError("");

      const resolvingMaintenance = targetStatus === "available" && selectedSlot.status === "maintenance";
      const response = await apiClient(resolvingMaintenance
        ? `/api/parking-slots/${selectedSlot.id}/maintenance`
        : `/api/parking-slots/${selectedSlot.id}/status`, {
        method: "PATCH",
        body: JSON.stringify(resolvingMaintenance ? { action: "resolve" } : { status: targetStatus }),
      });

      if (!response || response.success !== true) {
        throw new Error(response?.message || "Failed to update parking slot status.");
      }

      setSlots((currentSlots) =>
        currentSlots.map((slot) =>
          slot.id === selectedSlot.id
            ? { ...slot, status: targetStatus, ...(resolvingMaintenance ? { maintenance_details: null } : {}) }
            : slot
        )
      );

      setSelectedSlot((prev) => (prev ? {
        ...prev,
        status: targetStatus,
        ...(resolvingMaintenance ? { maintenance_details: null } : {}),
      } : prev));
      setSelectedStatus(targetStatus);
    } catch (err) {
      console.error("Update slot status error:", err);
      setStatusUpdateError(err?.message || "Failed to update parking slot status.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleStartMaintenance = async (event) => {
    event.preventDefault();
    if (!maintenanceDialogSlot || !maintenanceReason.trim()) return;

    try {
      setMaintenanceSaving(true);
      setMaintenanceError("");
      const response = await apiClient(`/api/parking-slots/${maintenanceDialogSlot.id}/maintenance`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "start",
          reason: maintenanceReason.trim(),
          notes: maintenanceNotes.trim() || null,
        }),
      });

      if (!response?.success) {
        throw new Error(response?.message || "Failed to mark bay for maintenance.");
      }

      await fetchSlots(true);
      setSelectedStatus("maintenance");
      setMaintenanceDialogSlotId(null);
    } catch (err) {
      setMaintenanceError(err?.message || "Failed to mark bay for maintenance.");
    } finally {
      setMaintenanceSaving(false);
    }
  };

  const handleResolveMaintenance = async () => {
    if (!maintenanceDialogSlot) return;

    try {
      setMaintenanceSaving(true);
      setMaintenanceError("");
      const response = await apiClient(`/api/parking-slots/${maintenanceDialogSlot.id}/maintenance`, {
        method: "PATCH",
        body: JSON.stringify({ action: "resolve" }),
      });

      if (!response?.success) {
        throw new Error(response?.message || "Failed to update bay availability.");
      }

      await fetchSlots(true);
      setMaintenanceDialogSlotId(null);
      if (selectedSlot?.id === maintenanceDialogSlot.id) setSelectedStatus("available");
    } catch (err) {
      setMaintenanceError(err?.message || "Failed to update bay availability.");
    } finally {
      setMaintenanceSaving(false);
    }
  };

  // Filtering
  const filteredSlots = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();

    return slots.filter((slot) => {
      const slotNumber = String(slot.slot_number || "").toLowerCase();
      const vehicle = String(slot.assigned_vehicle || "").toLowerCase();
      const customer = String(slot.customer_name || "").toLowerCase();
      const valet = String(slot.incharge_valet_name || "").toLowerCase();
      const carModel = `${slot.vehicle_make || ""} ${slot.vehicle_model || ""}`.toLowerCase();
      const zone = getZoneKey(slot);

      const matchesSearch =
        !searchTerm ||
        slotNumber.includes(searchTerm) ||
        vehicle.includes(searchTerm) ||
        customer.includes(searchTerm) ||
        valet.includes(searchTerm) ||
        carModel.includes(searchTerm);

      const normalizedStatus = String(slot.status || "").toLowerCase();
      const matchesStatus = statusFilter === "all" || (
        statusFilter === "available"
          ? normalizedStatus === "available" && !slot.assigned_vehicle
          : normalizedStatus === statusFilter.toLowerCase()
      );

      const matchesActiveZone =
        activeZone === "all" || zone.toLowerCase() === activeZone.toLowerCase();

      return matchesSearch && matchesStatus && matchesActiveZone;
    });
  }, [slots, search, statusFilter, activeZone]);

  // Overall metric counts
  const slotCounts = useMemo(() => {
    const total = slots.length;
    const occupied = slots.filter((slot) => slot.status === "occupied" || slot.assigned_vehicle).length;
    const available = slots.filter((slot) => slot.status === "available" && !slot.assigned_vehicle).length;
    const maintenance = slots.filter((slot) => slot.status === "maintenance").length;
    const occupancyRate = total > 0 ? Math.round((occupied / total) * 100) : 0;

    return { total, occupied, available, maintenance, occupancyRate };
  }, [slots]);

  // Filtered slots according to search, status, and active block
  const mapFilteredSlots = filteredSlots;
  const showAllBranchesEmptyState =
    !isValetScope && hotels.length > 0 && selectedHotel === "all" && activeZone === "all";

  // Active zone object if a specific block is selected
  const activeMapZone = useMemo(() => {
    if (activeZone === "all") return null;
    const zones = areaMap?.zones || [];
    return zones.find((zone) => getZoneKey({ zone }) === activeZone) || null;
  }, [areaMap, activeZone]);

  const parkingRows = useMemo(() => {
    return Array.from(
      { length: Math.ceil(mapFilteredSlots.length / GRID_COLUMNS) },
      (_, rowIndex) =>
        Array.from({ length: GRID_COLUMNS }, (_, columnIndex) =>
          mapFilteredSlots[rowIndex * GRID_COLUMNS + columnIndex] || null
        )
    );
  }, [mapFilteredSlots]);

  const gatesForSide = (side) =>
    (areaMap?.gates || [])
      .filter((gate) => gate.side === side && (!activeMapZone || !gate.zone_id || gate.zone_id === activeMapZone.id))
      .map((gate) => `${gate.gate_name} (${gate.gate_type.replace("_", " / ")})`)
      .join(" • ");

  const formatStatus = (status) => {
    if (!status) return "Available";
    return String(status)
      .replace(/_/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  };

  return (
    <div className="professional-parking-overview">
      {/* ===================================================================
          1. DASHBOARD HEADER
          =================================================================== */}
      <header className="facility-dashboard-header">
        <span className="facility-heading-accent" aria-hidden="true" />
        <div className="facility-header-brand">
          <h1 className="admin-page-title">Parking Slots</h1>
        </div>

        <div className="facility-header-actions" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button
            type="button"
            className="action-btn-secondary"
            onClick={() => fetchSlots()}
            disabled={loading}
            title="Refresh Live Data"
          >
            <RefreshCw size={15} className={loading ? "spin-animation" : ""} />
            <span>Sync</span>
          </button>
        </div>
      </header>

      {/* DEDICATED HOTEL BRANCH FILTER ROW */}
      {!isValetScope && hotels.length > 0 && (
        <div className="facility-branch-filter">
          <BranchSelector
            hotels={hotels}
            selectedHotel={selectedHotel}
            onSelectHotel={handleHotelChange}
            label="Hotel Branch:"
            allLabel="All Branches"
            size="sm"
          />
        </div>
      )}

      {/* ===================================================================
          2. TOP KPI SUMMARY STATS CARDS
          =================================================================== */}
      <div className="facility-kpi-grid">
        <div className="facility-kpi-card">
          <div className="infra-summary-icon">
            <CircleParking size={26} strokeWidth={2} />
          </div>
          <div className="kpi-details">
            <span className="kpi-label">Total Spaces</span>
            <div className="kpi-number-row">
              <h3>{slotCounts.total}</h3>
              <span className="kpi-tag">100% Capacity</span>
            </div>
          </div>
        </div>

        <div className="facility-kpi-card highlight-occupied">
          <div className="infra-summary-icon">
            <CarIcon size={26} strokeWidth={2} />
          </div>
          <div className="kpi-details">
            <span className="kpi-label">Occupied Slots</span>
            <div className="kpi-number-row">
              <h3>{slotCounts.occupied}</h3>
              <span className="kpi-badge occupied">{slotCounts.occupancyRate}% Rate</span>
            </div>
          </div>
        </div>

        <div className="facility-kpi-card highlight-available">
          <div className="infra-summary-icon">
            <CheckCircle2 size={26} strokeWidth={2} />
          </div>
          <div className="kpi-details">
            <span className="kpi-label">Available Now</span>
            <div className="kpi-number-row">
              <h3>{slotCounts.available}</h3>
              <span className="kpi-badge available">Ready</span>
            </div>
          </div>
        </div>

        <div className="facility-kpi-card">
          <div className="infra-summary-icon">
            <Settings2 size={26} strokeWidth={2} />
          </div>
          <div className="kpi-details">
            <span className="kpi-label">Maintenance / EV</span>
            <div className="kpi-number-row">
              <h3>{slotCounts.maintenance}</h3>
              <span className="kpi-tag neutral">Operational</span>
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================
          3. CONTROLS, ZONE SWITCHER & SEARCH BAR
          =================================================================== */}
      <div className="facility-controls-container">
        {/* Zone switcher tabs with live occupancy counts */}
        <div className="facility-zone-pills-bar">
          <button
            type="button"
            className={`zone-pill-btn ${activeZone === "all" ? "active" : ""}`}
            onClick={() => {
              setActiveZone("all");
              setZoneFilter("all");
            }}
          >
            <span>All Spaces</span>
            <span className="pill-count-bubble">{slots.length}</span>
          </button>

          {availableZones.map((zone) => (
            <button
              key={zone.key}
              type="button"
              className={`zone-pill-btn ${activeZone === zone.key ? "active" : ""}`}
              onClick={() => {
                setActiveZone(zone.key);
                setZoneFilter(zone.key);
              }}
            >
              <span>{zone.label}</span>
              <span className="pill-count-bubble">
                {zone.occupied}/{zone.total}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Search & Filter Inputs stay in their own row below the spaces container. */}
      <div className="facility-filter-toolbar">
          <div className="facility-search-field">
            <Search size={15} />
            <input
              type="text"
              placeholder="Search bay, plate, model, valet, customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <ParkingFilterDropdown
            label="Filter by status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all", label: "All Statuses" },
              { value: "available", label: "Available" },
              { value: "occupied", label: "Occupied" },
              { value: "maintenance", label: "Maintenance" },
              { value: "retrieval", label: "Retrieval" },
            ]}
          />

          <ParkingFilterDropdown
            label="Filter by zone"
            value={activeZone}
            onChange={(value) => {
              setZoneFilter(value);
              setActiveZone(value);
            }}
            options={[
              { value: "all", label: "All Zones" },
              ...availableZones.map((zone) => ({ value: zone.key, label: zone.label })),
            ]}
          />
      </div>

      {/* ===================================================================
          4. MAIN TWO-COLUMN WORKSPACE: FACILITY MAP + DEDICATED INSPECTOR
          =================================================================== */}
      <div className="facility-split-workspace">
        {/* LEFT COLUMN: INTERACTIVE PARKING BAY MAP */}
        <section className="facility-map-column">
          <div className="map-view-card">
            {/* Map Header with legend */}
            <div className="map-card-header">
              <div className="map-title-wrap">
                <h2>
                  {activeZone === "all" ? "All Spaces" : getZoneName(activeZone)}
                </h2>
                {!showAllBranchesEmptyState && (
                  <span className="bays-counter-pill">
                    {mapFilteredSlots.length} Bays Active
                  </span>
                )}
                
                {/* View Mode Switcher */}
                <div className="facility-view-toggle">
                  <button
                    type="button"
                    onClick={() => setSlotViewMode("cinema")}
                    className={`facility-view-toggle-btn ${slotViewMode === "cinema" ? "active" : ""}`}
                  >
                    <Grid3X3 size={13} />
                    <span>Seat Matrix</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotViewMode("map")}
                    className={`facility-view-toggle-btn ${slotViewMode === "map" ? "active" : ""}`}
                  >
                    <LayoutGrid size={13} />
                    <span>Bay View</span>
                  </button>
                </div>
              </div>

              {!showAllBranchesEmptyState && <div className="map-status-legend">
                {slotViewMode === "cinema" ? (
                  <>
                    <span className="legend-chip">
                      <span style={{ display: "inline-block", width: "14px", height: "14px", borderRadius: "3px", background: "#16a34a", marginRight: "5px" }} />
                      Free
                    </span>
                    <span className="legend-chip">
                      <span style={{ display: "inline-block", width: "14px", height: "14px", borderRadius: "3px", background: "#dc2626", marginRight: "5px" }} />
                      Occupied
                    </span>
                    <span className="legend-chip">
                      <span style={{ display: "inline-block", width: "14px", height: "14px", borderRadius: "3px", background: "#eab308", marginRight: "5px" }} />
                      Selected
                    </span>
                  </>
                ) : (
                  <>
                    <span className="legend-chip">
                      <span className="status-dot green" /> Available
                    </span>
                    <span className="legend-chip">
                      <span className="status-dot purple" /> Occupied
                    </span>
                    <span className="legend-chip">
                      <span className="status-dot yellow" /> Selected
                    </span>
                    <span className="legend-chip">
                      <span className="status-dot grey" /> Maintenance
                    </span>
                  </>
                )}
              </div>}
            </div>

            {/* Asphault Road & Parking Floor */}
            <div className="parking-asphalt-floor">
              {showAllBranchesEmptyState ? (
                <div className="map-no-results parking-all-branches-empty-state">
                  <p>Select a Branch and Space to view parking slots.</p>
                </div>
              ) : slotViewMode === "cinema" ? (
                /* CINEMA SEAT STYLE SMALL ICON MATRIX — 20 per row */
                <div className="cinema-seat-matrix">
                  <div className="cinema-matrix-heading">
                    <div className="cinema-matrix-heading-rule" />
                    <span className="cinema-matrix-heading-label">
                      PARKING BAY FRONT / ENTRY SCREEN
                    </span>
                  </div>

                  <div className="cinema-matrix-rows">
                    {mapFilteredSlots.length === 0 && !loading ? (
                      <div className="map-no-results">
                        <CircleParking size={36} />
                        <p>{slots.length === 0 ? "No parking spaces are configured for this branch." : "No parking bays match your current search or filters."}</p>
                      </div>
                    ) : Array.from(
                      { length: Math.ceil(mapFilteredSlots.length / 20) },
                      (_, rowIndex) => mapFilteredSlots.slice(rowIndex * 20, rowIndex * 20 + 20)
                    ).map((rowBays, rowIndex) => {
                      const rowLetter = String.fromCharCode(65 + (rowIndex % 26));
                      return (
                        <div key={`cinema-row-${rowIndex}`} className="cinema-matrix-row">
                          <span className="cinema-row-label cinema-row-label-left">
                            {rowLetter}
                          </span>

                          <div className="cinema-row-bays">
                            {rowBays.map((slot, sIdx) => {
                              const isOccupied = slot.status === "occupied" || !!slot.assigned_vehicle;
                              const isSelected = selectedSlot?.id === slot.id;
                              const isMaintenance = String(slot.status || "").toLowerCase() === "maintenance";
                              const seatBg = isSelected ? "#eab308" : isMaintenance ? "#a78bfa" : isOccupied ? "#dc2626" : "#16a34a";

                              return (
                                <button
                                  key={slot.id}
                                  type="button"
                                  onClick={() => handleSlotClick(slot)}
                                  title={`${slot.slot_number} - ${isMaintenance ? "Maintenance" : isOccupied ? "Occupied" : "Free"}${slot.assigned_vehicle ? ` (${slot.assigned_vehicle})` : ""}`}
                                  className={`cinema-seat-bay ${isSelected ? "is-selected" : ""}`}
                                  style={{ backgroundColor: seatBg }}
                                >
                                  {sIdx + 1}
                                </button>
                              );
                            })}
                          </div>

                          <span className="cinema-row-label cinema-row-label-right">
                            {rowLetter}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="cinema-matrix-legend">
                    <div className="cinema-matrix-legend-item">
                      <div className="cinema-matrix-legend-swatch available" />
                      <span>Free ({slotCounts.available})</span>
                    </div>
                    <div className="cinema-matrix-legend-item">
                      <div className="cinema-matrix-legend-swatch occupied" />
                      <span>Occupied ({slotCounts.occupied})</span>
                    </div>
                    <div className="cinema-matrix-legend-item">
                      <div className="cinema-matrix-legend-swatch selected" />
                      <span>Selected</span>
                    </div>
                  </div>
                </div>
              ) : (
                /* REGULAR BAY VIEW */
                <>
                  {/* Entrance Lane Road Marker */}
                  <div className="facility-road-lane entry">
                    <div className="lane-arrow-box">
                      <ArrowDown size={15} />
                      <span>{gatesForSide("front") || "No entry gate mapped"}</span>
                    </div>
                    <div className="lane-stripe-dashed" />
                  </div>

                  {/* Rows of Bays */}
                  <div className="parking-bays-wrapper">
                    {parkingRows.map((rowBays, rowIndex) => (
                      <React.Fragment key={`row-${rowIndex}`}>
                        <div className="parking-bays-row">
                          <div className="row-tag-badge">
                            <span>R{rowIndex + 1}</span>
                          </div>

                          <div
                            className="row-bays-grid"
                            style={{ gridTemplateColumns: `repeat(${activeMapZone?.map_cols || 6}, minmax(0, 1fr))` }}
                          >
                            {rowBays.map((slot, columnIndex) =>
                              slot ? (
                                <ParkingBayItem
                                  key={slot.id}
                                  slot={slot}
                                  selected={selectedSlot?.id === slot.id}
                                  onClick={handleSlotClick}
                                />
                              ) : (
                                <div key={`filler-${rowIndex}-${columnIndex}`} className="bay-empty-filler" />
                              )
                            )}
                          </div>
                        </div>

                        {/* Central Driveway divider between rows */}
                        {rowIndex < parkingRows.length - 1 && (
                          <div className="internal-driveway-separator">
                            <div className="driveway-dash-line" />
                            <span className="driveway-text">INTERNAL PASSING LANE</span>
                            <div className="driveway-dash-line" />
                          </div>
                        )}
                      </React.Fragment>
                    ))}

                    {mapFilteredSlots.length === 0 && !loading && (
                      <div className="map-no-results">
                        <CircleParking size={36} />
                        <p>{slots.length === 0 ? "No parking spaces are configured for this branch." : "No parking bays match your current search or filters."}</p>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Exit Lane Road Marker */}
            {!showAllBranchesEmptyState && (
              <div className="facility-road-lane exit">
                <div className="lane-stripe-dashed" />
                <div className="lane-arrow-box exit">
                  <span>{gatesForSide("back") || "No exit gate mapped"}</span>
                  <ArrowUp size={15} />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: DEDICATED SPACE DETAIL INSPECTOR PANEL (MATCHES IMAGES 1 & 2) */}
        <aside className="facility-inspector-column">
          {!showAllBranchesEmptyState && selectedSlot ? (
            <div className="space-inspector-card">
              {/* Inspector Header */}
              <div className="inspector-card-header">
                <div className="inspector-title-area">
                  <span className="inspector-eyebrow">SPACE TELEMETRY</span>
                  <h2>Bay {selectedSlot.slot_number}</h2>
                </div>

                <div className="inspector-header-status-badge">
                  <span
                    className={`status-chip ${String(selectedSlot.status || "available").toLowerCase()}`}
                  >
                    <span className="pulse-dot" />
                    {formatStatus(selectedSlot.status)}
                  </span>
                </div>
              </div>

              <div className="inspector-scrollable-body">
                {String(selectedSlot.status || "").toLowerCase() === "maintenance" && (
                  <div className="inspector-section maintenance-telemetry-details">
                    <div className="section-mini-heading">MAINTENANCE DETAILS</div>
                    <div className="maintenance-telemetry-row">
                      <span>Reason</span>
                      <strong>{selectedSlot.maintenance_details?.reason || "Details not recorded"}</strong>
                    </div>
                    <div className="maintenance-telemetry-row">
                      <span>Reported By</span>
                      <strong>{selectedSlot.maintenance_details?.reported_by || "Not available"}</strong>
                    </div>
                    <div className="maintenance-telemetry-row">
                      <span>Date &amp; Time</span>
                      <strong>
                        {selectedSlot.maintenance_details?.reported_at
                          ? new Date(selectedSlot.maintenance_details.reported_at).toLocaleString("en-IN", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })
                          : "Not available"}
                      </strong>
                    </div>
                    <div className="maintenance-telemetry-notes">
                      <span>Notes</span>
                      <p>{selectedSlot.maintenance_details?.notes || "No additional notes."}</p>
                    </div>
                  </div>
                )}

                {/* 3D / Perspective Luxury Car Visual Render (matching Image 1) */}
                {selectedSlot.assigned_vehicle || selectedSlot.status === "occupied" ? (
                  <div className="inspector-section vehicle-showcase">
                    <InspectorCarIllustration
                      color={selectedSlot.vehicle_color || "white"}
                    />

                    <div className="vehicle-primary-details">
                      <div className="vehicle-make-row">
                        <h3>
                          {[selectedSlot.vehicle_make, selectedSlot.vehicle_model].filter(Boolean).join(" ") || "Vehicle details unavailable"}
                        </h3>
                        <span className="vehicle-year-pill">
                          {selectedSlot.parking_type?.toUpperCase() || "Parking space"}
                        </span>
                      </div>

                      {/* European / Indian License Plate Box */}
                      <div className="inspector-license-plate-wrap">
                        <div className="official-plate-box">
                          <div className="plate-alphanumeric">
                            {selectedSlot.assigned_vehicle || "No plate linked"}
                          </div>
                        </div>

                        {/* Live Duration Timer Badge (Matching Image 2: "03:02:39") */}
                        <div className="live-parked-timer-badge" title="Live Elapsed Duration">
                          <Clock size={14} className="timer-icon" />
                          <span className="timer-text">{activeDuration}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="inspector-empty-bay-banner">
                    {String(selectedSlot.status || "").toLowerCase() === "maintenance"
                      ? <Settings2 size={38} />
                      : <CircleParking size={38} />}
                    <h4>{String(selectedSlot.status || "").toLowerCase() === "maintenance" ? "Bay Under Maintenance" : "Bay is Open & Ready"}</h4>
                    <p>{String(selectedSlot.status || "").toLowerCase() === "maintenance"
                      ? (selectedSlot.maintenance_details?.reason || "This bay is unavailable while maintenance is in progress.")
                      : "Automated bay sensors report clean clearance for arrival."}</p>
                  </div>
                )}

                {/* VALET ATTENDANT IN-CHARGE CARD */}
                {selectedSlot.incharge_valet_name &&
                  selectedSlot.incharge_valet_name !== "Unassigned" && (
                <div className="inspector-section incharge-valet-showcase">
                  <div className="incharge-card-header">
                    <div className="incharge-avatar-box">
                      <UserCheck size={20} />
                      <div className="avatar-verified-tick">
                        <Check size={10} />
                      </div>
                    </div>

                    <div className="incharge-meta">
                      <span className="incharge-kicker">VALET IN CHARGE</span>
                      <h4>
                        {selectedSlot.incharge_valet_name}
                      </h4>
                      <span className="incharge-subrole">
                        {selectedSlot.incharge_valet_role || "Valet"}
                      </span>
                    </div>

                    {selectedSlot.incharge_valet_phone && (
                      <a
                        href={`tel:${selectedSlot.incharge_valet_phone}`}
                        className="incharge-direct-call-pill"
                        title="Call In-Charge Valet"
                      >
                        <Phone size={13} />
                        <span>Call</span>
                      </a>
                    )}
                  </div>

                  <div className="incharge-contact-row">
                    {selectedSlot.incharge_valet_phone && (
                      <div className="incharge-phone-box">
                        <Phone size={12} />
                        <span>{selectedSlot.incharge_valet_phone}</span>
                      </div>
                    )}
                    <span className="incharge-duty-status">• On Active Duty</span>
                  </div>
                </div>
                )}

                {/* CUSTOMER & BOOKING TELEMETRY */}
                {(selectedSlot.customer_name || selectedSlot.session_ticket) && (
                  <div className="inspector-section customer-details-box">
                    <div className="section-mini-heading">CUSTOMER & TICKET PROFILE</div>
                    <div className="detail-key-value-grid">
                      <div className="key-value-card">
                        <span className="card-key">CUSTOMER NAME</span>
                        <strong className="card-value">
                          {selectedSlot.customer_name || "Guest Patron"}
                        </strong>
                      </div>

                      <div className="key-value-card">
                        <span className="card-key">CONTACT NUMBER</span>
                        <strong className="card-value contact-number-value">
                          {selectedSlot.customer_phone || "Not available"}
                        </strong>
                      </div>

                      <div className="key-value-card">
                        <span className="card-key">TICKET CODE</span>
                        <strong className="card-value highlight-ticket">
                          <Ticket size={13} />
                          <span>{selectedSlot.session_ticket || "Not available"}</span>
                        </strong>
                      </div>

                      <div className="key-value-card">
                        <span className="card-key">PARKED AT</span>
                        <strong className="card-value">
                          {selectedSlot.parked_at
                            ? new Date(selectedSlot.parked_at).toLocaleTimeString("en-IN", {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: true,
                              })
                            : "Not available"}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* OPERATIONAL STATUS CONTROLS */}
                {!isValetScope && (
                  <div className="inspector-section status-controls-section">
                    <div className="section-mini-heading">UPDATE BAY OPERATIONAL STATE</div>

                    <div className="status-selector-row">
                      {String(selectedSlot.status || "").toLowerCase() === "maintenance" && (
                        <button
                          type="button"
                          className={`status-btn available ${selectedStatus === "available" ? "active" : ""}`}
                          onClick={() => setSelectedStatus("available")}
                          disabled={updatingStatus}
                        >
                          <span className="btn-dot green" />
                          <span>Mark as Available</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className={`status-btn maintenance ${selectedStatus === "maintenance" ? "active" : ""}`}
                        onClick={() => setSelectedStatus("maintenance")}
                        disabled={updatingStatus}
                      >
                        <span className="btn-dot grey" />
                        <span>Maintenance</span>
                      </button>
                    </div>

                    {statusUpdateError && (
                      <div className="status-error-callout">{statusUpdateError}</div>
                    )}

                    <button
                      type="button"
                      className="save-status-action-btn"
                      onClick={() => handleStatusUpdate()}
                      disabled={updatingStatus || selectedStatus === selectedSlot.status}
                    >
                      {updatingStatus ? (
                        <>
                          <Loader2 size={15} className="spin-animation" />
                          <span>Updating Bay...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck size={15} />
                          <span>Apply Status Changes</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-inspector-placeholder">
              <CircleParking size={42} />
              <h3>{showAllBranchesEmptyState ? "Select a Branch and Space" : "Select a Parking Bay"}</h3>
              <p>{showAllBranchesEmptyState
                ? "Select a branch and space to view parking slots."
                : "Click any bay on the facility map to view real-time vehicle render, valet in charge, and sensor feed."}</p>
            </div>
          )}
        </aside>
      </div>

      {maintenanceDialogSlot && (
        <div
          className="maintenance-dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !maintenanceSaving) setMaintenanceDialogSlotId(null);
          }}
        >
          <section
            className="maintenance-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="maintenance-dialog-title"
          >
            <header className="maintenance-dialog-header">
              <div>
                <span className="maintenance-dialog-eyebrow">PARKING BAY</span>
                <h2 id="maintenance-dialog-title">
                  {maintenanceDialogMode === "report" ? "Report Bay Maintenance" : "Maintenance Details"}
                </h2>
                <p>Bay {maintenanceDialogSlot.slot_number}</p>
              </div>
              <button
                type="button"
                className="maintenance-dialog-close"
                aria-label="Close maintenance details"
                disabled={maintenanceSaving}
                onClick={() => setMaintenanceDialogSlotId(null)}
              >
                <X size={18} />
              </button>
            </header>

            {maintenanceDialogSlot.maintenance_details ? (
              <div className="maintenance-dialog-details">
                <div className="maintenance-detail-row">
                  <span>Maintenance Reason</span>
                  <strong>{maintenanceDialogSlot.maintenance_details.reason}</strong>
                </div>
                <div className="maintenance-detail-row">
                  <span>Reported By</span>
                  <strong>
                    {maintenanceDialogSlot.maintenance_details.reported_by}
                    {maintenanceDialogSlot.maintenance_details.reported_by_role
                      ? ` (${formatStatus(maintenanceDialogSlot.maintenance_details.reported_by_role)})`
                      : ""}
                  </strong>
                </div>
                <div className="maintenance-detail-row">
                  <span>Date &amp; Time</span>
                  <strong>
                    {maintenanceDialogSlot.maintenance_details.reported_at
                      ? new Date(maintenanceDialogSlot.maintenance_details.reported_at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Unavailable"}
                  </strong>
                </div>
                <div className="maintenance-detail-row maintenance-detail-notes">
                  <span>Notes</span>
                  <p>{maintenanceDialogSlot.maintenance_details.notes || "No additional notes."}</p>
                </div>
              </div>
            ) : !isValetScope && (maintenanceDialogMode === "report" || maintenanceDialogSlot.status === "maintenance") ? (
              <form className="maintenance-dialog-form" onSubmit={handleStartMaintenance}>
                {maintenanceDialogSlot.status === "maintenance" && (
                  <p className="maintenance-legacy-note">
                    This bay is already marked for maintenance. Add the missing details below.
                  </p>
                )}
                <label>
                  Maintenance Reason
                  <input
                    type="text"
                    value={maintenanceReason}
                    onChange={(event) => setMaintenanceReason(event.target.value)}
                    required
                    maxLength={160}
                    placeholder="Type a maintenance reason"
                    disabled={maintenanceSaving}
                  />
                </label>
                <label>
                  <span className="maintenance-dialog-label-line">
                    Notes <span className="maintenance-dialog-optional">(Optional)</span>
                  </span>
                  <textarea
                    value={maintenanceNotes}
                    onChange={(event) => setMaintenanceNotes(event.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Add helpful details about the issue"
                    disabled={maintenanceSaving}
                  />
                </label>
                {maintenanceError && <p className="maintenance-dialog-error" role="alert">{maintenanceError}</p>}
                <footer className="maintenance-dialog-actions">
                  <button type="button" onClick={() => setMaintenanceDialogSlotId(null)} disabled={maintenanceSaving}>Cancel</button>
                  <button type="submit" className="maintenance-dialog-primary" disabled={maintenanceSaving || !maintenanceReason.trim()}>
                    {maintenanceSaving ? <><Loader2 size={15} className="spin-animation" /> Saving...</> : "Mark as Maintenance"}
                  </button>
                </footer>
              </form>
            ) : (
              <div className="maintenance-dialog-empty">
                <Settings2 size={22} />
                <p>No maintenance details have been recorded for this bay.</p>
              </div>
            )}

            {maintenanceDialogSlot.maintenance_details && !isValetScope && (
              <>
                {maintenanceError && <p className="maintenance-dialog-error" role="alert">{maintenanceError}</p>}
                <footer className="maintenance-dialog-actions">
                  <button type="button" onClick={() => setMaintenanceDialogSlotId(null)} disabled={maintenanceSaving}>Close</button>
                  <button type="button" className="maintenance-dialog-primary" onClick={handleResolveMaintenance} disabled={maintenanceSaving}>
                    {maintenanceSaving ? <><Loader2 size={15} className="spin-animation" /> Updating...</> : "Mark as Available"}
                  </button>
                </footer>
              </>
            )}

            {maintenanceDialogSlot.maintenance_details && isValetScope && (
              <footer className="maintenance-dialog-actions maintenance-dialog-actions--readonly">
                <button type="button" onClick={() => setMaintenanceDialogSlotId(null)}>Close</button>
              </footer>
            )}
          </section>
        </div>
      )}

    </div>
  );
};

export default ParkingSlots;
