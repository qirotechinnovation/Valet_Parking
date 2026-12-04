const supabase = require("../config/supabase");
const { getAreaScope } = require("../utils/areaScope");

const STAFF_ROLES = [
  "manager",
  "parking_admin",
  "valet_attendant",
  "reception_security",
  "valet",
  "cashier",
];

const ACTIVE_SESSION_STATUSES = [
  "checked_in",
  "parked",
  "retrieval_requested",
  "retrieving",
];

const NULL_UUID = "00000000-0000-0000-0000-000000000000";
const RETRIEVAL_QUERY_PAGE_SIZE = 1000;

const getKolkataDateKey = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);

const getKolkataHour = (date) =>
  Number(new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    hour12: false,
    timeZone: "Asia/Kolkata",
  }).format(date));

const roundMinutes = (milliseconds) => Math.round((milliseconds / 60000) * 10) / 10;

const buildRetrievalTimeAnalytics = (completedSessions, requestCreatedAtBySession, kolkataTodayStart) => {
  const todayKey = getKolkataDateKey(kolkataTodayStart);
  const todaySums = new Map();
  const weeklySums = new Map();
  let todayTotalMs = 0;
  let todayCount = 0;
  let weeklyTotalMs = 0;
  let weeklyCount = 0;

  (completedSessions || []).forEach((session) => {
    const completedMs = Date.parse(session.completed_at || "");
    const requestedMs = Date.parse(requestCreatedAtBySession.get(session.id) || "");
    if (!Number.isFinite(completedMs) || !Number.isFinite(requestedMs) || completedMs < requestedMs) return;

    const durationMs = completedMs - requestedMs;
    const completedAt = new Date(completedMs);
    const dateKey = getKolkataDateKey(completedAt);
    const daily = weeklySums.get(dateKey) || { totalMs: 0, count: 0 };
    daily.totalMs += durationMs;
    daily.count += 1;
    weeklySums.set(dateKey, daily);
    weeklyTotalMs += durationMs;
    weeklyCount += 1;

    if (dateKey === todayKey) {
      todayTotalMs += durationMs;
      todayCount += 1;
      const hour = getKolkataHour(completedAt);
      const bucketStart = Math.floor(hour / 2) * 2;
      const bucket = todaySums.get(bucketStart) || { totalMs: 0, count: 0 };
      bucket.totalMs += durationMs;
      bucket.count += 1;
      todaySums.set(bucketStart, bucket);
    }
  });

  const hourlyTrend = [];
  for (let hour = 8; hour <= 22; hour += 2) {
    const bucket = todaySums.get(hour);
    const time = hour === 12 ? "12 PM" : hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
    hourlyTrend.push({
      time,
      averageMinutes: bucket ? roundMinutes(bucket.totalMs / bucket.count) : null,
      count: bucket?.count || 0,
    });
  }

  const weeklyTrend = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(kolkataTodayStart);
    date.setUTCDate(date.getUTCDate() - offset);
    const dateKey = getKolkataDateKey(date);
    const bucket = weeklySums.get(dateKey);
    weeklyTrend.push({
      time: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Kolkata" }).format(date),
      averageMinutes: bucket ? roundMinutes(bucket.totalMs / bucket.count) : null,
      count: bucket?.count || 0,
    });
  }

  return {
    retrievalTimeHourlyTrend: hourlyTrend,
    retrievalTimeWeeklyTrend: weeklyTrend,
    averageRetrievalMinutesToday: todayCount ? roundMinutes(todayTotalMs / todayCount) : null,
    averageRetrievalMinutesWeek: weeklyCount ? roundMinutes(weeklyTotalMs / weeklyCount) : null,
  };
};

const fetchCompletedRetrievalSessions = async (scope, fromISO) => {
  const completedSessions = [];
  for (let from = 0; ; from += RETRIEVAL_QUERY_PAGE_SIZE) {
    let query = supabase
      .from("parking_sessions")
      .select("id, status, completed_at")
      .eq("status", "returned_completed")
      .gte("completed_at", fromISO)
      .lte("completed_at", new Date().toISOString())
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: true })
      .range(from, from + RETRIEVAL_QUERY_PAGE_SIZE - 1);
    query = applyScopedSessionFilter(query, scope);
    const { data, error } = await query;
    if (error) throw error;
    completedSessions.push(...(data || []));
    if (!data || data.length < RETRIEVAL_QUERY_PAGE_SIZE) break;
  }
  return completedSessions;
};

const fetchRetrievalRequestTimestamps = async (sessionIds) => {
  const requestCreatedAtBySession = new Map();
  const idChunkSize = 500;
  for (let index = 0; index < sessionIds.length; index += idChunkSize) {
    const ids = sessionIds.slice(index, index + idChunkSize);
    for (let from = 0; ; from += RETRIEVAL_QUERY_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("notifications")
        .select("related_entity_id, created_at")
        .eq("notification_type", "retrieval_requested")
        .in("related_entity_id", ids)
        .order("created_at", { ascending: true })
        .range(from, from + RETRIEVAL_QUERY_PAGE_SIZE - 1);
      if (error) throw error;
      (data || []).forEach((row) => {
        const createdAtMs = Date.parse(row.created_at || "");
        if (!row.related_entity_id || !Number.isFinite(createdAtMs)) return;
        if (!requestCreatedAtBySession.has(row.related_entity_id)) {
          requestCreatedAtBySession.set(row.related_entity_id, row.created_at);
        }
      });
      if (!data || data.length < RETRIEVAL_QUERY_PAGE_SIZE) break;
    }
  }
  return requestCreatedAtBySession;
};

const fetchAllMatchingSessionIds = async (slotNumbers, branchValetIds) => {
  const sessionIdSet = new Set();
  const pageSize = 1000;

  if (slotNumbers.length > 0) {
    for (let from = 0; ; from += pageSize) {
      const { data: slotSessions, error } = await supabase
        .from("parking_sessions")
        .select("id")
        .in("parking_slot", slotNumbers)
        .range(from, from + pageSize - 1);
      if (error) throw error;
      (slotSessions || []).forEach((s) => sessionIdSet.add(s.id));
      if (!slotSessions || slotSessions.length < pageSize) break;
    }
  }

  if (branchValetIds.length > 0) {
    for (let from = 0; ; from += pageSize) {
      const { data: valetSessions, error } = await supabase
        .from("parking_sessions")
        .select("id, parking_slot")
        .in("valet_id", branchValetIds)
        .is("parking_slot", null)
        .range(from, from + pageSize - 1);
      if (error) throw error;
      (valetSessions || []).forEach((s) => sessionIdSet.add(s.id));
      if (!valetSessions || valetSessions.length < pageSize) break;
    }
  }

  return [...sessionIdSet];
};

const applyScopedSessionFilter = (query, scope) => {
  if (!scope.isFiltered) return query;
  if (scope.slotNumbers.length > 0 && scope.branchValetIds.length > 0) {
    const slotList = scope.slotNumbers.map((s) => `"${String(s).replace(/"/g, '\\"')}"`).join(",");
    const valetList = scope.branchValetIds.join(",");
    return query.or(`parking_slot.in.(${slotList}),and(parking_slot.is.null,valet_id.in.(${valetList}))`);
  }
  if (scope.slotNumbers.length > 0) {
    return query.in("parking_slot", scope.slotNumbers);
  }
  if (scope.branchValetIds.length > 0) {
    return query.is("parking_slot", null).in("valet_id", scope.branchValetIds);
  }
  return query.eq("id", NULL_UUID);
};

/**
 * Helper to fetch hotel scope (floors, slots, sessions, staff)
 */
const getHotelScope = async (hotelId) => {
  if (!hotelId || hotelId === "all") {
    return {
      isFiltered: false,
      floorIds: [],
      slotNumbers: [],
      sessionIds: [],
      sessionIdSet: new Set(),
      staffUserIds: [],
      branchValetIds: [],
    };
  }

  // 1. Get floors for this hotel/building
  const { data: floors } = await supabase
    .from("parking_floors")
    .select("id")
    .eq("building_id", hotelId);
  const floorIds = (floors || []).map((f) => f.id);

  // 2. Get slots for these floors
  let slotNumbers = [];
  if (floorIds.length > 0) {
    const { data: slots } = await supabase
      .from("parking_slots")
      .select("slot_number")
      .in("floor_id", floorIds);
    slotNumbers = (slots || []).map((s) => s.slot_number).filter(Boolean);
  }

  // 3. Get managers and valets assigned to these floors
  const staffUserIds = [];
  const branchValetIds = [];
  if (floorIds.length > 0) {
    const [{ data: managers }, { data: valets }] = await Promise.all([
      supabase
        .from("manager_assignments")
        .select("manager_id")
        .in("floor_id", floorIds)
        .eq("is_active", true),
      supabase
        .from("valet_assignments")
        .select("valet_id, valet:employees(id, email)")
        .in("floor_id", floorIds)
        .eq("is_active", true),
    ]);

    (managers || []).forEach((m) => {
      if (m.manager_id) staffUserIds.push(m.manager_id);
    });

    const valetEmails = [];
    (valets || []).forEach((v) => {
      if (v.valet_id) branchValetIds.push(v.valet_id);
      if (v.valet?.email) valetEmails.push(v.valet.email);
    });

    if (valetEmails.length > 0) {
      const { data: valetUsers } = await supabase
        .from("users")
        .select("id")
        .in("email", [...new Set(valetEmails)]);
      (valetUsers || []).forEach((u) => staffUserIds.push(u.id));
    }
  }

  const uniqueBranchValetIds = [...new Set(branchValetIds)];

  // 4. Get session IDs associated with these slots (and unslotted sessions assigned to branch valets)
  const sessionIds = await fetchAllMatchingSessionIds(slotNumbers, uniqueBranchValetIds);

  return {
    isFiltered: true,
    floorIds,
    slotNumbers,
    sessionIds,
    sessionIdSet: new Set(sessionIds),
    staffUserIds: [...new Set(staffUserIds)],
    branchValetIds: uniqueBranchValetIds,
  };
};

const getDashboardStats = async (req, res) => {
  try {
    let hotelId = req.query.hotelId || req.query.hotel_id;
    if (req.user?.role === "manager" || req.user?.role === "parking_admin") {
      const userScope = await getAreaScope(req.user);
      if (userScope.buildingId) {
        hotelId = userScope.buildingId;
      }
    }
    const scope = await getHotelScope(hotelId);

    // 1. Staff count (exclude customer accounts)
    let totalStaff = 0;
    let activeStaff = 0;
    if (scope.isFiltered) {
      if (scope.staffUserIds.length > 0) {
        const { data: staffList } = await supabase
          .from("users")
          .select("id, is_active, role")
          .in("id", scope.staffUserIds)
          .in("role", STAFF_ROLES);
        totalStaff = staffList?.length || 0;
        activeStaff = (staffList || []).filter((s) => s.is_active).length;
      }
    } else {
      const { count: tStaff } = await supabase
        .from("users")
        .select("*", { count: "exact", head: true })
        .in("role", STAFF_ROLES);
      totalStaff = tStaff || 0;

      const { count: aStaff } = await supabase
        .from("users")
        .select("*", { count: "exact", head: true })
        .in("role", STAFF_ROLES)
        .eq("is_active", true);
      activeStaff = aStaff || 0;
    }

    // 2. Active parking sessions
    let activeParkingSessions = 0;
    {
      let actQuery = supabase
        .from("parking_sessions")
        .select("*", { count: "exact", head: true })
        .in("status", ACTIVE_SESSION_STATUSES);
      actQuery = applyScopedSessionFilter(actQuery, scope);
      const { count: actCount } = await actQuery;
      activeParkingSessions = actCount || 0;
    }

    // 3. Open Incidents
    let openIncidents = 0;
    if (scope.isFiltered) {
      if (scope.sessionIds.length > 0) {
        const { data: incRows } = await supabase
          .from("incidents")
          .select("id, parking_session_id, status")
          .neq("status", "closed");
        openIncidents = (incRows || []).filter((i) => scope.sessionIdSet.has(i.parking_session_id)).length;
      }
    } else {
      const { count: incCount } = await supabase
        .from("incidents")
        .select("*", { count: "exact", head: true })
        .neq("status", "closed");
      openIncidents = incCount || 0;
    }

    // 4. Revenue Today
    const now = new Date();
    const kolkataDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
    const startOfDayISO = new Date(`${kolkataDate}T00:00:00+05:30`).toISOString();

    let todayRevenue = 0;
    if (!scope.isFiltered || scope.sessionIds.length > 0) {
      const { data: todayPayments, error: paymentError } = await supabase
        .from("payments")
        .select("total_amount, parking_session_id")
        .eq("payment_status", "paid")
        .gte("paid_at", startOfDayISO);
      if (!paymentError && todayPayments) {
        const scopedPayments = scope.isFiltered
          ? todayPayments.filter((p) => scope.sessionIdSet.has(p.parking_session_id))
          : todayPayments;
        todayRevenue = scopedPayments.reduce(
          (total, payment) => total + Number(payment.total_amount || 0),
          0
        );
      }
    }

    // 5. Total vehicles today (consistent with analytics.totalVehiclesToday)
    let totalVehicles = 0;
    {
      let vehSessQuery = supabase
        .from("parking_sessions")
        .select("*", { count: "exact", head: true })
        .gte("checked_in_at", startOfDayISO);
      vehSessQuery = applyScopedSessionFilter(vehSessQuery, scope);
      const { count: vehCount } = await vehSessQuery;
      totalVehicles = vehCount || 0;
    }

    // 6. Today checkouts
    let todayCheckouts = 0;
    {
      let checkoutQuery = supabase
        .from("parking_sessions")
        .select("*", { count: "exact", head: true })
        .eq("status", "returned_completed")
        .gte("completed_at", startOfDayISO);
      checkoutQuery = applyScopedSessionFilter(checkoutQuery, scope);
      const { count: chkCount } = await checkoutQuery;
      todayCheckouts = chkCount || 0;
    }

    // 7. Customers
    let totalCustomers = 0;
    if (scope.isFiltered) {
      totalCustomers = totalVehicles;
    } else {
      const { count: custCount } = await supabase
        .from("customers")
        .select("*", { count: "exact", head: true });
      totalCustomers = custCount || 0;
    }

    // 8. Available Slots
    let availableSlots = 0;
    if (scope.isFiltered) {
      if (scope.floorIds.length > 0) {
        const { count: avail } = await supabase
          .from("parking_slots")
          .select("*", { count: "exact", head: true })
          .in("floor_id", scope.floorIds)
          .eq("status", "available");
        availableSlots = avail || 0;
      }
    } else {
      const { count: avail } = await supabase
        .from("parking_slots")
        .select("*", { count: "exact", head: true })
        .eq("status", "available");
      availableSlots = avail || 0;
    }

    return res.status(200).json({
      success: true,
      stats: {
        totalStaff: totalStaff || 0,
        activeStaff: activeStaff || 0,
        totalCustomers: totalCustomers || 0,
        activeParkingSessions: activeParkingSessions || 0,
        openIncidents: openIncidents || 0,
        todayRevenue: todayRevenue || 0,
        totalVehicles: totalVehicles || 0,
        todayCheckouts: todayCheckouts || 0,
        availableSlots: availableSlots || 0,
        revenueToday: todayRevenue || 0,
        hotelId: hotelId || "all"
      }
    });

  } catch (error) {
    console.error("Dashboard stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard statistics."
    });
  }
};

const getRevenuePerformance = async (req, res) => {
  try {
    const days = Number(req.query.days || 7);
    let hotelId = req.query.hotelId || req.query.hotel_id;
    if (req.user?.role === "manager" || req.user?.role === "parking_admin") {
      const userScope = await getAreaScope(req.user);
      if (userScope.buildingId) {
        hotelId = userScope.buildingId;
      }
    }
    if (![7, 30, 90].includes(days)) {
      return res.status(400).json({
        success: false,
        message: "Revenue period must be 7, 30, or 90 days.",
      });
    }

    const scope = await getHotelScope(hotelId);

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const startDate = new Date(today);
    startDate.setUTCDate(startDate.getUTCDate() - days + 1);

    const endDate = new Date(today);
    endDate.setUTCDate(endDate.getUTCDate() + 1);

    const revenueByDate = new Map();
    const pageSize = 1000;
    let offset = 0;

    while (true) {
      if (scope.isFiltered && scope.sessionIds.length === 0) {
        break;
      }

      const { data: payments, error } = await supabase
        .from("payments")
        .select("total_amount, paid_at, parking_session_id")
        .eq("payment_status", "paid")
        .gte("paid_at", startDate.toISOString())
        .lt("paid_at", endDate.toISOString())
        .order("paid_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) throw error;

      const scopedPayments = scope.isFiltered
        ? (payments || []).filter((p) => scope.sessionIdSet.has(p.parking_session_id))
        : (payments || []);

      for (const payment of scopedPayments) {
        const date = new Date(payment.paid_at).toISOString().slice(0, 10);
        revenueByDate.set(
          date,
          (revenueByDate.get(date) || 0) + Number(payment.total_amount || 0)
        );
      }

      if (!payments || payments.length < pageSize) break;
      offset += pageSize;
    }

    const revenue = [];
    for (let index = 0; index < days; index += 1) {
      const date = new Date(startDate);
      date.setUTCDate(startDate.getUTCDate() + index);
      const dateKey = date.toISOString().slice(0, 10);

      revenue.push({
        date: dateKey,
        value: revenueByDate.get(dateKey) || 0,
      });
    }

    return res.status(200).json({ success: true, days, revenue, hotelId: hotelId || "all" });
  } catch (error) {
    console.error("Revenue performance error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch revenue performance.",
    });
  }
};

/**
 * getDashboardAnalytics
 * Returns real-time data for the luxury graphical dashboard:
 *   - hourlyTrend:      Vehicle count by hour for today (8 AM – 10 PM)
 *   - vehicleTypes:     Distribution categorized by make & model
 *   - recentActivity:   Last 10 parking session events with live statuses
 *   - todayCheckouts:   Count of returned_completed sessions today
 *   - totalVehiclesToday: Total sessions created today (or past 24h)
 *   - satisfaction:     Average rating (from feedback table, falls back to 4.8)
 */
const getDashboardAnalytics = async (req, res) => {
  try {
    let hotelId = req.query.hotelId || req.query.hotel_id;
    if (req.user?.role === "manager" || req.user?.role === "parking_admin") {
      const userScope = await getAreaScope(req.user);
      if (userScope.buildingId) {
        hotelId = userScope.buildingId;
      }
    }
    const scope = await getHotelScope(hotelId);

    const now = new Date();
    const kolkataDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
    const kolkataTodayStart = new Date(`${kolkataDate}T00:00:00+05:30`);
    const startISO = kolkataTodayStart.toISOString();
    const past7DaysStart = new Date(kolkataTodayStart);
    past7DaysStart.setDate(past7DaysStart.getDate() - 6);
    const past7DaysISO = past7DaysStart.toISOString();

    // Retrieval response time is measured from the request event to the final
    // vehicle return completion, bucketed by the completion timestamp.
    const completedRetrievalSessions = await fetchCompletedRetrievalSessions(scope, past7DaysISO);
    const retrievalRequestCreatedAtBySession = await fetchRetrievalRequestTimestamps(
      completedRetrievalSessions.map((session) => session.id)
    );
    const retrievalTimeAnalytics = buildRetrievalTimeAnalytics(
      completedRetrievalSessions,
      retrievalRequestCreatedAtBySession,
      kolkataTodayStart
    );

    // 1. All sessions created today with vehicle info
    let sessionQuery = supabase
      .from("parking_sessions")
      .select(`
        id,
        ticket_code,
        parking_type,
        status,
        parking_slot,
        checked_in_at,
        parked_at,
        completed_at,
        vehicle:vehicles (
          id,
          license_plate,
          make,
          model,
          color
        )
      `)
      .gte("checked_in_at", startISO)
      .order("checked_in_at", { ascending: false });

    sessionQuery = applyScopedSessionFilter(sessionQuery, scope);

    const { data: sessions, error: sessionsError } = await sessionQuery;
    if (sessionsError) throw sessionsError;

    // Last 7 days sessions for Weekly Trend
    let weeklyQuery = supabase
      .from("parking_sessions")
      .select("id, checked_in_at")
      .gte("checked_in_at", past7DaysISO)
      .order("checked_in_at", { ascending: false });
    weeklyQuery = applyScopedSessionFilter(weeklyQuery, scope);
    const { data: weeklySessions, error: weeklyError } = await weeklyQuery;
    if (weeklyError) throw weeklyError;

    // 2. Hourly trend (8 AM – 10 PM buckets for Today) in Asia/Kolkata
    const hourlyTrend = [];
    for (let h = 8; h <= 22; h += 2) {
      const label =
        h === 12
          ? "12 PM"
          : h < 12
          ? `${h} AM`
          : `${h - 12} PM`;

      const count = (sessions || []).filter((s) => {
        if (!s.checked_in_at) return false;
        const d = new Date(s.checked_in_at);
        const kolkataHourStr = new Intl.DateTimeFormat("en-US", {
          hour: "numeric",
          hour12: false,
          timeZone: "Asia/Kolkata"
        }).format(d);
        const hour = parseInt(kolkataHourStr, 10);
        return hour >= h && hour < h + 2;
      }).length;

      hourlyTrend.push({ time: label, value: count });
    }

    // Weekly trend (last 7 days by day name: Mon, Tue, etc.) in Asia/Kolkata
    const weeklyTrend = [];
    for (let i = 6; i >= 0; i--) {
      const targetDate = new Date(kolkataTodayStart);
      targetDate.setDate(targetDate.getDate() - i);
      const targetDateKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(targetDate);
      const dayName = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Kolkata" }).format(targetDate);

      const count = (weeklySessions || []).filter((s) => {
        if (!s.checked_in_at) return false;
        const sKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(s.checked_in_at));
        return sKey === targetDateKey;
      }).length;

      weeklyTrend.push({ time: dayName, value: count });
    }

    // 3. Vehicle categorization helper based on make and model
    const categorizeVehicle = (make = "", model = "") => {
      const text = `${make || ""} ${model || ""}`.toLowerCase().trim();

      const SUV_KEYWORDS = [
        "suv", "fortunar", "fortuner", "thar", "scorpio", "creta",
        "seltos", "brezza", "safari", "harrier", "nexon", "xuv",
        "innova", "ertiga", "compass", "defender", "duster",
        "tiago", "punch", "venue", "sonet", "hector", "taigun",
        "kushaq", "vitara", "hyryder", "tucson", "evoque"
      ];
      const LUXURY_KEYWORDS = [
        "bmw", "mercedes", "audi", "jaguar", "land rover",
        "range rover", "porsche", "lexus", "volvo", "bentley",
        "rolls", "rolls-royce", "maybach", "mini"
      ];
      const SPORTS_KEYWORDS = [
        "ferrari", "lamborghini", "sports", "mustang", "gt",
        "maserati", "mclaren", "bugatti", "supra", "corvette"
      ];
      const SEDAN_KEYWORDS = [
        "sedan", "city", "verna", "civic", "accord", "camry",
        "corolla", "octavia", "superb", "slavia", "virtus",
        "dzire", "amaze", "ciaz", "etios", "aura", "tigor", "passat"
      ];

      if (SPORTS_KEYWORDS.some((kw) => text.includes(kw))) return "Sports";
      if (LUXURY_KEYWORDS.some((kw) => text.includes(kw))) return "Luxury";
      if (SUV_KEYWORDS.some((kw) => text.includes(kw))) return "SUV";
      if (SEDAN_KEYWORDS.some((kw) => text.includes(kw))) return "Sedan";

      return "Others";
    };

    // Query sessions for vehicle categorization
    let allSessionsQuery = supabase
      .from("parking_sessions")
      .select("vehicle:vehicles ( make, model ), parking_slot")
      .order("checked_in_at", { ascending: false })
      .limit(500);

    allSessionsQuery = applyScopedSessionFilter(allSessionsQuery, scope);

    const { data: allSessions } = await allSessionsQuery;

    const categoryCounts = { Sedan: 0, SUV: 0, Luxury: 0, Sports: 0, Others: 0 };
    let totalCategorized = 0;

    (allSessions || []).forEach((s) => {
      if (s.vehicle) {
        const cat = categorizeVehicle(s.vehicle.make, s.vehicle.model);
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
        totalCategorized++;
      }
    });

    const COLORS = {
      Sedan: "#42235e",
      SUV: "#6c349c",
      Luxury: "#bc9b6a",
      Sports: "#8e5ab5",
      Others: "#240f35",
    };

    const vehicleTypes = Object.entries(categoryCounts).map(([label, count]) => ({
      label,
      count,
      percentage: totalCategorized > 0 ? Math.round((count / totalCategorized) * 100) : 0,
      color: COLORS[label],
    }));

    // 4. Recent activity (last 10 sessions)
    let recentQuery = supabase
      .from("parking_sessions")
      .select(`
        id,
        ticket_code,
        parking_type,
        status,
        parking_slot,
        checked_in_at,
        completed_at,
        vehicle:vehicles (
          id,
          license_plate,
          make,
          model,
          color
        )
      `)
      .order("checked_in_at", { ascending: false })
      .limit(10);

    recentQuery = applyScopedSessionFilter(recentQuery, scope);

    const { data: recentSessions, error: recentError } = await recentQuery;
    if (recentError) throw recentError;

    const recentActivity = (recentSessions || []).map((s) => {
      const isCheckout = ["returned_completed", "ready_for_pickup"].includes(s.status);
      const eventTime = isCheckout && s.completed_at ? s.completed_at : s.checked_in_at;
      const d = eventTime ? new Date(eventTime) : new Date();
      const timeStr = d.toLocaleTimeString("en-IN", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      });

      const typeLabel = categorizeVehicle(s.vehicle?.make, s.vehicle?.model);

      let action = "Check In";
      let status = "Parked";
      let statusClass = "status-parked";

      if (s.status === "returned_completed") {
        action = "Check Out";
        status = "Departed";
        statusClass = "status-departed";
      } else if (s.status === "ready_for_pickup") {
        action = "Retrieval";
        status = "Ready";
        statusClass = "status-ready";
      } else if (s.status === "retrieval_requested" || s.status === "retrieving") {
        action = "Retrieval";
        status = "Retrieving";
        statusClass = "status-retrieval";
      } else if (s.status === "checked_in") {
        action = "Check In";
        status = "Received";
        statusClass = "status-checked-in";
      }

      return {
        id: s.id,
        time: timeStr,
        vehicleNo: s.vehicle?.license_plate || s.ticket_code || "—",
        type: typeLabel,
        action,
        status,
        statusClass,
      };
    });

    // 5. Today's checkout count
    const todayCheckouts = (sessions || []).filter(
      (s) => s.status === "returned_completed"
    ).length;

    // 6. Active sessions count
    let activeQuery = supabase
      .from("parking_sessions")
      .select("*", { count: "exact", head: true })
      .in("status", ACTIVE_SESSION_STATUSES);

    activeQuery = applyScopedSessionFilter(activeQuery, scope);

    const { count: activeParkingSessions, error: activeErr } = await activeQuery;
    if (activeErr) throw activeErr;

    let parkedVehiclesQuery = supabase
      .from("parking_sessions")
      .select("id", { count: "exact", head: true })
      .eq("status", "parked");
    parkedVehiclesQuery = applyScopedSessionFilter(parkedVehiclesQuery, scope);
    const { count: parkedVehicleCount, error: parkedVehiclesError } = await parkedVehiclesQuery;
    if (parkedVehiclesError) throw parkedVehiclesError;

    // 7. Customer satisfaction
    let satisfaction = 4.8;
    try {
      if (!scope.isFiltered || scope.sessionIds.length > 0) {
        const { data: feedbackRows } = await supabase
          .from("feedback")
          .select("rating, parking_session_id")
          .not("rating", "is", null);

        const scopedFeedback = scope.isFiltered
          ? (feedbackRows || []).filter((r) => scope.sessionIdSet.has(r.parking_session_id))
          : (feedbackRows || []);

        if (scopedFeedback.length > 0) {
          const avg =
            scopedFeedback.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
            scopedFeedback.length;
          satisfaction = Math.round(avg * 10) / 10;
        } else if (scope.isFiltered) {
          satisfaction = 0;
        }
      } else {
        satisfaction = 0;
      }
    } catch {
      // ignore
    }

    // 8. Staff breakdown by role (exclude customer accounts; return 0s when branch has no staff)
    const staffBreakdown = { manager: 0, valet: 0, other: 0, total: 0 };
    try {
      if (!scope.isFiltered || (scope.staffUserIds && scope.staffUserIds.length > 0)) {
        let staffQuery = supabase
          .from("users")
          .select("role, is_active")
          .eq("is_active", true)
          .in("role", STAFF_ROLES);
        if (scope.isFiltered) {
          staffQuery = staffQuery.in("id", scope.staffUserIds);
        }
        const { data: staffRows } = await staffQuery;
        if (staffRows) {
          staffRows.forEach((u) => {
            const r = (u.role === "manager" || u.role === "parking_admin")
              ? "manager"
              : u.role === "valet"
              ? "valet"
              : "other";
            staffBreakdown[r] = (staffBreakdown[r] || 0) + 1;
            staffBreakdown.total++;
          });
        }
      }
    } catch { /* ignore */ }

    // 9. Incident breakdown by type + 4-week trend
    let incidentBreakdown = [];
    let incidentTrend = [];
    let incidentSeries = [];
    try {
      let incRows = [];
      if (!scope.isFiltered || (scope.sessionIds && scope.sessionIds.length > 0)) {
        const { data: rawIncRows } = await supabase
          .from("incidents")
          .select("incident_type, status, created_at, resolved_at, parking_session_id");
        incRows = scope.isFiltered
          ? (rawIncRows || []).filter((i) => scope.sessionIdSet.has(i.parking_session_id))
          : (rawIncRows || []);
      }
      if (Array.isArray(incRows)) {
        const byType = {};
        incRows.forEach((i) => { const t = i.incident_type || "other"; byType[t] = (byType[t] || 0) + 1; });
        incidentBreakdown = Object.entries(byType).map(([type, count]) => ({ type, count }));
        const now = new Date();
        now.setHours(23, 59, 59, 999);
        for (let weekIndex = 3; weekIndex >= 0; weekIndex--) {
          const weekEnd = new Date(now);
          weekEnd.setDate(now.getDate() - (weekIndex * 7));
          const weekStart = new Date(weekEnd);
          weekStart.setDate(weekEnd.getDate() - 6);
          weekStart.setHours(0, 0, 0, 0);
          const count = incRows.filter((incident) => {
            if (!incident.created_at) return false;
            const incidentDate = new Date(incident.created_at);
            return incidentDate >= weekStart && incidentDate <= weekEnd;
          }).length;
          incidentTrend.push({ week: `Week ${4 - weekIndex}`, count });

          const openCount = incRows.filter((incident) => {
            if (!["open", "in_review"].includes(String(incident.status || "").toLowerCase()) || !incident.created_at) return false;
            const incidentDate = new Date(incident.created_at);
            return incidentDate >= weekStart && incidentDate <= weekEnd;
          }).length;
          const resolvedCount = incRows.filter((incident) => {
            if (!["resolved", "closed"].includes(String(incident.status || "").toLowerCase()) || !incident.resolved_at) return false;
            const resolvedDate = new Date(incident.resolved_at);
            return resolvedDate >= weekStart && resolvedDate <= weekEnd;
          }).length;
          incidentSeries.push({
            week: `Week ${4 - weekIndex}`,
            openCount,
            resolvedCount,
          });
        }
      }
    } catch { /* ignore */ }

    return res.status(200).json({
      success: true,
      analytics: {
        totalVehiclesToday: (sessions || []).length,
        totalVehiclesAllTime: totalCategorized,
        activeParkingSessions: activeParkingSessions || 0,
        parkedVehicleCount: parkedVehicleCount || 0,
        todayCheckouts,
        satisfaction,
        hourlyTrend,
        weeklyTrend,
        ...retrievalTimeAnalytics,
        vehicleTypes,
        recentActivity,
        hotelId: hotelId || "all",
        staffBreakdown,
        incidentBreakdown,
        incidentTrend,
        incidentSeries,
      },
    });
  } catch (error) {
    console.error("Dashboard analytics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard analytics.",
    });
  }
};

module.exports = {
  getDashboardStats,
  getDashboardAnalytics,
  getRevenuePerformance,
};
