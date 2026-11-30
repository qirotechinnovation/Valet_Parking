const crypto = require("crypto");
const supabase = require("../config/supabase");

const TOKEN_TTL_DAYS = 30;
const TOKEN_PREFIX = "cp_";

const hashCustomerToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

/** Create a one-time-visible bearer link and persist only its SHA-256 hash. */
const issueCustomerToken = async ({ customerId, sessionId, expiresInDays = TOKEN_TTL_DAYS }) => {
  if (!customerId || !sessionId) {
    throw new Error("A customer and parking session are required to issue a portal link.");
  }

  const token = `${TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await supabase.from("customer_portal_tokens").insert({
    token_hash: hashCustomerToken(token),
    customer_id: customerId,
    parking_session_id: sessionId,
    expires_at: expiresAt
  });

  if (error) throw error;
  return token;
};

/** Validate token state in the database; revoked and expired links fail closed. */
const verifyCustomerToken = async (token) => {
  if (typeof token !== "string" || !token.startsWith(TOKEN_PREFIX) || token.length > 128) {
    return null;
  }

  const { data, error } = await supabase
    .from("customer_portal_tokens")
    .select("id, customer_id, parking_session_id, expires_at, revoked_at")
    .eq("token_hash", hashCustomerToken(token))
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    id: data.id,
    customerId: data.customer_id,
    sessionId: data.parking_session_id,
    expiresAt: data.expires_at
  };
};

const revokeCustomerPortalTokens = async ({ sessionId, customerId }) => {
  let query = supabase
    .from("customer_portal_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .is("revoked_at", null);

  if (sessionId) query = query.eq("parking_session_id", sessionId);
  if (customerId) query = query.eq("customer_id", customerId);
  if (!sessionId && !customerId) throw new Error("A customer or parking session is required to revoke portal links.");

  const { error } = await query;
  if (error) throw error;
};

module.exports = {
  TOKEN_PREFIX,
  issueCustomerToken,
  verifyCustomerToken,
  revokeCustomerPortalTokens
};
