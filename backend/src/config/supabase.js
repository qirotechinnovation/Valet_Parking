const { createClient } = require("@supabase/supabase-js");
require("dotenv").config();

// The application runtime keeps the conventional SUPABASE_* names, while the
// database tooling uses NEW_SUPABASE_* for the selected destination project.
// Fall back to those destination credentials for local use when the runtime
// aliases have not been set in backend/.env.
const configuredSupabaseUrl = process.env.SUPABASE_URL || process.env.NEW_SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEW_SUPABASE_SERVICE_ROLE_KEY;

if (!configuredSupabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or NEW_SUPABASE_URL and NEW_SUPABASE_SERVICE_ROLE_KEY, in backend/.env."
  );
}

let supabaseUrl;
try {
  const parsedUrl = new URL(configuredSupabaseUrl);
  // The Supabase JS client needs the project root, not the PostgREST endpoint.
  if (/^\/rest\/v1\/?$/.test(parsedUrl.pathname)) {
    parsedUrl.pathname = "/";
    parsedUrl.search = "";
    parsedUrl.hash = "";
  }
  supabaseUrl = parsedUrl.toString();
} catch {
  throw new Error("The configured Supabase URL is invalid. Use the project URL, such as https://<project-ref>.supabase.co.");
}

const supabase = createClient(
  supabaseUrl,
  supabaseServiceRoleKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  }
);

/**
 * IMPORTANT: never call auth.signInWithPassword() on the client above.
 * Doing so stores the user's session inside it, so every later request is made
 * as that user (not the service role) and Row Level Security starts rejecting
 * storage uploads / inserts ("new row violates row-level security policy").
 * Logins use a throw-away client from createAuthClient() instead.
 */
const createAuthClient = () => {
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false
    }
  });
};

module.exports = supabase;
module.exports.createAuthClient = createAuthClient;
