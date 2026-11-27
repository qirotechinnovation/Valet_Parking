import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import DashboardSidebar from "./DashboardSidebar";
import DashboardTopbar from "./DashboardTopbar";

import "./css/DashboardLayout.css";
import "./css/theme-unify.css";

/**
 * <DashboardLayout> — the ONE luxury shell used by every dashboard.
 *
 *   config       role config from dashboardConfigs.js
 *   activeTab    currently selected page id
 *   setActiveTab page switcher (the dashboard still owns its own state)
 *   onLogout     optional; defaults to clearing the session and going to "/"
 *   user         optional; overrides the user shown in the topbar
 *   children     the page content for the active tab
 */
const DashboardLayout = ({
  config,
  activeTab,
  setActiveTab,
  onLogout,
  onNavigate,
  user,
  children,
}) => {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    window.matchMedia("(max-width: 600px)").matches
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 600px)");
    const handleMediaChange = (event) => {
      setIsMobile(event.matches);
      if (!event.matches) setMobileSidebarOpen(false);
    };

    handleMediaChange(mediaQuery);
    mediaQuery.addEventListener("change", handleMediaChange);
    return () => mediaQuery.removeEventListener("change", handleMediaChange);
  }, []);

  const handleSetActiveTab = (tab) => {
    setActiveTab(tab);
    if (isMobile) setMobileSidebarOpen(false);
  };

  const handleToggleSidebar = () => {
    if (isMobile) {
      setMobileSidebarOpen((open) => !open);
      return;
    }

    setCollapsed((value) => !value);
  };

  const handleLogout =
    onLogout ||
    (() => {
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("user");
      navigate("/", { replace: true });
    });

  const isDashboardHome = activeTab === "dashboard";
  const useAdminVisualTheme =
    config?.roleLabel === "Administrator" || config?.roleLabel === "Manager";
  const isCustomerDashboard = config?.roleLabel === "Customer";

  return (
    <div
      className={`dash-layout ${
        useAdminVisualTheme ? "dash-layout--admin" : ""
      } ${isCustomerDashboard ? "dash-layout--customer" : ""} ${activeTab === "infra" ? "dash-layout--infra" : ""}`}
    >
      <DashboardSidebar
        config={config}
        activeTab={activeTab}
        setActiveTab={handleSetActiveTab}
        collapsed={collapsed && !isMobile}
        mobileOpen={mobileSidebarOpen}
      />

      <main
        className={`dash-main ${config?.roleLabel === "Valet" ? "dash-main--valet" : ""} ${isDashboardHome ? "dash-main--dashboard" : ""} ${collapsed ? "sidebar-collapsed" : ""}`}
      >
        <DashboardTopbar
          config={config}
          user={user}
          onLogout={handleLogout}
          onNavigate={onNavigate || setActiveTab}
          onToggleSidebar={handleToggleSidebar}
          sidebarExpanded={isMobile ? mobileSidebarOpen : !collapsed}
          isMobile={isMobile}
        />

        <div className="dash-page-content">{children}</div>
      </main>

      {isMobile && mobileSidebarOpen && (
        <button
          type="button"
          className="dash-sidebar-backdrop"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close navigation"
        />
      )}
    </div>
  );
};

export default DashboardLayout;
