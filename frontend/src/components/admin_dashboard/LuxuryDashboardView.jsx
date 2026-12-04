import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Car,
  Clock,
  LogOut,
  Star,
  TrendingUp,
  BarChart2,
  PieChart,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ArrowUpRight,
  ParkingSquare,
  KeyRound,
  Eye,
  Building2,
  Check,
  Users,
} from "lucide-react";
import { getBuildings } from "../../api/areaApi";
import { getAllStaff, getSystemReports } from "../../api/adminApi";
import DashboardHero from "../layout/DashboardHero";

function LuxuryDashboardView({
  stats = {},
  analytics: directAnalytics = null,
  incidentRecords = null,
  loading = false,
  hotels,
  selectedHotel = "all",
  onHotelChange = () => {},
  onNavigate = () => {},
}) {
  const [internalHotels, setInternalHotels] = useState(hotels || []);

  useEffect(() => {
    if (Array.isArray(hotels)) {
      setInternalHotels(hotels);
      return undefined;
    }
    let active = true;
    getBuildings()
      .then((res) => {
        if (active && res?.buildings && Array.isArray(res.buildings)) {
          setInternalHotels(res.buildings);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Error loading hotels in LuxuryDashboardView:", err);
        }
      });
    return () => {
      active = false;
    };
  }, [hotels]);

  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  }, []);

  const isManager = user?.role === "manager" || user?.role === "parking_admin";
  const showHotelComparison = !isManager && (!selectedHotel || selectedHotel === "all");
  const isSingleBranchAdminView = !isManager && !showHotelComparison;

  const [staffCounts, setStaffCounts] = useState({ manager: null, valet: null });
  const [hotelReports, setHotelReports] = useState([]);

  useEffect(() => {
    if (!showHotelComparison) {
      setHotelReports([]);
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    getSystemReports({ hotelId: "all", period: "monthly" }, { signal: controller.signal })
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.reports?.hotelReports)
          ? res.reports.hotelReports
          : Array.isArray(res?.hotelReports)
          ? res.hotelReports
          : [];
        setHotelReports(rows);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("Failed to load hotel comparison data:", err);
          if (!cancelled) setHotelReports([]);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [showHotelComparison]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    getAllStaff(
      { hotelId: selectedHotel || "all" },
      { signal: controller.signal }
    )
      .then((res) => {
        if (cancelled) return;
        const staff = Array.isArray(res?.users) ? res.users : [];
        setStaffCounts({
          manager: staff.filter((member) => member.role === "manager").length,
          valet: staff.filter((member) => member.role === "valet").length,
        });
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("Failed to load dashboard staff counts:", err);
          if (!cancelled) setStaffCounts({ manager: null, valet: null });
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedHotel]);

  const rawHotels = useMemo(
    () => (internalHotels.length > 0 ? internalHotels : (hotels || [])),
    [internalHotels, hotels]
  );

  const displayHotels = useMemo(() => {
    if (!isManager) return rawHotels;
    if (user?.assigned_hotel_id) {
      const match = rawHotels.filter((h) => h.id === user.assigned_hotel_id);
      if (match.length > 0) return match;
    }
    if (user?.assigned_hotel_name) {
      const matchName = rawHotels.filter(
        (h) => (h.building_name || h.name || "").toLowerCase() === user.assigned_hotel_name.toLowerCase()
      );
      if (matchName.length > 0) return matchName;
    }
    if (hotels && hotels.length === 1) return hotels;
    if (rawHotels.length === 1) return rawHotels;
    return rawHotels.slice(0, 1);
  }, [rawHotels, hotels, isManager, user?.assigned_hotel_id, user?.assigned_hotel_name]);

  // If user is a branch manager, auto-select their branch if 'all' is selected
  useEffect(() => {
    if (isManager && displayHotels.length > 0) {
      if (selectedHotel === "all" || !selectedHotel || selectedHotel !== displayHotels[0].id) {
        onHotelChange(displayHotels[0].id);
      }
    }
  }, [isManager, selectedHotel, displayHotels, onHotelChange]);

  const [timeFilter, setTimeFilter] = useState("Today");
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [activeSegment, setActiveSegment] = useState(null);
  const [hoveredIncidentPoint, setHoveredIncidentPoint] = useState(null);
  const branchDragRef = useRef({ active: false, moved: false, startX: 0, scrollLeft: 0 });
  const branchListRef = useRef(null);
  const [branchScrollState, setBranchScrollState] = useState({ left: false, right: false });

  useEffect(() => {
    const branchList = branchListRef.current;
    if (!branchList) return undefined;

    const updateBranchOverflow = () => {
      const maxScrollLeft = branchList.scrollWidth - branchList.clientWidth;
      setBranchScrollState({
        left: branchList.scrollLeft > 1,
        right: maxScrollLeft - branchList.scrollLeft > 1,
      });
    };

    updateBranchOverflow();
    const resizeObserver = new ResizeObserver(updateBranchOverflow);
    resizeObserver.observe(branchList);
    branchList.addEventListener("scroll", updateBranchOverflow, { passive: true });
    return () => {
      resizeObserver.disconnect();
      branchList.removeEventListener("scroll", updateBranchOverflow);
    };
  }, [displayHotels, selectedHotel]);

  const scrollBranches = (direction) => {
    const branchList = branchListRef.current;
    if (!branchList) return;
    if (isManager) {
      branchList.scrollBy({
        left: direction * Math.max(branchList.clientWidth * 0.72, 180),
        behavior: "smooth",
      });
      return;
    }

    const viewport = branchList.getBoundingClientRect();
    const branchButtons = [...branchList.querySelectorAll(":scope > button")];
    const targetBranch = direction > 0
      ? branchButtons.find((button) => button.getBoundingClientRect().right > viewport.right - 1)
      : [...branchButtons].reverse().find((button) => button.getBoundingClientRect().left < viewport.left + 1);
    let left = branchList.scrollLeft + direction * Math.max(branchList.clientWidth * 0.72, 180);

    if (targetBranch) {
      const targetBounds = targetBranch.getBoundingClientRect();
      left = direction > 0
        ? branchList.scrollLeft + targetBounds.right - viewport.right + 10
        : branchList.scrollLeft + targetBounds.left - viewport.left - 10;
    }

    const maxScrollLeft = branchList.scrollWidth - branchList.clientWidth;
    branchList.scrollBy({
      left: Math.max(0, Math.min(maxScrollLeft, left)) - branchList.scrollLeft,
      behavior: "smooth",
    });
  };

  const handleBranchDragStart = (event) => {
    if (event.button !== 0) return;
    const branchList = event.currentTarget;
    branchDragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      scrollLeft: branchList.scrollLeft,
    };
    branchList.style.scrollBehavior = "auto";
    branchList.classList.add("is-dragging");
  };

  const handleBranchDragMove = (event) => {
    const drag = branchDragRef.current;
    if (!drag.active) return;
    const distance = event.clientX - drag.startX;
    if (Math.abs(distance) > 4) {
      drag.moved = true;
      event.preventDefault();
      event.currentTarget.scrollLeft = drag.scrollLeft - distance;
    }
  };

  const handleBranchDragEnd = (event) => {
    const branchList = event.currentTarget;
    branchDragRef.current.active = false;
    branchList.style.scrollBehavior = "";
    branchList.classList.remove("is-dragging");
  };

  const suppressBranchClickAfterDrag = (event) => {
    if (!branchDragRef.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    branchDragRef.current.moved = false;
  };

  const activeHotelLabel = useMemo(() => {
    if (!selectedHotel || selectedHotel === "all") {
      if (isManager && displayHotels.length > 0) {
        return displayHotels[0].building_name || displayHotels[0].name || user?.assigned_hotel_name || "Hotel Branch";
      }
      return "All Hotels";
    }
    const found = displayHotels.find((h) => h.id === selectedHotel) || rawHotels.find((h) => h.id === selectedHotel);
    return found?.building_name || found?.name || user?.assigned_hotel_name || "Hotel Branch";
  }, [selectedHotel, displayHotels, rawHotels, isManager, user?.assigned_hotel_name]);

  // Extract analytics from either direct prop or stats wrapper
  const analytics = directAnalytics || stats?.analytics || null;

  const incidentWeeklySeries = useMemo(() => {
    if (!Array.isArray(incidentRecords)) return null;

    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    return Array.from({ length: 4 }, (_, index) => {
      const daysBack = (3 - index) * 7;
      const weekEnd = new Date(todayEnd);
      weekEnd.setDate(todayEnd.getDate() - daysBack);
      const weekStart = new Date(weekEnd);
      weekStart.setDate(weekEnd.getDate() - 6);
      weekStart.setHours(0, 0, 0, 0);

      let openCount = 0;
      let resolvedCount = 0;
      incidentRecords.forEach((incident) => {
        const status = String(incident.status || "").toLowerCase();
        const isOpen = status === "open" || status === "in_review";
        const isResolved = status === "resolved" || status === "closed";
        const incidentDate = new Date(
          isResolved ? incident.resolved_at : incident.created_at
        );
        if (Number.isNaN(incidentDate.getTime()) || incidentDate < weekStart || incidentDate > weekEnd) {
          return;
        }
        if (isOpen) openCount += 1;
        if (isResolved) resolvedCount += 1;
      });

      return { week: `Week ${index + 1}`, openCount, resolvedCount };
    });
  }, [incidentRecords]);

  // Real-time KPI values (zeroed fallbacks; never fabricate mock counts)
  const kpiTotalVehicles = analytics?.totalVehiclesToday ?? stats?.totalVehicles ?? 0;
  const kpiActiveParked = analytics?.parkedVehicleCount ?? stats?.parkedVehicleCount ?? 0;
  const kpiEmptySlots = analytics?.availableSlots ?? stats?.availableSlots ?? 0;
  const kpiRevenueToday = analytics?.revenueToday ?? stats?.revenueToday ?? 0;
  const isSingleBranchSelected = isManager || (Boolean(selectedHotel) && selectedHotel !== "all");
  const kpiTotalHotels = isSingleBranchSelected ? 1 : displayHotels.length;
  const kpiTotalManagers = staffCounts.manager;
  const kpiTotalValets = staffCounts.valet;

  const summaryCardNavigation = (page, options = {}) => ({
    role: "button",
    tabIndex: 0,
    onClick: () => onNavigate(page, options),
    onKeyDown: (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onNavigate(page, options);
      }
    },
  });

  // Deterministic zero-filled trend fallback when analytics has not loaded yet
  const emptyHourlyTrend = useMemo(() => [
    { time: "8 AM", value: 0, label: "0 vehicles" },
    { time: "10 AM", value: 0, label: "0 vehicles" },
    { time: "12 PM", value: 0, label: "0 vehicles" },
    { time: "2 PM", value: 0, label: "0 vehicles" },
    { time: "4 PM", value: 0, label: "0 vehicles" },
    { time: "6 PM", value: 0, label: "0 vehicles" },
    { time: "8 PM", value: 0, label: "0 vehicles" },
    { time: "10 PM", value: 0, label: "0 vehicles" },
  ], []);

  const emptyWeeklyTrend = useMemo(() => (
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => ({
      time: day,
      value: 0,
      label: "0 vehicles",
    }))
  ), []);

  // Time trend data points (Hourly today or Weekly)
  const trendData = useMemo(() => {
    const rawTrend =
      timeFilter === "This Week"
        ? analytics?.weeklyTrend
        : analytics?.hourlyTrend;

    if (rawTrend && rawTrend.length > 0) {
      const peakVal = Math.max(...rawTrend.map((t) => t.value));
      return rawTrend.map((t) => ({
        ...t,
        label: `${t.value} vehicle${t.value === 1 ? "" : "s"}${
          t.value === peakVal && t.value > 0 ? " (Peak)" : ""
        }`,
      }));
    }
    return timeFilter === "This Week" ? emptyWeeklyTrend : emptyHourlyTrend;
  }, [timeFilter, analytics?.hourlyTrend, analytics?.weeklyTrend, emptyHourlyTrend, emptyWeeklyTrend]);

  const retrievalTimeTrend = useMemo(() => {
    const rawTrend = timeFilter === "This Week"
      ? analytics?.retrievalTimeWeeklyTrend
      : analytics?.retrievalTimeHourlyTrend;
    return Array.isArray(rawTrend) ? rawTrend : [];
  }, [timeFilter, analytics?.retrievalTimeHourlyTrend, analytics?.retrievalTimeWeeklyTrend]);

  const averageRetrievalMinutes = timeFilter === "This Week"
    ? analytics?.averageRetrievalMinutesWeek
    : analytics?.averageRetrievalMinutesToday;
  const maxRetrievalMinutes = Math.max(
    ...retrievalTimeTrend.map((point) => Number(point.averageMinutes) || 0),
    0
  );

  // SVG Chart dimensions & dynamic path calculation
  const chartWidth = 620;
  const chartHeight = 200;

  // Calculate dynamic maxY so chart never clips and scales smoothly
  const maxY = useMemo(() => {
    const maxVal = Math.max(...trendData.map((d) => d.value), 0);
    if (maxVal <= 2) return 4;
    if (maxVal <= 5) return 10;
    if (maxVal <= 15) return 20;
    if (maxVal <= 30) return 40;
    return Math.ceil((maxVal + 5) / 10) * 10;
  }, [trendData]);

  const gridValues = useMemo(() => {
    const step = maxY / 4;
    return [maxY, Math.round(step * 3), Math.round(step * 2), Math.round(step), 0];
  }, [maxY]);

  // Convert data points to SVG coordinates
  const points = useMemo(() => {
    return trendData.map((d, index) => {
      const x = 30 + (index / (trendData.length - 1)) * (chartWidth - 60);
      const y = chartHeight - 25 - (d.value / maxY) * (chartHeight - 45);
      return { x, y, ...d };
    });
  }, [trendData, maxY]);

  // Generate smooth cubic bezier SVG curve
  const pathD = useMemo(() => {
    if (!points.length) return "";
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [points]);

  // Area path (closed at the bottom for gradient fill)
  const areaPathD = useMemo(() => {
    if (!points.length) return "";
    const lastPoint = points[points.length - 1];
    return `${pathD} L ${lastPoint.x} ${chartHeight - 15} L ${points[0].x} ${chartHeight - 15} Z`;
  }, [pathD, points]);

  const BRAND_VEHICLE_COLORS = useMemo(() => ({
    Sedan: "#42235e",
    SUV: "#bc9b6a",
    Luxury: "#6c3a8c",
    Sports: "#d4aa70",
    Others: "#1a0a2e",
  }), []);

  // Vehicle type distribution with zeroed fallback (no fabricated counts)
  const emptyVehicleTypes = useMemo(() => [
    { label: "Sedan", percentage: 0, color: "#42235e", count: 0 },
    { label: "SUV", percentage: 0, color: "#bc9b6a", count: 0 },
    { label: "Luxury", percentage: 0, color: "#6c3a8c", count: 0 },
    { label: "Sports", percentage: 0, color: "#d4aa70", count: 0 },
    { label: "Others", percentage: 0, color: "#1a0a2e", count: 0 },
  ], []);

  const vehicleTypes = useMemo(() => {
    if (analytics?.vehicleTypes && analytics.vehicleTypes.length > 0) {
      const totalCount = analytics.vehicleTypes.reduce((a, b) => a + (b.count || 0), 0);
      return analytics.vehicleTypes.map((t) => ({
        ...t,
        color: BRAND_VEHICLE_COLORS[t.label] || t.color || "#42235e",
        percentage: totalCount > 0 ? Math.round(((t.count || 0) / totalCount) * 100) : 0,
      }));
    }
    return emptyVehicleTypes;
  }, [analytics?.vehicleTypes, emptyVehicleTypes, BRAND_VEHICLE_COLORS]);

  const totalDonutCount = useMemo(() => {
    if (analytics?.vehicleTypes && analytics.vehicleTypes.length > 0) {
      const sum = analytics.vehicleTypes.reduce((a, b) => a + (b.count || 0), 0);
      return sum;
    }
    if (analytics?.totalVehiclesAllTime !== undefined) {
      return analytics.totalVehiclesAllTime;
    }
    return stats?.totalVehicles ?? 0;
  }, [analytics?.vehicleTypes, analytics?.totalVehiclesAllTime, stats?.totalVehicles]);

  // SVG Donut calculation
  const totalPercentage = 100;
  const radius = 70;
  const strokeWidth = 28;
  const circumference = 2 * Math.PI * radius;

  const donutSegments = useMemo(() => {
    const activeTypes = vehicleTypes.filter((t) => (t.count || 0) > 0 || (t.percentage || 0) > 0);
    if (!activeTypes.length) {
      return [{
        label: "Empty",
        color: "#271239",
        strokeDasharray: `${circumference} ${circumference}`,
        strokeDashoffset: 0,
      }];
    }

    if (activeTypes.length === 1) {
      return [{
        ...activeTypes[0],
        strokeDasharray: `${circumference} ${circumference}`,
        strokeDashoffset: 0,
      }];
    }

    let cumulativePercent = 0;
    return activeTypes.map((type) => {
      const pct = Math.max(type.percentage, 1);
      const strokeDasharray = `${(pct / totalPercentage) * circumference} ${circumference}`;
      const strokeDashoffset = -((cumulativePercent / totalPercentage) * circumference);
      cumulativePercent += pct;
      return { ...type, strokeDasharray, strokeDashoffset };
    });
  }, [vehicleTypes, circumference]);

  // Real-time dynamic greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning,";
    if (hour < 17) return "Good Afternoon,";
    return "Good Evening,";
  }, []);

  const recentActivities = useMemo(() => {
    if (analytics?.recentActivity && Array.isArray(analytics.recentActivity)) {
      return analytics.recentActivity.slice(0, 10);
    }
    return [];
  }, [analytics?.recentActivity]);

  return (
    <div className={`lux-dashboard${isManager ? " lux-dashboard--manager-view" : " lux-dashboard--admin-view"}${isSingleBranchAdminView ? " lux-dashboard--single-branch" : " lux-dashboard--all-branches"}`}>
      {/* ========================================================
          1. WELCOME HERO BANNER (MATCHING IMAGE 1 & 2)
      ======================================================== */}
      <DashboardHero greeting={greeting}>
          {/* Hotel / Branch Visible Selector (Single Row spanning across banner) */}
          <div className="lux-branch-selector">
            {!isManager && (
                  <button
                    type="button"
                    className="lux-branch-all-button"
                    onClick={() => onHotelChange("all")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                      padding: "7px 15px",
                      borderRadius: "24px",
                      flexShrink: 0,
                      whiteSpace: "nowrap",
                      border: selectedHotel === "all" ? "2px solid #bc9b6a" : "1.5px solid rgba(212, 194, 230, 0.9)",
                      background: selectedHotel === "all"
                        ? "linear-gradient(135deg, #42235e 0%, #28103c 100%)"
                        : "rgba(255, 255, 255, 0.92)",
                      backdropFilter: "blur(6px)",
                      color: selectedHotel === "all" ? "#ffffff" : "#42235e",
                      fontWeight: "700",
                      fontSize: "12.5px",
                      cursor: "pointer",
                      boxShadow: selectedHotel === "all"
                        ? "0 4px 14px rgba(66, 35, 94, 0.35)"
                        : "0 2px 8px rgba(66, 35, 94, 0.08)",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <Building2 size={14} style={{ color: selectedHotel === "all" ? "#bc9b6a" : "#42235e" }} />
                    <span>All Branches</span>
                    {displayHotels.length > 0 && (
                      <span style={{
                        fontSize: "10.5px",
                        fontWeight: "800",
                        padding: "2px 6px",
                        borderRadius: "10px",
                        background: selectedHotel === "all" ? "#bc9b6a" : "#ebdcf3",
                        color: selectedHotel === "all" ? "#28103c" : "#42235e"
                      }}>
                        {displayHotels.length}
                      </span>
                    )}
                  </button>
            )}

            <div className="lux-branch-scroll-wrap">
              <div
                className="lux-branch-list"
                ref={branchListRef}
                role="region"
                aria-label="Hotel branches"
                tabIndex={0}
                onMouseDown={handleBranchDragStart}
                onMouseMove={handleBranchDragMove}
                onMouseUp={handleBranchDragEnd}
                onMouseLeave={handleBranchDragEnd}
                onScroll={() => {
                  const branchList = branchListRef.current;
                  if (!branchList) return;
                  const maxScrollLeft = branchList.scrollWidth - branchList.clientWidth;
                  setBranchScrollState({
                    left: branchList.scrollLeft > 1,
                    right: maxScrollLeft - branchList.scrollLeft > 1,
                  });
                }}
                onClickCapture={suppressBranchClickAfterDrag}
              >
                {displayHotels.map((h) => {
                  const name = h.building_name || h.name || "Hotel Branch";
                  const loc = h.location && h.location !== name ? h.location : "";
                  const isSelected = selectedHotel === h.id;

                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => onHotelChange(h.id)}
                      title={`Click to view ${name} dashboard`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "7px",
                        padding: "7px 15px",
                        borderRadius: "24px",
                        flexShrink: 0,
                        whiteSpace: "nowrap",
                        border: isSelected ? "2px solid #bc9b6a" : "1.5px solid rgba(212, 194, 230, 0.9)",
                        background: isSelected
                          ? "linear-gradient(135deg, #42235e 0%, #28103c 100%)"
                          : "rgba(255, 255, 255, 0.92)",
                        backdropFilter: "blur(6px)",
                        color: isSelected ? "#ffffff" : "#28103c",
                        fontWeight: "700",
                        fontSize: "12.5px",
                        cursor: "pointer",
                        boxShadow: isSelected
                          ? "0 4px 14px rgba(66, 35, 94, 0.35)"
                          : "0 2px 8px rgba(66, 35, 94, 0.08)",
                        transition: "all 0.2s ease"
                      }}
                    >
                      <span style={{
                        width: "7px",
                        height: "7px",
                        borderRadius: "50%",
                        background: isSelected ? "#bc9b6a" : "#42235e",
                        boxShadow: isSelected ? "0 0 6px rgba(188, 155, 106, 0.9)" : "none"
                      }} />
                      <span>{name}</span>
                      {!isManager && loc ? (
                        <span style={{
                          fontSize: "10.5px",
                          fontWeight: "600",
                          padding: "2px 6px",
                          borderRadius: "6px",
                          background: isSelected ? "rgba(188, 155, 106, 0.25)" : "#f5edf9",
                          color: isSelected ? "#f2e5cc" : "#42235e"
                        }}>
                          {loc}
                        </span>
                      ) : null}
                    </button>
                  );
                })}

                {displayHotels.length === 0 && (
                  <span style={{ fontSize: "12px", color: "#6b567b", fontStyle: "italic" }}>
                    Loading hotel branches...
                  </span>
                )}
              </div>
              <button
                type="button"
                className={`lux-branch-scroll-control lux-branch-scroll-control--left${branchScrollState.left ? " is-visible" : ""}`}
                title="Show previous branches"
                aria-label="Show previous branches"
                aria-hidden={!branchScrollState.left}
                disabled={!branchScrollState.left}
                onClick={(event) => { event.preventDefault(); event.stopPropagation(); scrollBranches(-1); }}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`lux-branch-scroll-control lux-branch-scroll-control--right${branchScrollState.right ? " is-visible" : ""}`}
                title="Show more branches"
                aria-label="Show more branches"
                aria-hidden={!branchScrollState.right}
                disabled={!branchScrollState.right}
                onClick={(event) => { event.preventDefault(); event.stopPropagation(); scrollBranches(1); }}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
      </DashboardHero>

      {/* ========================================================
          2. KPI STAT CARDS
      ======================================================== */}
      <section className="lux-stats-grid">
        {/* Total Hotels appears first only in the All Branches view. */}
        {!isSingleBranchSelected && (
          <div className="lux-kpi-card lux-kpi-card--clickable" {...summaryCardNavigation("infra", { section: "hotels" })}>
            <div className="lux-kpi-icon-wrap rose">
              <Building2 size={16} className="lux-kpi-icon" />
            </div>
            <div className="lux-kpi-content-row">
              <div className="lux-kpi-left-col">
                <div className="lux-kpi-value">{loading ? "--" : kpiTotalHotels}</div>
                <div className="lux-kpi-title">Total Hotels</div>
              </div>
            </div>
          </div>
        )}

        {/* Total Valet Manager */}
        <div
          className={`lux-kpi-card lux-kpi-card--primary${isManager ? " lux-kpi-card--not-navigable" : " lux-kpi-card--clickable"}`}
          {...(!isManager ? summaryCardNavigation("infra", { section: "staff", roleFilter: "manager" }) : { "aria-disabled": true, title: "Manager staff records are not available in this panel" })}
        >
          <div className="lux-kpi-icon-wrap rose">
            <Users size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">
                {loading && kpiTotalManagers === null ? "--" : kpiTotalManagers ?? "—"}
              </div>
              <div className="lux-kpi-title">Total Valet Manager</div>
            </div>
          </div>
        </div>

        {/* Card 2: Total Valet Staff */}
        <div className="lux-kpi-card lux-kpi-card--primary lux-kpi-card--clickable" {...summaryCardNavigation(isManager ? "staff-management" : "infra", isManager ? { roleFilter: "valet" } : { section: "staff", roleFilter: "valet" })}>
          <div className="lux-kpi-icon-wrap rose">
            <Users size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">
                {loading && kpiTotalValets === null ? "--" : kpiTotalValets ?? "—"}
              </div>
              <div className="lux-kpi-title">Total Valet Staff</div>
            </div>
          </div>
        </div>

        {/* Card 3: Total Vehicles */}
        <div className="lux-kpi-card lux-kpi-card--primary lux-kpi-card--clickable" {...summaryCardNavigation("parking-operations")}>
          <div className="lux-kpi-icon-wrap rose">
            <Car size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">{loading ? "--" : kpiTotalVehicles}</div>
              <div className="lux-kpi-title">Total Vehicles</div>
            </div>
          </div>
        </div>

        {/* Card 4: Active Parked */}
        <div className="lux-kpi-card lux-kpi-card--primary lux-kpi-card--clickable" {...summaryCardNavigation("parking-operations", { statusFilter: "parked" })}>
          <div className="lux-kpi-icon-wrap rose">
            <Clock size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">
                {loading ? "--" : kpiActiveParked}
              </div>
              <div className="lux-kpi-title">Active Parked</div>
            </div>
          </div>
        </div>

        {/* Card 5: Empty Slots */}
        <div className="lux-kpi-card lux-kpi-card--clickable" {...summaryCardNavigation("parking-slots", { statusFilter: "available" })}>
          <div className="lux-kpi-icon-wrap rose">
            <ParkingSquare size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">
                {loading ? "--" : kpiEmptySlots}
              </div>
              <div className="lux-kpi-title">Empty Slots</div>
            </div>
          </div>
        </div>

        {/* Card 6: Revenue Today */}
        <div
          className={`lux-kpi-card${isManager ? " lux-kpi-card--not-navigable" : " lux-kpi-card--clickable"}`}
          {...(!isManager ? summaryCardNavigation("revenue") : { "aria-disabled": true, title: "Revenue is not available in this panel" })}
        >
          <div className="lux-kpi-icon-wrap rose">
            <TrendingUp size={16} className="lux-kpi-icon" />
          </div>
          <div className="lux-kpi-content-row">
            <div className="lux-kpi-left-col">
              <div className="lux-kpi-value">
                ₹{loading ? "--" : (kpiRevenueToday?.toLocaleString?.() ?? kpiRevenueToday)}
              </div>
              <div className="lux-kpi-title">Revenue Today</div>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================
          3. GRAPHICAL ANALYSIS ROW (TREND AREA CHART & DONUT CHART)
      ======================================================== */}
      <section className="lux-analytics-row">
        {/* Left: Vehicle Trend Area Chart */}
        <div className="lux-card lux-chart-card">
          <div className="lux-card-topbar">
            <div className="lux-card-title-group">
              <BarChart2 size={18} className="lux-card-header-icon" />
              <h3>Vehicle Trend</h3>
            </div>

            <div className="lux-dropdown-container" style={{ position: "relative" }}>
              <button
                type="button"
                className="lux-dropdown-pill"
                onClick={() => setShowFilterMenu((prev) => !prev)}
                style={{ cursor: "pointer", background: "none" }}
              >
                <Calendar size={14} />
                <span>{timeFilter}</span>
                <ChevronDown size={14} />
              </button>
              {showFilterMenu && (
                <div
                  className="lux-filter-menu"
                  style={{
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    marginTop: "6px",
                    background: "#ffffff",
                    border: "1px solid #ebdcd5",
                    borderRadius: "10px",
                    boxShadow: "0 8px 24px rgba(60, 10, 20, 0.12)",
                    padding: "6px",
                    zIndex: 20,
                    minWidth: "120px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  {["Today", "This Week"].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setTimeFilter(opt);
                        setShowFilterMenu(false);
                      }}
                      style={{
                        padding: "8px 12px",
                        textAlign: "left",
                        fontSize: "12px",
                        fontWeight: timeFilter === opt ? "700" : "500",
                        color: timeFilter === opt ? "#42235e" : "#4a4a4a",
                        backgroundColor: timeFilter === opt ? "#f5edf9" : "transparent",
                        border: "none",
                        borderRadius: "6px",
                        cursor: "pointer",
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lux-svg-chart-container">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="lux-area-chart-svg"
            >
              <defs>
                <linearGradient
                  id="goldGradient"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="#bc9b6a"
                    stopOpacity="0.32"
                  />
                  <stop
                    offset="100%"
                    stopColor="#bc9b6a"
                    stopOpacity="0.01"
                  />
                </linearGradient>
              </defs>

              {/* Horizontal Grid lines */}
              {gridValues.map((val) => {
                const yPos =
                  chartHeight - 25 - (val / maxY) * (chartHeight - 45);
                return (
                  <g key={val}>
                    <line
                      x1="30"
                      y1={yPos}
                      x2={chartWidth - 20}
                      y2={yPos}
                      className="lux-grid-line"
                    />
                    <text
                      x="18"
                      y={yPos + 4}
                      className="lux-axis-label y"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Area fill */}
              <path d={areaPathD} fill="url(#goldGradient)" />

              {/* Line curve */}
              <path
                d={pathD}
                fill="none"
                stroke="#bc9b6a"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Data points */}
              {points.map((pt, idx) => (
                <g key={idx} className="lux-chart-point-group">
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    className="lux-chart-dot"
                    onMouseEnter={() => setHoveredPoint(pt)}
                    onMouseLeave={() => setHoveredPoint(null)}
                  />
                  {/* X-axis label */}
                  <text
                    x={pt.x}
                    y={chartHeight - 2}
                    textAnchor="middle"
                    className="lux-axis-label x"
                  >
                    {pt.time}
                  </text>
                </g>
              ))}
            </svg>

            {/* Interactive Tooltip */}
            {hoveredPoint && (
              <div
                className="lux-chart-tooltip"
                style={{
                  left: `${(hoveredPoint.x / chartWidth) * 100}%`,
                  top: `${(hoveredPoint.y / chartHeight) * 100}%`,
                }}
              >
                <strong>{hoveredPoint.time}</strong>
                <span>{hoveredPoint.label}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Vehicle Type Donut Chart */}
        <div className="lux-card lux-donut-card">
          <div className="lux-card-topbar">
            <div className="lux-card-title-group">
              <Car size={18} className="lux-card-header-icon" />
              <h3>Vehicle Type</h3>
            </div>
          </div>

          <div className="lux-donut-content-row">
            {/* SVG Donut */}
            <div className="lux-donut-svg-wrap">
              <svg viewBox="0 0 170 170" className="lux-donut-svg">
                <g transform="rotate(-90 85 85)">
                  {donutSegments.map((seg, idx) => (
                    <circle
                      key={idx}
                      cx="85"
                      cy="85"
                      r={radius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth={strokeWidth}
                      strokeDasharray={seg.strokeDasharray}
                      strokeDashoffset={seg.strokeDashoffset}
                      className={`lux-donut-segment ${
                        activeSegment === seg.label ? "active" : ""
                      }`}
                      onMouseEnter={() => setActiveSegment(seg.label)}
                      onMouseLeave={() => setActiveSegment(null)}
                    />
                  ))}
                </g>
              </svg>

              {/* Center count in Donut */}
              <div className="lux-donut-center">
                <span className="lux-donut-count">{totalDonutCount}</span>
                <span className="lux-donut-total">Total</span>
              </div>
            </div>

            {/* Legend list */}
            <div className="lux-donut-legend">
              {vehicleTypes.map((t, idx) => (
                <div
                  key={idx}
                  className={`lux-legend-item ${
                    activeSegment === t.label ? "highlighted" : ""
                  }`}
                  onMouseEnter={() => setActiveSegment(t.label)}
                  onMouseLeave={() => setActiveSegment(null)}
                >
                  <span
                    className="lux-legend-dot"
                    style={{ backgroundColor: t.color }}
                  />
                  <span className="lux-legend-name">{t.label}</span>
                  <span className="lux-legend-percent">
                    {t.percentage}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {showHotelComparison && (
        <section className="lux-hotel-comparison-row">
          <div className="lux-card lux-analytics-card lux-hotel-revenue-card">
            <div className="lux-card-topbar">
              <div className="lux-card-title-group">
                <Building2 size={18} className="lux-card-header-icon" />
                <h3>Hotel-Wise Revenue Comparison</h3>
              </div>
              <span className="lux-chart-meta">This Month</span>
            </div>
            {hotelReports.length === 0 ? (
              <div className="lux-incident-empty">
                <span>{loading ? "Loading hotel revenue..." : "No hotel revenue data"}</span>
              </div>
            ) : (() => {
              const rows = hotelReports.map((hotel) => ({
                id: hotel.hotel_id,
                name: hotel.hotel_name || "Hotel",
                revenue: Math.max(0, Number(hotel.period_revenue ?? hotel.periodRevenue ?? 0) || 0),
              }));
              const maximum = Math.max(...rows.map((hotel) => hotel.revenue), 0);
              const currency = new Intl.NumberFormat("en-IN", {
                style: "currency",
                currency: "INR",
                maximumFractionDigits: 0,
              });
              return (
                <div className="lux-revenue-bar-chart" role="img" aria-label="Hotel revenue comparison for this month">
                  {rows.map((hotel) => (
                    <div className="lux-revenue-bar-column" key={hotel.id} title={`${hotel.name}: ${currency.format(hotel.revenue)}`}>
                      <strong className="lux-revenue-bar-value">{currency.format(hotel.revenue)}</strong>
                      <div className="lux-revenue-bar-track" aria-hidden="true">
                        <span style={{ height: `${maximum > 0 ? Math.max(hotel.revenue > 0 ? 3 : 0, (hotel.revenue / maximum) * 100) : 0}%` }} />
                      </div>
                      <span className="lux-revenue-bar-name" title={hotel.name}>{hotel.name}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* ========================================================
          4. BOTTOM ROW: RECENT ACTIVITY & PROMO BANNER (IMAGE 2)
      ======================================================== */}
      <section className="lux-bottom-row">
        {/* Left: Recent Activity Table */}
        <div className="lux-card lux-activity-card">
          <div className="lux-card-topbar">
            <div className="lux-card-title-group">
              <Clock size={18} className="lux-card-header-icon" />
              <h3>Recent Activity</h3>
            </div>
          </div>

          <div className="lux-activity-table" role="table" aria-label="Recent activity">
            <div className="lux-activity-table-header" role="rowgroup">
              <div className="lux-activity-grid-row lux-activity-header-row" role="row">
                <div role="columnheader">Time</div>
                <div role="columnheader">Vehicle No.</div>
                <div role="columnheader">Type</div>
                <div role="columnheader">Action</div>
                <div role="columnheader">Status</div>
              </div>
            </div>

            <div className="lux-activity-table-body" role="rowgroup">
              {recentActivities.length === 0 ? (
                <div className="lux-activity-grid-row lux-activity-empty-row" role="row">
                  <div className="lux-activity-empty" role="cell">
                    No parking activity recorded yet today.
                  </div>
                </div>
              ) : (
                recentActivities.map((row, idx) => (
                  <div className="lux-activity-grid-row lux-activity-data-row" role="row" key={row.id || idx}>
                    <div className="lux-td-time" role="cell">
                      <Car size={14} className="lux-car-mini-icon" />
                      <span>{row.time}</span>
                    </div>
                    <div className="lux-td-plate" role="cell">
                      <strong>{row.vehicleNo}</strong>
                    </div>
                    <div className="lux-td-type" role="cell">{row.type}</div>
                    <div className="lux-td-action" role="cell">{row.action}</div>
                    <div className="lux-td-status" role="cell">
                      <span className={`lux-status-pill ${row.statusClass}`}>
                        {row.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right: Operational Performance & Slot Analysis Card (Pie Chart) */}
        <div className="lux-card lux-analysis-panel lux-efficiency-card">
          <div>
            <div className="lux-card-topbar" style={{ marginBottom: "12px" }}>
              <div className="lux-card-title-group">
                <PieChart size={18} className="lux-card-header-icon" />
                <h3>Live Parking Efficiency</h3>
              </div>
              <span style={{ fontSize: "11px", fontWeight: "700", color: "#15803d", background: "#eefbf1", padding: "2px 8px", borderRadius: "10px" }}>
                Real-Time
              </span>
            </div>

            {/* Parking Slot Distribution Pie/Donut Chart */}
            {(() => {
              const totalSlots = (kpiActiveParked + kpiEmptySlots) || 1;
              const parkedPct = Math.round((kpiActiveParked / totalSlots) * 100);
              const availPct = 100 - parkedPct;
              const r = 53;
              const c = 2 * Math.PI * r;
              const parkedOffset = 0;
              const availOffset = -((parkedPct / 100) * c);

              return (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "16px", width: "100%", maxWidth: "440px", margin: "0 auto 10px" }}>
                  {/* SVG Pie Chart */}
                  <div style={{ position: "relative", width: "132px", height: "132px", flexShrink: 0 }}>
                    <svg width="132" height="132" viewBox="0 0 132 132" style={{ transform: "rotate(-90deg)" }}>
                      {/* Background Track */}
                      <circle cx="66" cy="66" r={r} fill="none" stroke="#f3edea" strokeWidth="16" />
                      {/* Available Slots Segment (Gold) */}
                      <circle
                        cx="66"
                        cy="66"
                        r={r}
                        fill="none"
                        stroke="#bc9b6a"
                        strokeWidth="16"
                        strokeDasharray={`${(availPct / 100) * c} ${c}`}
                        strokeDashoffset={availOffset}
                        strokeLinecap="butt"
                      />
                      {/* Parked Slots Segment (Purple) */}
                      {parkedPct > 0 && (
                        <circle
                          cx="66"
                          cy="66"
                          r={r}
                          fill="none"
                          stroke="#42235e"
                          strokeWidth="16"
                          strokeDasharray={`${(parkedPct / 100) * c} ${c}`}
                          strokeDashoffset={parkedOffset}
                          strokeLinecap="butt"
                        />
                      )}
                    </svg>
                    {/* Donut Center */}
                    <div style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      textAlign: "center"
                    }}>
                      <span style={{ fontSize: "17px", fontWeight: "800", color: "#28103c", lineHeight: 1 }}>
                        {parkedPct}%
                      </span>
                      <span style={{ fontSize: "8px", fontWeight: "700", color: "#8a757b", letterSpacing: "0.08em", marginTop: "2px" }}>
                        OCCUPIED
                      </span>
                    </div>
                  </div>

                  {/* Chart Legend */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                        <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#42235e", flexShrink: 0 }} />
                        <span style={{ color: "#57534e", fontWeight: "600" }}>Parked</span>
                      </div>
                      <strong style={{ color: "#42235e" }}>{kpiActiveParked} ({parkedPct}%)</strong>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                        <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#bc9b6a", flexShrink: 0 }} />
                        <span style={{ color: "#57534e", fontWeight: "600" }}>Available</span>
                      </div>
                      <strong style={{ color: "#bc9b6a" }}>{kpiEmptySlots} ({availPct}%)</strong>
                    </div>

                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: "11px",
                      background: "#fdfbf9",
                      border: "1px solid #ebdcd5",
                      borderRadius: "6px",
                      padding: "4px 8px",
                      marginTop: "2px"
                    }}>
                      <span style={{ color: "#78716c", fontWeight: "500" }}>Target Rate</span>
                      <strong style={{ color: "#15803d" }}>94% Efficiency</strong>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 2 Mini KPI Badges */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ background: "#fdfbf9", border: "1px solid #ebdcd5", borderRadius: "10px", padding: "10px 12px" }}>
                <span style={{ fontSize: "11px", color: "#8a757b", display: "block" }}>Avg Retrieval Time</span>
                <strong style={{ fontSize: "15px", color: "#28103c", fontWeight: "700" }}>
                  {averageRetrievalMinutes !== null && averageRetrievalMinutes !== undefined &&
                  Number.isFinite(Number(averageRetrievalMinutes))
                    ? `${Number(averageRetrievalMinutes).toFixed(1)} min`
                    : "—"}
                </strong>
                <div
                  aria-label={`Average retrieval time by ${timeFilter === "This Week" ? "day" : "two-hour interval"}`}
                  style={{ display: "flex", alignItems: "end", gap: "3px", height: "28px", marginTop: "6px" }}
                >
                  {retrievalTimeTrend.map((point, index) => {
                    const minutes = Number(point.averageMinutes);
                    const hasValue = point.averageMinutes !== null &&
                      point.averageMinutes !== undefined && Number.isFinite(minutes);
                    const height = hasValue && maxRetrievalMinutes > 0
                      ? Math.max(4, Math.round((minutes / maxRetrievalMinutes) * 22))
                      : 2;
                    return (
                      <span
                        key={`${point.time}-${index}`}
                        title={`${point.time}: ${hasValue ? `${minutes.toFixed(1)} min average (${point.count} completed)` : "no completed retrievals"}`}
                        style={{
                          flex: 1,
                          minWidth: "2px",
                          height: `${height}px`,
                          borderRadius: "3px 3px 0 0",
                          background: hasValue ? "#bc9b6a" : "#e9e1dc",
                        }}
                      />
                    );
                  })}
                </div>
              </div>
              <div style={{ background: "#fdfbf9", border: "1px solid #ebdcd5", borderRadius: "10px", padding: "10px 12px" }}>
                <span style={{ fontSize: "11px", color: "#8a757b", display: "block" }}>Active Staff on Duty</span>
                <strong style={{ fontSize: "15px", color: "#28103c", fontWeight: "700" }}>{loading ? "--" : (stats?.activeStaff ?? 0)} Members</strong>
              </div>
            </div>
          </div>

          <div className="lux-efficiency-branch">
            <span style={{ fontSize: "11.5px", color: "#8c827a" }}>Selected Branch</span>
            <span style={{ fontSize: "11.5px", fontWeight: "700", color: "#42235e" }}>{activeHotelLabel}</span>
          </div>
        </div>
      </section>

      {/* ========================================================
          5. ANALYTICS ROW: STAFF BAR + INCIDENT PIE + INCIDENT TREND
      ======================================================== */}
      {(() => {
        const rowModifiers = isManager ? " lux-staff-incident-row--manager" : "";

        return (
          <section className={`lux-staff-incident-row${rowModifiers}`}>
        {/* Staff Breakdown Donut Chart */}
        {!isManager && (
        <div className="lux-card lux-analytics-card lux-staff-donut-card">
          <div className="lux-card-topbar">
            <div className="lux-card-title-group">
              <Users size={18} className="lux-card-header-icon" />
              <h3>Staff Breakdown</h3>
            </div>
          </div>
          {(() => {
            const sb = analytics?.staffBreakdown || {};
            const roles = [
              { key: "manager", label: "Managers", color: "#42235e", count: Math.max(Number(sb.manager) || 0, 0) },
              { key: "valet", label: "Valets", color: "#bc9b6a", count: Math.max(Number(sb.valet) || 0, 0) },
              { key: "other", label: "Others", color: "#6c3a8c", count: Math.max(Number(sb.other) || 0, 0) },
            ];
            const total = roles.reduce((sum, role) => sum + role.count, 0);
            const radius = 70;
            const circumference = 2 * Math.PI * radius;
            let cumulativePercentage = 0;
            const segments = roles
              .filter((role) => role.count > 0)
              .map((role) => {
                const percentage = (role.count / total) * 100;
                const segment = {
                  ...role,
                  percentage,
                  strokeDasharray: `${(percentage / 100) * circumference} ${circumference}`,
                  strokeDashoffset: -((cumulativePercentage / 100) * circumference),
                };
                cumulativePercentage += percentage;
                return segment;
              });

            return (
              <div className="lux-donut-content-row lux-staff-donut-content">
                <div
                  className="lux-donut-svg-wrap"
                  role="img"
                  aria-label={`Total staff: ${total}. ${roles.map((role) => `${role.label}: ${role.count}`).join(", ")}`}
                >
                  <svg viewBox="0 0 170 170" className="lux-donut-svg" aria-hidden="true">
                    <g transform="rotate(-90 85 85)">
                      {total === 0 ? (
                        <circle
                          cx="85"
                          cy="85"
                          r={radius}
                          fill="transparent"
                          stroke="#eee6f4"
                          strokeWidth="28"
                        />
                      ) : segments.map((segment) => (
                        <circle
                          key={segment.key}
                          cx="85"
                          cy="85"
                          r={radius}
                          fill="transparent"
                          stroke={segment.color}
                          strokeWidth="28"
                          strokeDasharray={segment.strokeDasharray}
                          strokeDashoffset={segment.strokeDashoffset}
                          className="lux-donut-segment"
                        />
                      ))}
                    </g>
                  </svg>
                  <div className="lux-donut-center">
                    <span className="lux-donut-count">{total}</span>
                    <span className="lux-donut-total">TOTAL STAFF</span>
                  </div>
                </div>

                <div className="lux-donut-legend lux-staff-donut-legend">
                  {roles.map((role) => {
                    const percentage = total > 0
                      ? Math.round((role.count / total) * 100)
                      : 0;
                    return (
                      <div key={role.key} className="lux-legend-item lux-staff-legend-item">
                        <span
                          className="lux-legend-dot"
                          style={{ backgroundColor: role.color }}
                          aria-hidden="true"
                        />
                        <span className="lux-legend-name">{role.label}</span>
                        <span className="lux-staff-legend-value">
                          <strong>{role.count}</strong>
                          <small>{percentage}%</small>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
        )}

        {/* Weekly Open and Resolved Incident Trend */}
        <div className="lux-card lux-analytics-card lux-incident-trend-card">
          <div className="lux-card-topbar">
            <div className="lux-card-title-group">
              <TrendingUp size={18} className="lux-card-header-icon" />
              <h3>Incidents</h3>
            </div>
            <span className="lux-chart-meta">4-WK</span>
          </div>
          {(() => {
            const trend = incidentWeeklySeries;
            if (!Array.isArray(trend) || trend.length !== 4) {
              return (
                <div className="lux-incident-empty">
                  <TrendingUp size={30} />
                  <span>{loading ? "Loading incident trends..." : "No incident trend data"}</span>
                </div>
              );
            }

            const chartData = trend.map((item, index) => ({
              week: item.week || `Week ${index + 1}`,
              openCount: Math.max(0, Number(item.openCount) || 0),
              resolvedCount: Math.max(0, Number(item.resolvedCount) || 0),
            }));
            const openTotal = chartData.reduce((sum, item) => sum + item.openCount, 0);
            const resolvedTotal = chartData.reduce((sum, item) => sum + item.resolvedCount, 0);
            const maxObserved = Math.max(0, ...chartData.flatMap((item) => [item.openCount, item.resolvedCount]));
            const yMaximum = Math.max(4, Math.ceil(maxObserved / 4) * 4);
            const yTicks = Array.from({ length: 5 }, (_, index) => yMaximum - index * (yMaximum / 4));
            const plot = { left: 54, right: 704, top: 22, bottom: 224 };
            const plotWidth = plot.right - plot.left;
            const plotHeight = plot.bottom - plot.top;
            const xFor = (index) => plot.left + (plotWidth * index) / (chartData.length - 1);
            const yFor = (value) => plot.bottom - (value / yMaximum) * plotHeight;
            const getPoints = (key) => chartData.map((item, index) => ({
              x: xFor(index),
              y: yFor(item[key]),
              value: item[key],
              week: item.week,
            }));
            const smoothPath = (points) => points.map((point, index) => {
              if (index === 0) return `M ${point.x} ${point.y}`;
              const previous = points[index - 1];
              const beforePrevious = points[Math.max(0, index - 2)];
              const next = points[Math.min(points.length - 1, index + 1)];
              const controlOne = {
                x: previous.x + (point.x - beforePrevious.x) / 6,
                y: previous.y + (point.y - beforePrevious.y) / 6,
              };
              const controlTwo = {
                x: point.x - (next.x - previous.x) / 6,
                y: point.y - (next.y - previous.y) / 6,
              };
              return `C ${controlOne.x} ${controlOne.y}, ${controlTwo.x} ${controlTwo.y}, ${point.x} ${point.y}`;
            }).join(" ");
            const lines = [
              { key: "openCount", label: "Open Incidents", total: openTotal, color: "#211b27", points: getPoints("openCount") },
              { key: "resolvedCount", label: "Resolved Incidents", total: resolvedTotal, color: "#df9b13", points: getPoints("resolvedCount") },
            ];
            return (
              <>
                <div className="lux-incident-legend" aria-label="Incident totals for the last four weeks">
                  {lines.map((line) => (
                    <span className="lux-incident-legend-item" key={line.key}>
                      <span className="lux-incident-legend-dot" style={{ backgroundColor: line.color }} aria-hidden="true" />
                      <span>{line.label}</span>
                      <strong>{line.total}</strong>
                    </span>
                  ))}
                </div>
                <div className="lux-incident-chart-stage">
                  <svg
                    className="lux-incident-line-chart"
                    viewBox="0 0 720 278"
                    role="img"
                    aria-label={`Open incidents ${openTotal}, resolved incidents ${resolvedTotal}, across four weeks`}
                  >
                    {yTicks.map((tick, index) => {
                      const y = yFor(tick);
                      return (
                        <g key={`incident-y-tick-${index}`}>
                          <line className="lux-incident-grid-line" x1={plot.left} x2={plot.right} y1={y} y2={y} />
                          <text className="lux-incident-y-label" x={plot.left - 12} y={y + 4} textAnchor="end">{Math.round(tick)}</text>
                        </g>
                      );
                    })}
                    <line className="lux-incident-axis-line" x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} />
                    {chartData.map((item, index) => (
                      <text className="lux-incident-x-label" key={`incident-x-${item.week}`} x={xFor(index)} y={plot.bottom + 30} textAnchor="middle">
                        {item.week}
                      </text>
                    ))}
                    {lines.map((line) => (
                      <g key={line.key}>
                        <path className="lux-incident-series-line" d={smoothPath(line.points)} stroke={line.color} />
                        {line.points.map((point, index) => {
                          const hover = () => setHoveredIncidentPoint({
                            label: line.label,
                            week: point.week,
                            count: point.value,
                            color: line.color,
                            x: point.x,
                            y: point.y,
                          });
                          return (
                            <circle
                              className="lux-incident-series-point"
                              key={`${line.key}-${point.week}`}
                              cx={point.x}
                              cy={point.y}
                              r="5.5"
                              fill={line.color}
                              tabIndex="0"
                              aria-label={`${point.week}, ${line.label}: ${point.value}`}
                              onMouseEnter={hover}
                              onMouseLeave={() => setHoveredIncidentPoint(null)}
                              onFocus={hover}
                              onBlur={() => setHoveredIncidentPoint(null)}
                            >
                              <title>{`${point.week}: ${line.label} ${point.value}`}</title>
                            </circle>
                          );
                        })}
                      </g>
                    ))}
                  </svg>
                  {hoveredIncidentPoint && (
                    <div
                      className="lux-incident-tooltip"
                      style={{
                        left: `${Math.min(84, Math.max(16, (hoveredIncidentPoint.x / 720) * 100))}%`,
                        top: `${(hoveredIncidentPoint.y / 278) * 100}%`,
                        "--incident-tooltip-color": hoveredIncidentPoint.color,
                      }}
                      role="status"
                    >
                      <strong>{hoveredIncidentPoint.week}</strong>
                      <span><i />{hoveredIncidentPoint.label}: {hoveredIncidentPoint.count}</span>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </div>

          </section>
        );
      })()}
    </div>
  );
}

export default LuxuryDashboardView;
