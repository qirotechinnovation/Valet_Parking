import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  CarFront,
  CheckCircle2,
  Clock3,
  Info,
  KeyRound,
  Loader2,
  Mail,
  Check,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";

import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../api/parkingApi";
import { supabase } from "../../api/supabaseClient";
import "./css/NotificationCenter.css";

const formatDateTime = (value) => {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const getNotificationType = (notification) => {
  const explicitType =
    notification?.type ||
    notification?.notification_type ||
    notification?.context;

  if (explicitType) {
    return String(explicitType)
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  }

  const message = String(notification?.message || "").toLowerCase();

  if (message.includes("parked")) return "Vehicle Parked";
  if (message.includes("retrieval") && message.includes("request")) {
    return "Retrieval Requested";
  }
  if (message.includes("retrieval") && message.includes("start")) {
    return "Retrieval Started";
  }
  if (message.includes("ready")) return "Ready For Pickup";
  if (message.includes("returned")) return "Vehicle Returned";
  if (message.includes("lost key") || message.includes("key")) {
    return "Key Alert";
  }
  if (message.includes("incident")) return "Incident";
  if (message.includes("pre-book") || message.includes("prebook")) {
    return "Pre-booked Arrival";
  }

  return "Notification";
};

const getNotificationIcon = (notification) => {
  const type = getNotificationType(notification).toLowerCase();
  const message = String(notification?.message || "").toLowerCase();

  if (
    type.includes("incident") ||
    message.includes("incident")
  ) {
    return ShieldAlert;
  }

  if (
    type.includes("key") ||
    message.includes("key")
  ) {
    return KeyRound;
  }

  if (
    type.includes("retrieval") ||
    message.includes("retrieval") ||
    message.includes("pickup")
  ) {
    return CarFront;
  }

  if (
    type.includes("parked") ||
    message.includes("parked")
  ) {
    return CheckCircle2;
  }

  if (
    type.includes("arrival") ||
    message.includes("arrival")
  ) {
    return Clock3;
  }

  return Info;
};

const getStatusLabel = (status) => {
  if (!status) return null;

  return String(status)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const isUnread = (notification) => {
  if (typeof notification?.is_read === "boolean") {
    return !notification.is_read;
  }

  if (notification?.read_at !== undefined) {
    return !notification.read_at;
  }

  return false;
};

const getAuthUserId = (user) => {
  if (user?.auth_user_id) return user.auth_user_id;
  try {
    const token = localStorage.getItem("access_token");
    const payload = token?.split(".")[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64)).sub || null;
  } catch {
    return null;
  }
};

const NotificationCenter = ({
  className = "",
  maxItems = 20,
  user,
  onNavigate,
}) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const containerRef = useRef(null);
  const fetchInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const pendingReadIdsRef = useRef(new Set());
  const currentUser = useMemo(() => {
    if (user) return user;
    try { return JSON.parse(localStorage.getItem("user") || "{}"); }
    catch { return {}; }
  }, [user]);
  const authUserId = getAuthUserId(currentUser);
  const isCustomer = currentUser?.role === "customer";
  const notificationRecipientId = isCustomer
    ? currentUser?.id
    : authUserId;

  const fetchNotifications = useCallback(async (showLoader = true) => {
    if (fetchInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }

    fetchInFlightRef.current = true;
    try {
      if (showLoader) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      setError("");

      const response = await getMyNotifications();

      const incoming = Array.isArray(response?.notifications)
        ? response.notifications
        : [];

      const sorted = [...incoming].sort((a, b) => {
        const first = new Date(a?.created_at || 0).getTime();
        const second = new Date(b?.created_at || 0).getTime();

        return second - first;
      }).map((notification) => pendingReadIdsRef.current.has(notification.id)
        ? { ...notification, is_read: true }
        : notification);

      setNotifications(sorted);
      setUnreadCount(
        Number.isFinite(Number(response?.unread_count))
          ? Math.max(0, Number(response.unread_count) - pendingReadIdsRef.current.size)
          : sorted.filter(isUnread).length
      );
    } catch (err) {
      console.error("Failed to load notifications:", err);
      setError(
        err?.message || "Unable to load notifications."
      );
    } finally {
      fetchInFlightRef.current = false;
      setLoading(false);
      setRefreshing(false);
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        window.setTimeout(() => fetchNotifications(false), 0);
      }
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    if (!supabase || !notificationRecipientId) return undefined;
    let channel;
    let alive = true;
    let realtimeReady = false;
    let pollingTimer = null;
    const connect = async () => {
      const accessToken = localStorage.getItem("access_token");
      // Customer phone-link sessions use an API-scoped token, not a Supabase
      // JWT. Keep the existing polling fallback for these sessions.
      if (accessToken?.startsWith("cust_phone_")) return;
      try {
        if (accessToken) await supabase.realtime.setAuth(accessToken);
        if (!alive) return;
        channel = supabase
          .channel(`notifications:${notificationRecipientId}`)
          .on("postgres_changes", {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `${isCustomer ? "recipient_id" : "recipient_auth_id"}=eq.${notificationRecipientId}`,
          }, () => fetchNotifications(false))
          .subscribe((status) => {
            realtimeReady = status === "SUBSCRIBED";
          });
      } catch {
        // The API polling below remains available if Realtime isn't configured.
        console.warn("Notification realtime connection unavailable.");
      }
    };
    connect();
    const pollNotifications = async () => {
      if (!alive) return;
      if (!document.hidden) await fetchNotifications(false);
      const delay = document.hidden ? 30000 : realtimeReady ? 30000 : 5000;
      pollingTimer = window.setTimeout(pollNotifications, delay);
    };
    pollingTimer = window.setTimeout(pollNotifications, 5000);
    const refreshRealtimeAuth = window.setInterval(() => {
      const token = localStorage.getItem("access_token");
      if (token) supabase.realtime.setAuth(token).catch(() => {});
    }, 45000);
    const handleVisibilityChange = () => {
      if (!document.hidden) fetchNotifications(false);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      alive = false;
      window.clearTimeout(pollingTimer);
      window.clearInterval(refreshRealtimeAuth);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (channel) supabase.removeChannel(channel);
    };
  }, [fetchNotifications, isCustomer, notificationRecipientId]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );
    };
  }, []);

  const visibleNotifications = useMemo(
    () => notifications.slice(0, maxItems),
    [notifications, maxItems]
  );

  const handleRefresh = async () => {
    await fetchNotifications(false);
  };

  const handleMarkRead = async (notification) => {
    if (!notification?.id || !isUnread(notification)) return;
    pendingReadIdsRef.current.add(notification.id);
    setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, is_read: true } : item));
    setUnreadCount((count) => Math.max(0, count - 1));
    try {
      await markNotificationRead(notification.id);
      pendingReadIdsRef.current.delete(notification.id);
    } catch (err) {
      pendingReadIdsRef.current.delete(notification.id);
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, is_read: false } : item));
      setUnreadCount((count) => count + 1);
      setError(err?.message || "Unable to update notification.");
    }
  };

  const handleMarkAllRead = async () => {
    if (!unreadCount) return;
    try {
      await markAllNotificationsRead();
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(err?.message || "Unable to update notifications.");
    }
  };

  const openNotification = async (notification) => {
    await handleMarkRead(notification);
    const role = currentUser?.role;
    const kind = notification?.notification_type || "";
    let destination = "dashboard";
    let navigationOptions;
    if (kind === "incident_created") destination = "incidents";
    else if (kind.includes("joining_request")) {
      if (role === "super_admin") {
        destination = "infra";
        navigationOptions = { section: "staff" };
      } else {
        destination = "staff-management";
      }
    }
    else if (kind === "retrieval_requested") destination = ["valet", "valet_attendant"].includes(role) ? "retrieval-requests" : "retrievals";
    else if (kind === "valet_assigned") destination = role === "valet" ? "dashboard" : "staff-management";
    onNavigate?.(destination, navigationOptions);
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className={`notification-center ${className}`}
    >
      <button
        type="button"
        className={`notification-trigger ${
          isOpen ? "is-active" : ""
        }`}
        onClick={() => setIsOpen((previous) => !previous)}
        aria-label="Notifications"
        aria-expanded={isOpen}
      >
        <Bell size={20} strokeWidth={2} />

        {unreadCount > 0 && (
          <span className="notification-badge">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="notification-panel">
          <div className="notification-panel-header">
            <div>
              <h3>Notifications</h3>

              <p>
                {notifications.length > 0
                  ? `${notifications.length} notification${
                      notifications.length === 1 ? "" : "s"
                    }`
                  : "You're all caught up"}
              </p>
            </div>

            <div className="notification-header-actions">
              {unreadCount > 0 && (
                <button type="button" className="notification-mark-all" onClick={handleMarkAllRead}>
                  Mark all read
                </button>
              )}
              <button
                type="button"
                className="notification-icon-button"
                onClick={handleRefresh}
                disabled={refreshing}
                aria-label="Refresh notifications"
                title="Refresh"
              >
                {refreshing ? (
                  <Loader2
                    size={17}
                    className="notification-spin"
                  />
                ) : (
                  <RefreshCw size={17} />
                )}
              </button>

              <button
                type="button"
                className="notification-icon-button"
                onClick={() => setIsOpen(false)}
                aria-label="Close notifications"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="notification-panel-body">
            {loading ? (
              <div className="notification-state">
                <Loader2
                  size={28}
                  className="notification-spin"
                />
                <p>Loading notifications...</p>
              </div>
            ) : error ? (
              <div className="notification-state notification-error-state">
                <div className="notification-state-icon">
                  <AlertCircle size={24} />
                </div>

                <h4>Couldn't load notifications</h4>

                <p>{error}</p>

                <button
                  type="button"
                  className="notification-retry-button"
                  onClick={() => fetchNotifications()}
                >
                  Try again
                </button>
              </div>
            ) : visibleNotifications.length === 0 ? (
              <div className="notification-state">
                <div className="notification-empty-icon">
                  <Bell size={25} />
                </div>

                <h4>No notifications</h4>

                <p>
                  New activity and parking updates will appear
                  here.
                </p>
              </div>
            ) : (
              <div className="notification-list">
                {visibleNotifications.map((notification) => {
                  const Icon = getNotificationIcon(
                    notification
                  );

                  const type = getNotificationType(
                    notification
                  );

                  const status = getStatusLabel(
                    notification?.status
                  );

                  const unread = isUnread(notification);

                  return (
                    <article
                      key={
                        notification?.id ||
                        `${notification?.created_at}-${notification?.message}`
                      }
                      className={`notification-item ${
                        unread ? "is-unread" : ""
                      }`}
                    >
                      <div className="notification-item-icon">
                        <Icon size={18} strokeWidth={2} />
                      </div>

                      <div
                        className="notification-item-content notification-item-action"
                        role="button"
                        tabIndex={0}
                        onClick={() => openNotification(notification)}
                        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openNotification(notification); } }}
                      >
                        <div className="notification-item-top">
                          <span className="notification-type">
                            {notification?.title || type}
                          </span>

                          {unread && (
                            <span
                              className="notification-unread-dot"
                              aria-label="Unread"
                            />
                          )}
                        </div>

                        <p className="notification-message">
                          {notification?.message ||
                            "Notification message unavailable."}
                        </p>

                        <div className="notification-meta">
                          <span>
                            {formatDateTime(
                              notification?.created_at
                            )}
                          </span>

                          {notification?.channel && (
                            <span className="notification-meta-item">
                              <Mail size={13} />
                              {String(
                                notification.channel
                              ).replace(
                                /\b\w/g,
                                (char) =>
                                  char.toUpperCase()
                              )}
                            </span>
                          )}

                          {status && status.toLowerCase() !== "sent" && (
                            <span className="notification-status">
                              {status}
                            </span>
                          )}
                        </div>
                      </div>
                      {unread && (
                        <button
                          type="button"
                          className="notification-read-button"
                          aria-label="Mark as read"
                          title="Mark as read"
                          onClick={(event) => { event.stopPropagation(); handleMarkRead(notification); }}
                        ><Check size={14} /></button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {visibleNotifications.length > 0 &&
            notifications.length > maxItems && (
              <div className="notification-panel-footer">
                Showing latest {maxItems} notifications
              </div>
            )}
        </div>
      )}
    </div>
  );
};

export default NotificationCenter;
