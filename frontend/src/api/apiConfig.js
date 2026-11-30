const configuredApiUrl = String(import.meta.env.VITE_API_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const getApiBaseUrl = () => {
  if (!import.meta.env.PROD) return configuredApiUrl;

  if (!configuredApiUrl) {
    throw new Error("Production API is not configured. Set VITE_API_URL in Vercel.");
  }

  let parsed;
  try {
    parsed = new URL(configuredApiUrl);
  } catch {
    throw new Error("VITE_API_URL must be an absolute HTTPS backend URL in production.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("VITE_API_URL must use HTTPS in production.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/.test(host)
  ) {
    throw new Error("Production VITE_API_URL cannot point to localhost.");
  }

  return configuredApiUrl;
};

