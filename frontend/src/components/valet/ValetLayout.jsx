import React, { useEffect } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import DashboardLayout from "../layout/DashboardLayout";
import { valetConfig } from "../layout/dashboardConfigs";

import ValetDashboard from "./ValetDashboard";
import MyVehicles from "./MyVehicles";
import RetrievalRequests from "./RetrievalRequests";
import ParkingSlots from "./ParkingSlots";
import CompletedReturns from "./CompletedReturns";
import RegularGuests from "./RegularGuests";
import ValetProfile from "./ValetProfile";
import ReceptionDashboard from "../reception/ReceptionDashboard";
import IncidentManagement from "../parkingAdmin/IncidentManagement";
import "./css/ValetAdminTheme.css";

const ValetLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const accessToken = localStorage.getItem("access_token");
  let storedUser;
  try {
    storedUser = JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    storedUser = null;
  }
  const isAuthorizedValet = Boolean(
    accessToken && ["valet", "valet_attendant"].includes(storedUser?.role)
  );
  const basePath = "/valet-dashboard";
  const tabPaths = {
    dashboard: basePath,
    "security-dashboard": `${basePath}/check-in`,
    "my-vehicles": `${basePath}/my-vehicles`,
    "parking-slots": `${basePath}/parking-slots`,
    "retrieval-requests": `${basePath}/retrieval-requests`,
    "completed-returns": `${basePath}/completed-returns`,
    "regular-guests": `${basePath}/regular-guests`,
    incidents: `${basePath}/incident-management`,
    settings: `${basePath}/settings`,
    profile: `${basePath}/settings`,
  };
  const checkInSessionsPath = `${tabPaths["security-dashboard"]}/sessions`;
  const normalizedPath = location.pathname.replace(/\/+$/, "") || "/";
  const sessionDetailsMatch = normalizedPath.match(/^\/valet-dashboard\/check-in\/sessions\/([^/]+)$/);
  const hasSessionDetails = Boolean(sessionDetailsMatch);
  const isCheckInSessionsPath = normalizedPath === checkInSessionsPath;
  const routeTab = Object.entries(tabPaths).find(([, path]) => path === normalizedPath)?.[0];
  const activeTab = sessionDetailsMatch || isCheckInSessionsPath
    ? "security-dashboard"
    : routeTab || "dashboard";
  const sessionId = sessionDetailsMatch ? decodeURIComponent(sessionDetailsMatch[1]) : null;

  useEffect(() => {
    const validPath = Boolean(routeTab || isCheckInSessionsPath || hasSessionDetails);
    if (isAuthorizedValet && !validPath) navigate(basePath, { replace: true });
  }, [basePath, navigate, routeTab, isCheckInSessionsPath, hasSessionDetails, isAuthorizedValet]);

  const handleSetActiveTab = (tab) => {
    const targetPath = tabPaths[tab] || basePath;
    if (normalizedPath === targetPath) return;
    navigate(targetPath, {
      replace: tab === activeTab && Boolean(sessionId),
    });
  };

  const handleLogout = () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("user");

    navigate("/", {
      replace: true,
    });
  };

  const renderPage = () => {
    switch (activeTab) {
      case "security-dashboard": {
        const securityTab = sessionId || isCheckInSessionsPath ? "sessions" : "dashboard";
        return (
          <ReceptionDashboard
            embedded
            embeddedTab={securityTab}
            embeddedSessionId={sessionId}
            onEmbeddedSessionsOpen={() => navigate(checkInSessionsPath)}
            onEmbeddedDashboardOpen={() => navigate(tabPaths["security-dashboard"], { replace: true })}
            onEmbeddedSessionOpen={(session) => navigate(
              `${checkInSessionsPath}/${encodeURIComponent(session.id)}`,
              { state: { fromCheckIn: true, returnTo: checkInSessionsPath } }
            )}
            onEmbeddedSessionClose={() => {
              if (location.state?.fromCheckIn) navigate(-1);
              else navigate(location.state?.returnTo || checkInSessionsPath, { replace: true });
            }}
          />
        );
      }

      case "my-vehicles":
        return <MyVehicles />;

      case "retrieval-requests":
        return <RetrievalRequests />;

      case "parking-slots":
        return <ParkingSlots />;

      case "incidents":
        return <IncidentManagement canReport canUpdateStatus={false} />;

      case "completed-returns":
        return <CompletedReturns />;

      case "regular-guests":
        return <RegularGuests />;

      case "settings":
      case "profile":
        return <ValetProfile />;

      case "dashboard":
      default:
        return <ValetDashboard />;
    }
  };

  if (!isAuthorizedValet) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return (
    <DashboardLayout
      config={valetConfig}
      activeTab={activeTab}
      setActiveTab={handleSetActiveTab}
      onNavigate={handleSetActiveTab}
      onLogout={handleLogout}
    >
      {renderPage()}
    </DashboardLayout>
  );
};

export default ValetLayout;
