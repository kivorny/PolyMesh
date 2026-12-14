import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { JsonProjectRepository } from "../engine/project-store.js";
import { ProjectEngine } from "../engine/project-engine.js";
import { SupabaseProjectRepository } from "../engine/supabase-project-repository.js";
import type { ProjectRepository } from "../engine/repository.js";
import { registerPolyMeshTools } from "./tools.js";

function validateUserAccessToken(token: string): void {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("POLYMESH_SUPABASE_ACCESS_TOKEN must be a Supabase user access JWT.");
  }

  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch (error) {
    throw new Error("POLYMESH_SUPABASE_ACCESS_TOKEN has an invalid JWT payload.", { cause: error });
  }

  if (
    !claims
    || typeof claims !== "object"
    || !("role" in claims)
    || claims.role !== "authenticated"
    || !("sub" in claims)
    || typeof claims.sub !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub)
    || !("exp" in claims)
    || typeof claims.exp !== "number"
    || claims.exp <= Math.floor(Date.now() / 1000)
  ) {
    throw new Error("POLYMESH_SUPABASE_ACCESS_TOKEN must be an unexpired authenticated-user token, not an anonymous or service-role key.");
  }
}

function validatePublishableKey(key: string): void {
  if (key.startsWith("sb_secret_")) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must not be a Supabase secret key.");
  }
  const parts = key.split(".");
  if (parts.length !== 3) return;

  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch (error) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY has an invalid JWT payload.", { cause: error });
  }
  if (claims && typeof claims === "object" && "role" in claims && claims.role === "service_role") {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY must not be a service-role key.");
  }
}

export function createPolyMeshServer(environment: NodeJS.ProcessEnv = process.env): McpServer {
  const supabaseUrl = environment.VITE_SUPABASE_URL;
  const supabaseKey = environment.VITE_SUPABASE_PUBLISHABLE_KEY;
  const accessToken = environment.POLYMESH_SUPABASE_ACCESS_TOKEN;
  const configuredSupabase = [supabaseUrl, supabaseKey, accessToken].some(Boolean);

  let repository: ProjectRepository;
  if (configuredSupabase) {
    if (!supabaseUrl || !supabaseKey || !accessToken) {
      throw new Error(
        "Supabase MCP storage requires VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and POLYMESH_SUPABASE_ACCESS_TOKEN.",
      );
    }
    validateUserAccessToken(accessToken);
    validatePublishableKey(supabaseKey);

    const client = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    repository = new SupabaseProjectRepository(client);
  } else {
    const filePath = environment.POLYMESH_DATA_FILE
      || join(homedir(), ".polymesh", "projects.json");
    repository = new JsonProjectRepository(filePath);
  }

  const engine = new ProjectEngine(repository);
  const server = new McpServer(
    { name: "polymesh", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  registerPolyMeshTools(server, engine);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serveStdio(() => createPolyMeshServer(), {
    onerror: (error) => console.error("PolyMesh MCP transport failed.", error),
  });
}
