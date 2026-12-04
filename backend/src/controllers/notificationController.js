
const supabase = require("../config/supabase");
const { getValetAssignmentScope, getAreaScope } = require("../utils/areaScope");
const {
  createAndSendNotification
} = require("../services/notificationService");


const createNotification = async (req, res) => {
  try {
    const {
      parking_session_id,
      recipient_type,
      recipient_id,
      message,
      channel = "whatsapp"
    } = req.body;

    if (
      !parking_session_id ||
      !recipient_type ||
      !recipient_id ||
      !message
    ) {
      return res.status(400).json({
        success: false,
        message:
          "parking_session_id, recipient_type, recipient_id and message are required."
      });
    }

    /*
     * Verify parking session exists before creating
     * the notification.
     */
    const {
      data: session,
      error: sessionError
    } = await supabase
      .from("parking_sessions")
      .select("id")
      .eq("id", parking_session_id)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        message: "Parking session not found."
      });
    }

    /*
     * Use the reusable notification service.
     */
    const result = await createAndSendNotification({
      parking_session_id,
      recipient_type,
      recipient_id,
      message,
      channel
    });

    /*
     * WhatsApp failed, but notification record was created.
     */
    if (channel === "whatsapp" && !result.whatsappSent) {
      return res.status(500).json({
        success: false,
        message:
          "Notification created but WhatsApp message could not be sent.",
        notification: result.notification,
        whatsapp_error: result.whatsappError || null
      });
    }

    if (channel === "whatsapp" && result.whatsappSent) {
      return res.status(201).json({
        success: true,
        message:
          "Notification created and WhatsApp message sent successfully.",
        notification: result.notification
      });
    }

    return res.status(201).json({
      success: true,
      message: "Notification created successfully.",
      notification: result.notification
    });

  } catch (error) {
    console.error("Create notification error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};



const getNotifications = async (req, res) => {
  return getMyNotifications(req, res);
};

const updateNotificationStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "status is required."
      });
    }

    let update = supabase
      .from("notifications")
      .update({
        status,
        sent_at: status === "sent" ? new Date().toISOString() : null
      })
      .eq("id", id);
    if (req.authUser?.id) update = update.eq("recipient_auth_id", req.authUser.id);
    else update = update.eq("recipient_id", req.customer?.id || req.user.id);

    const { data: notification, error } = await update
      .select()
      .single();

    if (error || !notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Notification status updated successfully.",
      notification
    });
  } catch (error) {
    console.error("Update notification status error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

const getMyNotifications = async (req, res) => {
  try {
    const isCustomer = req.user?.role === "customer";
    const userId = req.authUser?.id;
    if (!isCustomer && !userId) {
      return res.status(401).json({ success: false, message: "Authenticated user is unavailable." });
    }

    const notificationColumns = isCustomer
      ? "id, parking_session_id, recipient_type, recipient_id, message, title, notification_type, channel, status, is_read, sent_at, created_at"
      : `
        id, parking_session_id, recipient_type, recipient_id, recipient_auth_id, message, title, notification_type, related_entity_id, branch_id, channel, status, is_read, sent_at, created_at,
        session:parking_sessions (
          id, ticket_code, parking_slot, parking_position_id, valet_id, status,
          vehicle:vehicles ( license_plate )
        )
      `;
    let query = supabase
      .from("notifications")
      .select(notificationColumns)
      .order("created_at", { ascending: false });

    if (isCustomer) {
      query = query.eq("recipient_id", req.customer?.id || req.user.id)
        .eq("recipient_type", "customer")
        .eq("channel", "in_app");
    } else {
      query = query.eq("recipient_auth_id", userId).eq("channel", "in_app");
      if (["manager", "parking_admin", "valet", "valet_attendant"].includes(req.user?.role)) {
        const scope = ["valet", "valet_attendant"].includes(req.user.role)
          ? await getValetAssignmentScope(req.user)
          : await getAreaScope(req.user);
        const branchIds = [...new Set(scope?.buildingIds || [])];
        if (!branchIds.length) {
          return res.status(200).json({ success: true, count: 0, notifications: [] });
        }
        query = query.in("branch_id", branchIds);
      }
    }

    const { data: result, error } = await query.limit(100);
    if (error) return res.status(500).json({ success: false, message: "Failed to fetch notifications." });

    return res.status(200).json({
      success: true,
      count: (result || []).length,
      unread_count: (result || []).filter((notification) => !notification.is_read).length,
      notifications: result || []
    });
  } catch (error) {
    console.error("Get my notifications error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch notifications." });
  }
};

const getUnreadCount = async (req, res) => {
  try {
    if (!req.authUser?.id) return res.status(401).json({ success: false, message: "Authenticated user is unavailable." });
    let query = supabase.from("notifications").select("id", { count: "exact", head: true })
      .eq("channel", "in_app").eq("is_read", false);
    if (req.user?.role === "customer") {
      query = query.eq("recipient_id", req.customer?.id || req.user.id)
        .eq("recipient_type", "customer");
    } else {
      query = query.eq("recipient_auth_id", req.authUser.id);
    }
    if (["manager", "parking_admin", "valet", "valet_attendant"].includes(req.user?.role)) {
      const scope = ["valet", "valet_attendant"].includes(req.user.role)
        ? await getValetAssignmentScope(req.user)
        : await getAreaScope(req.user);
      const branchIds = [...new Set(scope?.buildingIds || [])];
      if (!branchIds.length) return res.json({ success: true, unread_count: 0 });
      query = query.in("branch_id", branchIds);
    }
    const { count, error } = await query;
    if (error) throw error;
    return res.json({ success: true, unread_count: count || 0 });
  } catch (error) {
    console.error("Unread notification count failed:", error?.code || "unknown");
    return res.status(500).json({ success: false, message: "Failed to fetch unread notification count." });
  }
};

const markOneRead = async (req, res) => {
  try {
    if (!req.authUser?.id) return res.status(401).json({ success: false, message: "Authenticated user is unavailable." });
    let query = supabase.from("notifications").update({ is_read: true })
      .eq("id", req.params.id).eq("channel", "in_app");
    if (req.user?.role === "customer") {
      query = query.eq("recipient_id", req.customer?.id || req.user.id)
        .eq("recipient_type", "customer");
    } else {
      query = query.eq("recipient_auth_id", req.authUser.id);
    }
    const { data, error } = await query.select("id, is_read").maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: "Notification not found." });
    return res.json({ success: true, notification: data });
  } catch (error) {
    console.error("Mark notification read failed:", error?.code || "unknown");
    return res.status(500).json({ success: false, message: "Failed to update notification." });
  }
};

const markAllRead = async (req, res) => {
  try {
    if (!req.authUser?.id) return res.status(401).json({ success: false, message: "Authenticated user is unavailable." });
    let query = supabase.from("notifications").update({ is_read: true })
      .eq("channel", "in_app").eq("is_read", false);
    if (req.user?.role === "customer") {
      query = query.eq("recipient_id", req.customer?.id || req.user.id)
        .eq("recipient_type", "customer");
    } else {
      query = query.eq("recipient_auth_id", req.authUser.id);
    }
    if (["manager", "parking_admin", "valet", "valet_attendant"].includes(req.user?.role)) {
      const scope = ["valet", "valet_attendant"].includes(req.user.role)
        ? await getValetAssignmentScope(req.user)
        : await getAreaScope(req.user);
      const branchIds = [...new Set(scope?.buildingIds || [])];
      if (!branchIds.length) return res.json({ success: true, updated: 0 });
      query = query.in("branch_id", branchIds);
    }
    const { data, error } = await query.select("id");
    if (error) throw error;
    return res.json({ success: true, updated: data?.length || 0 });
  } catch (error) {
    console.error("Mark notifications read failed:", error?.code || "unknown");
    return res.status(500).json({ success: false, message: "Failed to update notifications." });
  }
};

module.exports = {
  createNotification,
  getNotifications,
  updateNotificationStatus,
  getMyNotifications,
  getUnreadCount,
  markOneRead,
  markAllRead
};
