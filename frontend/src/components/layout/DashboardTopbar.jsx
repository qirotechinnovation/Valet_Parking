import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogOut,
  User,
} from "lucide-react";

import NotificationCenter from "../notifications/NotificationCenter";
import "./css/DashboardLayout.css";

const readStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}") || {};
  } catch {
    return {};
  }
};

/**
 * Shared Luxury Topbar:
 * - Notification bell with badge & Admin profile pill
 */
/** Map raw DB role to a human-readable label */
const ROLE_LABELS = {
  super_admin: "Super Admin",
  manager: "Manager",
  parking_admin: "Parking Admin",
  valet: "Valet",
  valet_attendant: "Valet",
  customer: "Customer",
};

const DashboardTopbar = ({
  config,
  user: userOverride,
  onLogout,
  onNavigate,
  onToggleSidebar,
  sidebarExpanded,
  isMobile,
}) => {
  const stored = useMemo(() => readStoredUser(), []);
  const user = userOverride || stored;
  const topbarRef = useRef(null);
  const profileMenuRef = useRef(null);
  const profileButtonRef = useRef(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const SidebarToggleIcon = sidebarExpanded ? ChevronLeft : ChevronRight;
  const sidebarToggleLabel = isMobile
    ? sidebarExpanded
      ? "Close navigation"
      : "Open navigation"
    : sidebarExpanded
      ? "Collapse sidebar"
      : "Expand sidebar";

  useEffect(() => {
    const main = topbarRef.current?.closest(".dash-main");
    const isMainScrollContainer = () => {
      if (!main) return false;
      const overflowY = window.getComputedStyle(main).overflowY;
      return /auto|scroll|overlay/.test(overflowY) && main.scrollHeight > main.clientHeight + 1;
    };
    const updateScrollState = () => {
      const scrollTop = isMainScrollContainer() ? main.scrollTop : window.scrollY;
      setIsScrolled(scrollTop > 10);
    };

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    main?.addEventListener("scroll", updateScrollState, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      main?.removeEventListener("scroll", updateScrollState);
    };
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);

  const confirmLogout = () => {
    setLogoutDialogOpen(false);
    setProfileMenuOpen(false);
    onLogout?.();
  };

  const name =
    user?.name ||
    user?.full_name ||
    user?.user_metadata?.name ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    config?.defaultName ||
    "User";

  const roleLabel =
    ROLE_LABELS[user?.role] ||
    (config?.roleLabel ? config.roleLabel : "");

  return (
    <header
      ref={topbarRef}
      className={`dash-topbar lux-topbar${isScrolled ? " is-scrolled" : ""}`}
    >
      <div className="lux-topbar-left">
        <button
          type="button"
          className="lux-topbar-menu-btn"
          onClick={onToggleSidebar}
          aria-label={sidebarToggleLabel}
          aria-expanded={sidebarExpanded}
        >
          <SidebarToggleIcon size={20} />
        </button>
      </div>

      <div className="dash-topbar-actions lux-topbar-right">
        <div className="lux-notif-wrap">
          <NotificationCenter user={user} onNavigate={onNavigate} />
        </div>

        <div className="lux-profile-menu-wrap" ref={profileMenuRef}>
          <button
            ref={profileButtonRef}
            type="button"
            className={`lux-profile-chip${profileMenuOpen ? " is-open" : ""}`}
            onClick={() => setProfileMenuOpen((open) => !open)}
            title="Account menu"
            aria-haspopup="menu"
            aria-expanded={profileMenuOpen}
          >
            <span className="lux-avatar-circle">
              <User size={15} />
            </span>
            <span className="lux-profile-name-wrap">
              <span className="lux-profile-name">{name}</span>
              {roleLabel && (
                <span className="lux-profile-role">{roleLabel}</span>
              )}
            </span>
            <ChevronDown size={14} className="lux-profile-arrow" />
          </button>

          <div
            className={`lux-profile-dropdown${profileMenuOpen ? " is-open" : ""}`}
            role="menu"
            aria-hidden={!profileMenuOpen}
          >
            {onNavigate && (
              <button
                type="button"
                className="lux-profile-logout-item"
                role="menuitem"
                tabIndex={profileMenuOpen ? 0 : -1}
                onClick={() => {
                  setProfileMenuOpen(false);
                  onNavigate("profile");
                }}
              >
                <User size={16} />
                <span>My Profile</span>
              </button>
            )}
            {onNavigate && (
              <div className="lux-dropdown-divider" aria-hidden="true" />
            )}
            <button
              type="button"
              className="lux-profile-logout-item"
              role="menuitem"
              tabIndex={profileMenuOpen ? 0 : -1}
              onClick={() => {
                setProfileMenuOpen(false);
                setLogoutDialogOpen(true);
              }}
            >
              <LogOut size={16} />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>

      {logoutDialogOpen && (
        <div
          className="lux-logout-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setLogoutDialogOpen(false);
              profileButtonRef.current?.focus();
            }
          }}
        >
          <section
            className="lux-logout-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lux-logout-title"
            aria-describedby="lux-logout-description"
          >
            <div className="lux-logout-icon"><LogOut size={20} /></div>
            <h2 id="lux-logout-title">Confirm logout</h2>
            <p id="lux-logout-description">Are you sure you want to logout?</p>
            <div className="lux-logout-actions">
              <button
                type="button"
                className="lux-logout-cancel"
                onClick={() => {
                  setLogoutDialogOpen(false);
                  profileButtonRef.current?.focus();
                }}
              >
                Cancel
              </button>
              <button type="button" className="lux-logout-confirm" onClick={confirmLogout}>
                <LogOut size={15} />
                Logout
              </button>
            </div>
          </section>
        </div>
      )}
    </header>
  );
};

export default DashboardTopbar;
