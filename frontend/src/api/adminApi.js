import apiClient from "./apiClient";

export const getDashboardStats = async (hotelId = "all", options = {}) => {
  const query = hotelId && hotelId !== "all" ? `?hotelId=${encodeURIComponent(hotelId)}` : "";
  return apiClient(`/api/admin/dashboard${query}`, options);
};

export const getDashboardAnalytics = async (hotelId = "all", options = {}) => {
  const query = hotelId && hotelId !== "all" ? `?hotelId=${encodeURIComponent(hotelId)}` : "";
  return apiClient(`/api/admin/dashboard-analytics${query}`, options);
};

export const getRevenuePerformance = async (days = 7, hotelId = "all", options = {}) => {
  const params = { days: String(days) };
  if (hotelId && hotelId !== "all") params.hotelId = hotelId;
  const query = new URLSearchParams(params).toString();
  return apiClient(`/api/admin/revenue-performance?${query}`, options);
};

export const getRevenue = async (days = 30, hotelId = "all", dateRange = {}, options = {}) => {
  const params = {
    tz_offset: String(-new Date().getTimezoneOffset()),
  };
  if (dateRange.fromDate && dateRange.toDate) {
    params.from_date = dateRange.fromDate;
    params.to_date = dateRange.toDate;
  } else {
    params.days = String(days);
  }
  if (hotelId && hotelId !== "all") params.hotelId = hotelId;
  const query = new URLSearchParams(params).toString();
  return apiClient(`/api/revenue?${query}`, options);
};

export const getAllStaff = async (params = {}, options = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiClient(`/api/users${query ? `?${query}` : ""}`, options);
};

export const getAdminReports = async (options = {}) => {
  return apiClient("/api/admin/reports", options);
};

export const getSystemReports = async (params = {}, options = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiClient(`/api/reports/system-reports${query ? `?${query}` : ""}`, options);
};