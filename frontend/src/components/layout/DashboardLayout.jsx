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
  persistPage: persistPageOverride,
}) => {
  const navigate = useNavigate();
  const [pageStateReady, setPageStateReady] = useState(false);
  let storedIdentity = "guest";
  try {
    const storedUser = JSON.parse(localStorage.getItem("user") || "null");
    storedIdentity = storedUser?.auth_user_id || storedUser?.id || storedUser?.email || storedIdentity;
  } catch {
    // Keep page state isolated under a stable fallback if stored user data is invalid.
  }
  const pageStorageKey = `valet-parking:last-page:${config?.roleLabel || "dashboard"}:${storedIdentity}`;
  const persistPage = persistPageOverride ?? (config?.roleLabel !== "Valet");

  useEffect(() => {
    if (!persistPage) return;

    const validPages = new Set([
      ...(config?.menu || []).map((item) => item.id),
      config?.profileId,
    ].filter(Boolean));

    if (!pageStateReady) {
      const savedPage = sessionStorage.getItem(pageStorageKey);
      if (savedPage && validPages.has(savedPage) && savedPage !== activeTab) {
        setActiveTab(savedPage);
        setPageStateReady(true);
        return;
      }
      setPageStateReady(true);
    }

    if (pageStateReady && validPages.has(activeTab)) {
      sessionStorage.setItem(pageStorageKey, activeTab);
    }
  }, [activeTab, config?.menu, config?.profileId, pageStorageKey, pageStateReady, persistPage, setActiveTab]);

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
      } ${config?.roleLabel === "Administrator" ? "dash-layout--administrator" : ""} ${isCustomerDashboard ? "dash-layout--customer" : ""} ${activeTab === "infra" ? "dash-layout--infra" : ""}`}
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
