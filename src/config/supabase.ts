import { createClient } from "@supabase/supabase-js";

// Public values: the backend URL and publishable key are safe in browser code.
// Never put a service role key or database password here.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function rejectSecretKey(key: string): void {
  const parts = key.split(".");
  if (key.startsWith("sb_secret_")) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must not contain a Supabase secret key.");
  }
  if (parts.length !== 3) return;

  let claims: unknown;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
    claims = JSON.parse(new TextDecoder().decode(decoded));
  } catch (error) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY has an invalid JWT payload.", { cause: error });
  }
  if (claims && typeof claims === "object" && "role" in claims && claims.role === "service_role") {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must not contain a service-role key.");
  }
}

if (Boolean(supabaseUrl) !== Boolean(supabaseKey)) {
  throw new Error("Configure both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or leave both unset for local-only mode.");
}
if (supabaseKey) rejectSecretKey(supabaseKey);

export const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
  : null;
