import { createClient } from "@supabase/supabase-js";

// Production data access goes through the Express API. Keep the optional
// direct Realtime client local-only; production dashboards use API polling.
const supabaseUrl = import.meta.env.DEV
  ? import.meta.env.VITE_SUPABASE_URL || ""
  : "";

const supabaseAnonKey = import.meta.env.DEV
  ? import.meta.env.VITE_SUPABASE_ANON_KEY || ""
  : "";

export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;
