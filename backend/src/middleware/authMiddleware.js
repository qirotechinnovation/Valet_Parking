const supabase = require("../config/supabase");
const { normalizeRole } = require("./roleMiddleware");

const getInvalidTokenResponse = (token) => {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    const expectedUrl = process.env.SUPABASE_URL || process.env.NEW_SUPABASE_URL;
    const tokenHost = claims.iss ? new URL(claims.iss).host : null;
    const expectedHost = expectedUrl ? new URL(expectedUrl).host : null;

    if (tokenHost && expectedHost && tokenHost !== expectedHost) {
      return {
        code: "TOKEN_PROJECT_MISMATCH",
        message: "This session belongs to a different Supabase project. Please sign in again."
      };
    }

    if (Number.isFinite(claims.exp) && claims.exp * 1000 <= Date.now()) {
      return {
        code: "TOKEN_EXPIRED",
        message: "Your access token has expired. Refresh your session or sign in again."
      };
    }
  } catch {
    // The token is opaque/invalid; never log or return its contents.
  }

  return {
    code: "INVALID_TOKEN",
    message: "Invalid or expired token. Please sign in again."
  };
};

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token required."
      });
    }

    const token = authHeader.split(" ")[1];

    // Customer portal access token is issued after resolving the phone from
    // the public /customer-mobile/:phone link. It remains scoped to that one
    // customer; staff routes continue to require Supabase Auth.
    if (token.startsWith("cust_phone_")) {
      const customerId = token.slice("cust_phone_".length);
      if (!customerId) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired mobile session."
        });
      }

      const { data: customer, error: custErr } = await supabase
        .from("customers")
        .select("*")
        .eq("id", customerId)
        .maybeSingle();

      if (custErr || !customer) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found."
        });
      }

      req.customer = customer;
      req.user = {
        id: customer.id,
        name: customer.name || "Customer",
        email: customer.email || `${customer.phone}@guest.valet`,
        phone: customer.phone,
        role: "customer"
      };
      req.authUser = {
        id: customer.id,
        email: req.user.email
      };

      return next();
    }

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !authData.user) {
      return res.status(401).json({
        success: false,
        ...getInvalidTokenResponse(token)
      });
    }

    const { data: user, error: userError } = await supabase
      .from("users")
      .select("*")
      .eq("auth_user_id", authData.user.id)
      .single();

    if (userError || !user) {
      return res.status(401).json({
        success: false,
        message: "User not found."
      });
    }

    req.user = {
      ...user,
      role: normalizeRole(user.role)
    };
    req.authUser = authData.user;

    next();

  } catch (error) {
    console.error("Authentication error:", error);

    return res.status(500).json({
      success: false,
      message: "Authentication failed."
    });
  }
};

module.exports = authenticate;
