const crypto = require("crypto");

const getSecret = () => {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_JWT_SECRET;
  if (!secret) throw new Error("Customer portal token signing secret is not configured.");
  return secret;
};

function generateCustomerToken(customer) {
  const payload = {
    customerId: customer.id,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000 // 30 days validity
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", getSecret()).update(body).digest("hex");
  return `cust_phone_${body}.${signature}`;
}

function verifyCustomerToken(token) {
  if (!token || typeof token !== "string" || !token.startsWith("cust_phone_")) {
    return null;
  }
  const raw = token.slice("cust_phone_".length);
  const dotIndex = raw.indexOf(".");
  if (dotIndex === -1) return null;

  const body = raw.slice(0, dotIndex);
  const signature = raw.slice(dotIndex + 1);
  if (!body || !signature) return null;

  let expectedSig;
  try {
    expectedSig = crypto.createHmac("sha256", getSecret()).update(body).digest("hex");
  } catch {
    return null;
  }
  const actual = Buffer.from(signature, "hex");
  const expected = Buffer.from(expectedSig, "hex");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

module.exports = {
  generateCustomerToken,
  verifyCustomerToken
};
