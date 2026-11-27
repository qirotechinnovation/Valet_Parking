// Manual WhatsApp draft (no API, no tokens).
// Builds a prefilled wa.me link; the valet reviews and presses Send in WhatsApp.

const DEFAULT_COUNTRY_CODE = "91";

export const getAppBaseUrl = () => {
  const configuredBase = String(import.meta.env?.VITE_APP_URL || "").trim();
  const currentOrigin =
    typeof window !== "undefined" ? window.location?.origin : "";
  const base = configuredBase || currentOrigin || "http://localhost:5173";
  const absoluteBase = /^[a-z][a-z\d+.-]*:\/\//i.test(base)
    ? base
    : `https://${base}`;

  try {
    return new URL(absoluteBase).toString().replace(/\/+$/, "");
  } catch {
    return currentOrigin || "http://localhost:5173";
  }
};

export const normalizePhone = (raw) => {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10) digits = DEFAULT_COUNTRY_CODE + digits;
  return digits;
};

/** Build a customer portal URL using a signed customer access token. */
export const buildCustomerDashboardLink = (phone, token) => {
  if (!token) return "";
  const raw = String(phone || "").trim();
  const digits = raw.replace(/\D/g, "");
  const base = getAppBaseUrl();
  const queryPhone = digits.length >= 10 ? digits.slice(-10) : digits;
  return queryPhone
    ? `${base}/customer-mobile/${queryPhone}?token=${encodeURIComponent(token)}`
    : "";
};

export const extractVehicle = (session = {}) => {
  if (Array.isArray(session?.vehicle)) return session.vehicle[0] || {};
  return session?.vehicle || {};
};

export const extractCustomer = (session = {}) => {
  if (Array.isArray(session?.customer)) return session.customer[0] || {};
  if (session?.customer && typeof session.customer === "object") return session.customer;

  const vehicle = extractVehicle(session);
  if (Array.isArray(vehicle?.customer)) return vehicle.customer[0] || {};
  if (vehicle?.customer && typeof vehicle.customer === "object") return vehicle.customer;

  return {};
};

export const getCustomerPhone = (session = {}) => {
  const customer = extractCustomer(session);
  const raw =
    customer?.phone ||
    session?.customer_phone ||
    session?.phone ||
    session?.customerPhone ||
    "";
  return String(raw || "").trim();
};

export const buildParkedMessage = (session = {}, portalToken = "") => {
  const vehicle = extractVehicle(session);
  const customer = extractCustomer(session);
  const plate = vehicle.license_plate || session.license_plate || "your vehicle";
  const slot = session.parking_slot || "-";
  const phone = getCustomerPhone(session);
  const dashboardLink = buildCustomerDashboardLink(phone, portalToken);

  const lines = [
    `Hello ${customer.name || "Customer"},`,
    "",
    `Your car ${plate} has been parked safely at slot ${slot}.`,
  ];
  if (session.ticket_code) lines.push(`Ticket: ${session.ticket_code}`);
  if (dashboardLink) {
    lines.push(`Customer Portal: ${dashboardLink}`);
  }
  lines.push(
    "",
    "Use the customer portal for vehicle retrieval and more information.",
    "* Valet Parking"
  );
  return lines.join("\n");
};

export const buildWhatsAppLink = (session, portalToken) => {
  const phone = normalizePhone(getCustomerPhone(session));
  const text = encodeURIComponent(buildParkedMessage(session, portalToken));
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
};

export const openWhatsAppDraft = (session) =>
  openWhatsAppMessage(session, buildParkedMessage);

// ---------- Check-in / Ticket WhatsApp Draft ----------
export const buildTicketMessage = (session = {}, portalToken = "") => {
  const vehicle = extractVehicle(session);
  const customer = extractCustomer(session);
  const plate = vehicle.license_plate || session.license_plate || "your vehicle";
  const phone = getCustomerPhone(session);
  const dashboardLink = buildCustomerDashboardLink(phone, portalToken);

  const lines = [
    `Hello ${customer.name || "Customer"},`,
    "",
    `Your car ${plate} has been checked in successfully.`,
  ];
  if (session.ticket_code) lines.push(`Ticket: ${session.ticket_code}`);
  if (dashboardLink) {
    lines.push(`Customer Portal: ${dashboardLink}`);
  }
  lines.push(
    "",
    "Use the customer portal for vehicle retrieval and more information.",
    "* Valet Parking"
  );
  return lines.join("\n");
};

const requestCustomerPortalToken = async (session) => {
  const sessionId = session?.session?.id || session?.session_id || session?.id;
  const accessToken = localStorage.getItem("access_token");
  if (!accessToken || !sessionId) {
    throw new Error("A secure customer portal link is not available for this parking session.");
  }
  const apiUrl = import.meta.env.VITE_API_URL || "";
  const response = await fetch(`${apiUrl}/api/auth/customer-portal-token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ session_id: sessionId })
  });
  const result = await response.json();
  if (!response.ok || !result.success || !result.token) {
    throw new Error(result.message || "Unable to create the customer portal link.");
  }
  return result.token;
};

const openWhatsAppMessage = async (session, messageBuilder) => {
  const popup = window.open("about:blank", "_blank");

  try {
    const portalToken = await requestCustomerPortalToken(session);
    const phone = normalizePhone(getCustomerPhone(session));
    const text = encodeURIComponent(messageBuilder(session, portalToken));
    const whatsappUrl = phone
      ? `https://wa.me/${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    if (popup) {
      popup.opener = null;
      popup.location.replace(whatsappUrl);
    } else {
      window.alert("Allow pop-ups to open the WhatsApp message.");
    }
  } catch (error) {
    popup?.close();
    window.alert(error.message || "Unable to open the WhatsApp message.");
  }
};

export const openTicketDraft = (session) =>
  openWhatsAppMessage(session, buildTicketMessage);

// ---------- WhatsApp-based retrieval ----------
// The business WhatsApp number customers message to ask for their car.
// Set VITE_WHATSAPP_NUMBER (e.g. 919876543210) in frontend/.env
export const BUSINESS_WHATSAPP = normalizePhone(import.meta.env.VITE_WHATSAPP_NUMBER);

export const buildRetrievalRequestText = (session = {}) => {
  const vehicle = extractVehicle(session);
  const plate = vehicle.license_plate || session?.license_plate || "";
  return `Please bring my car.\nTicket: ${session.ticket_code || "-"}${plate ? `\nCar: ${plate}` : ""}`;
};

/** Link the CUSTOMER taps: opens a chat to the business number with the request filled in. */
export const buildRetrievalRequestLink = (session) => {
  const text = encodeURIComponent(buildRetrievalRequestText(session));
  return BUSINESS_WHATSAPP
    ? `https://wa.me/${BUSINESS_WHATSAPP}?text=${text}`
    : `https://wa.me/?text=${text}`;
};

export const openRetrievalRequestOnWhatsApp = (session) => {
  window.open(buildRetrievalRequestLink(session), "_blank", "noopener,noreferrer");
};

/** Draft the VALET sends when the car is on its way / ready. */
export const buildReadyMessage = (session = {}, portalToken = "") => {
  const vehicle = extractVehicle(session);
  const customer = extractCustomer(session);
  const phone = getCustomerPhone(session);
  const dashboardLink = buildCustomerDashboardLink(phone, portalToken);

  const lines = [
    `Hello ${customer.name || "Customer"},`,
    "",
    `Your car ${vehicle.license_plate || ""} is ready for pickup at the valet point.`,
  ];
  if (session.ticket_code) lines.push(`Ticket: ${session.ticket_code}`);
  if (dashboardLink) lines.push(`Customer Portal: ${dashboardLink}`);
  lines.push(
    "",
    "* Valet Parking"
  );
  return lines.join("\n");
};

export const openReadyDraft = (session) =>
  openWhatsAppMessage(session, buildReadyMessage);
