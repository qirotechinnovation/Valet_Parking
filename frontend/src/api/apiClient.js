import { getApiBaseUrl } from "./apiConfig";

let refreshPromise = null;
const REFRESH_LOCK_NAME = "valet-parking-auth-refresh";

const clearAuthSession = () => {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("user");
};

const refreshAccessToken = async (rejectedAccessToken) => {
  const refreshUnderLock = async () => {
    // Another tab may already have refreshed this session while this request
    // was returning 401. Reuse its newer pair instead of rotating the same
    // Supabase refresh token a second time.
    const currentAccessToken = localStorage.getItem("access_token");
    if (currentAccessToken && currentAccessToken !== rejectedAccessToken) {
      return true;
    }

    const refreshToken = localStorage.getItem("refresh_token");
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (
        response.ok && data.success &&
        data.session?.access_token && data.session?.refresh_token
      ) {
        // Save the rotated refresh token first while the cross-tab lock is held.
        localStorage.setItem("refresh_token", data.session.refresh_token);
        localStorage.setItem("access_token", data.session.access_token);
        return true;
      }

      // A tab without Web Locks support may have completed the rotation while
      // this request was in flight. Treat that as success if storage changed.
      const latestAccessToken = localStorage.getItem("access_token");
      const latestRefreshToken = localStorage.getItem("refresh_token");
      return Boolean(
        latestAccessToken && latestAccessToken !== rejectedAccessToken &&
        latestRefreshToken && latestRefreshToken !== refreshToken
      );
    } catch {
      return false;
    }
  };

  if (refreshPromise) return refreshPromise;

  const refreshTask = typeof navigator !== "undefined" && navigator.locks?.request
    ? navigator.locks.request(REFRESH_LOCK_NAME, refreshUnderLock)
    : refreshUnderLock();

  refreshPromise = Promise.resolve(refreshTask)
    .catch(() => false)
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
};

const redirectForExpiredSession = () => {
  const user = (() => {
    try { return JSON.parse(localStorage.getItem("user") || "null"); }
    catch { return null; }
  })();
  const loginPath = user?.role === "customer" ? "/customer-login" : "/login?reason=session-expired";
  clearAuthSession();
  window.location.assign(loginPath);
};

const parseResponse = async (response, options) => {
  const contentType = response.headers.get("content-type");

  if (
    options.responseType === "blob" ||
    contentType?.includes("application/pdf")
  ) {
    return response.blob();
  }

  if (contentType?.includes("application/json")) {
    return response.json();
  }

  const text = await response.text();
  return text ? { message: text } : {};
};

const apiClient = async (endpoint, options = {}, hasRetried = false) => {
  const token = localStorage.getItem("access_token");

  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(isFormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(
      `${getApiBaseUrl()}${endpoint}`,
      {
        ...options,
        headers,
      }
    );

    if (!response.ok) {
      let errorMessage = `Request failed with status ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.message || errorData.error || errorMessage;
      } catch {
        const errorText = await response.text();
        if (errorText) errorMessage = errorText;
      }

      if (response.status === 401 && !hasRetried) {
        const refreshed = await refreshAccessToken(token);

        if (refreshed) {
          return apiClient(endpoint, options, true);
        }

        redirectForExpiredSession();
        throw new Error("Your session expired. Please log in again.");
      }

      if (response.status === 401 && hasRetried) {
        redirectForExpiredSession();
        throw new Error("Your session expired. Please log in again.");
      }

      throw new Error(errorMessage);
    }

    return parseResponse(response, options);
  } catch (error) {
    if (error?.name !== "AbortError" && error?.message !== "Your session expired. Please log in again.") {
      console.error(`API Error [${endpoint}]:`, error);
    }

    throw error;
  }
};

export default apiClient;
export { clearAuthSession, refreshAccessToken };
