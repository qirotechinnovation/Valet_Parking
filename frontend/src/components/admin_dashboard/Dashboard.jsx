import { useEffect, useState, useCallback, useRef } from "react";

import DashboardLayout from "../layout/DashboardLayout";
import { adminConfig } from "../layout/dashboardConfigs";
import InfraManagement from "./InfraManagement";
import VehiclesOperations from "../parkingAdmin/VehicleOperations";
import ParkingSlots from "../parkingAdmin/ParkingSlots";
import IncidentManagement from "../parkingAdmin/IncidentManagement";
import RevenueOverview from "../revenue/RevenueOverview";
import Reports from "./Reports";
import AdminNotifications from "./AdminNotifications";
import Profile from "./Profile";
import LuxuryDashboardView from "./LuxuryDashboardView";

import {
  getDashboardStats,
  getDashboardAnalytics
} from "../../api/adminApi";
import { getBuildings } from "../../api/areaApi";
import { getIncidents } from "../../api/parkingApi";

import "./Dashboard.css";

const EMPTY_STATS = {
  totalStaff: 0,
  activeStaff: 0,
  totalCustomers: 0,
  activeParkingSessions: 0,
  openIncidents: 0,
  todayRevenue: 0,
  totalVehicles: 0,
  todayCheckouts: 0,
  availableSlots: 0,
  revenueToday: 0,
};

function Dashboard() {
  const [activePage, setActivePage] = useState("dashboard");
  const [infraSection, setInfraSection] = useState("hotels");
  const [infraRoleFilter, setInfraRoleFilter] = useState("all");
  const [operationsStatusFilter, setOperationsStatusFilter] = useState("all");
  const [slotsStatusFilter, setSlotsStatusFilter] = useState("all");

  // Centralized branch selection state shared across all Admin Dashboard views
  const [hotels, setHotels] = useState([]);
  const [selectedHotel, setSelectedHotel] = useState("all");

  const handlePageNavigation = useCallback((page, options) => {
    setSelectedHotel("all");
    if (page === "infra") {
      const section = options?.section === "staff" ? "staff" : "hotels";
      setInfraSection(section);
      setInfraRoleFilter(section === "staff" ? options?.roleFilter || "all" : "all");
    }
    setOperationsStatusFilter(page === "parking-operations" ? options?.statusFilter || "all" : "all");
    setSlotsStatusFilter(page === "parking-slots" ? options?.statusFilter || "all" : "all");
    setActivePage(page);
  }, []);

  const [dashboardStats, setDashboardStats] = useState(EMPTY_STATS);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [incidentRecords, setIncidentRecords] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");

  const abortControllerRef = useRef(null);
  const requestIdRef = useRef(0);

  // Load hotels once on mount
  useEffect(() => {
    let active = true;
    getBuildings()
      .then((res) => {
        if (!active) return;
        if (res?.buildings && Array.isArray(res.buildings)) {
          setHotels(res.buildings);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("[Dashboard] Error loading hotel branches:", err);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Branches can be created from Infra Management while this dashboard stays
  // mounted. Refresh the shared list when Parking Slots is opened so its
  // selector includes newly created branches without requiring a full reload.
  useEffect(() => {
    if (activePage !== "parking-slots") return undefined;

    let active = true;
    getBuildings()
      .then((res) => {
        if (active && Array.isArray(res?.buildings)) {
          setHotels(res.buildings);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("[Dashboard] Error refreshing hotel branches:", err);
        }
      });

    return () => {
      active = false;
    };
  }, [activePage]);

  const handleHotelChange = useCallback((nextHotelId) => {
    setSelectedHotel(nextHotelId || "all");
  }, []);

  const loadDashboardStats = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    try {
      setDashboardLoading(true);
      setDashboardError("");

      const branchId = selectedHotel || "all";
      const reqOptions = { signal: controller.signal };

      const [statsRes, analyticsRes, incidentsRes] = await Promise.allSettled([
        getDashboardStats(branchId, reqOptions),
        getDashboardAnalytics(branchId, reqOptions),
        getIncidents(branchId !== "all" ? { hotelId: branchId } : {}, reqOptions),
      ]);

      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }

      if (statsRes.status === "fulfilled" && statsRes.value?.success) {
        const stats = statsRes.value.stats || {};
        setDashboardStats({
          totalStaff: stats.totalStaff ?? 0,
          activeStaff: stats.activeStaff ?? 0,
          totalCustomers: stats.totalCustomers ?? 0,
          activeParkingSessions: stats.activeParkingSessions ?? 0,
          openIncidents: stats.openIncidents ?? 0,
          todayRevenue: stats.todayRevenue ?? 0,
          totalVehicles: stats.totalVehicles ?? 0,
          todayCheckouts: stats.todayCheckouts ?? 0,
          availableSlots: stats.availableSlots ?? 0,
          revenueToday: stats.revenueToday ?? stats.todayRevenue ?? 0,
        });
      } else if (statsRes.status === "rejected" && statsRes.reason?.name !== "AbortError") {
        setDashboardStats(EMPTY_STATS);
        setDashboardError(
          statsRes.reason?.message || "Failed to load dashboard statistics."
        );
      }

      if (analyticsRes.status === "fulfilled" && analyticsRes.value?.success) {
        setAnalyticsData(analyticsRes.value.analytics || null);
      } else {
        setAnalyticsData(null);
      }

      if (incidentsRes.status === "fulfilled" && incidentsRes.value?.success) {
        setIncidentRecords(
          Array.isArray(incidentsRes.value.incidents)
            ? incidentsRes.value.incidents
            : []
        );
      } else {
        setIncidentRecords([]);
      }

    } catch (error) {
      if (error?.name === "AbortError" || requestId !== requestIdRef.current) {
        return;
      }
      console.error("Dashboard stats error:", error);
      setDashboardError(
        error?.message || "Failed to load dashboard statistics."
      );
    } finally {
      if (!controller.signal.aborted && requestId === requestIdRef.current) {
        setDashboardLoading(false);
      }
    }
  }, [selectedHotel]);

  useEffect(() => {
    if (activePage === "dashboard") {
      loadDashboardStats();
    }
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [activePage, loadDashboardStats]);

  return (
    <DashboardLayout
      config={adminConfig}
      activeTab={activePage}
      setActiveTab={handlePageNavigation}
      onNavigate={handlePageNavigation}
      persistPage={false}
    >
      <div
        className={`dashboard-content ${
          activePage === "dashboard" ? "dashboard-content--home dashboard-content--administrator-home" : ""
        } ${
          activePage === "revenue" ? "dashboard-content-revenue" : ""
        } ${
          activePage === "parking-operations"
            ? "dashboard-content--parking-layout"
            : ""
        }`}
      >
        {dashboardError && (
          <div className="dashboard-error">
            <div className="dashboard-error-message">
              <span className="dashboard-error-icon">!</span>
              <span>{dashboardError}</span>
            </div>
            <button
              type="button"
              onClick={loadDashboardStats}
              disabled={dashboardLoading}
            >
              {dashboardLoading ? "Retrying..." : "Retry"}
            </button>
          </div>
        )}

        {/* 1. DASHBOARD */}
        {activePage === "dashboard" && (
          <LuxuryDashboardView
            stats={dashboardStats}
            analytics={analyticsData}
            incidentRecords={incidentRecords}
            loading={dashboardLoading}
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
            onNavigate={handlePageNavigation}
          />
        )}

        {/* 2. INFRA MANAGEMENT (A. Add Hotels & Config, B. Staff Members) */}
        {activePage === "infra" && <InfraManagement initialTab={infraSection} initialRoleFilter={infraRoleFilter} />}

        {/* 3. PARKING OPERATIONS */}
        {activePage === "parking-operations" && (
          <VehiclesOperations
            scope="admin"
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
            initialStatusFilter={operationsStatusFilter}
          />
        )}

        {/* 4. PARKING SLOTS */}
        {activePage === "parking-slots" && (
          <ParkingSlots
            scope="admin"
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
            initialStatusFilter={slotsStatusFilter}
          />
        )}

        {/* 5. REVENUE */}
        {activePage === "revenue" && (
          <RevenueOverview
            adminFontScope
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
          />
        )}

        {/* 6. INCIDENT MANAGEMENT (Read-only for Admin) */}
        {activePage === "incidents" && (
          <IncidentManagement
            adminFontScope
            canReport={false}
            canUpdateStatus={false}
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
          />
        )}

        {/* 7. REPORTS */}
        {activePage === "reports" && (
          <Reports
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
          />
        )}

        {/* 8. NOTIFICATIONS */}
        {activePage === "notifications" && (
          <AdminNotifications
            hotels={hotels}
            selectedHotel={selectedHotel}
            onHotelChange={handleHotelChange}
          />
        )}

        {/* 9. SETTINGS */}
        {(activePage === "settings" || activePage === "profile") && <Profile />}
      </div>
    </DashboardLayout>
  );
}

export default Dashboard;
