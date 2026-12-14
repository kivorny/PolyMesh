import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/server";
import { createPolyMeshServer } from "./server.js";

type JsonRpcMessage = {
  id?: number;
  result?: {
    tools?: Array<{ name: string }>;
    content?: Array<{ text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: { message?: string };
};

function startServer(filePath: string): {
  child: ChildProcessWithoutNullStreams;
  request: (id: number, method: string, params?: Record<string, unknown>) => Promise<JsonRpcMessage>;
} {
  const environment: NodeJS.ProcessEnv = { ...process.env, POLYMESH_DATA_FILE: filePath };
  delete environment.VITE_SUPABASE_URL;
  delete environment.VITE_SUPABASE_PUBLISHABLE_KEY;
  delete environment.POLYMESH_SUPABASE_ACCESS_TOKEN;

  const child = spawn(process.execPath, ["--import", "tsx", "mcp/server.ts"], {
    cwd: process.cwd(),
    env: environment,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map<number, (message: JsonRpcMessage) => void>();
  const request = (id: number, method: string, params: Record<string, unknown> = {}) => {
    const response = new Promise<JsonRpcMessage>((resolve, reject) => {
      pending.set(id, resolve);
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`MCP process exited before response (code ${code}).`)));
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return response;
  };

  lines.on("line", (line) => {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch (error) {
      child.kill();
      throw new Error(`MCP server wrote invalid JSON to stdout: ${line}`, { cause: error });
    }
    if (typeof message.id === "number") {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });

  return { child, request };
}

test("stdio server exposes validated tools and persists work across calls", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "polymesh-mcp-"));
  const { child, request } = startServer(join(directory, "projects.json"));
  context.after(async () => {
    child.kill();
    await rm(directory, { recursive: true, force: true });
  });

  const initialize = await request(1, "initialize", {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "polymesh-test", version: "1.0.0" },
  });
  assert.ok(initialize.result);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

  const list = await request(2, "tools/list");
  const names = new Set(list.result?.tools?.map((tool) => tool.name));
  assert.equal(names.size, 23);
  assert.ok(names.has("boolean_union"));
  assert.ok(names.has("create_material"));
  assert.ok(names.has("export_project"));

  const createProject = await request(3, "tools/call", {
    name: "create_project",
    arguments: { name: "MCP persistence test" },
  });
  const project = createProject.result?.structuredContent?.project;
  assert.ok(project && typeof project === "object" && "id" in project);
  const projectId = project.id;
  assert.equal(typeof projectId, "string");

  const createCube = await request(4, "tools/call", {
    name: "create_cube",
    arguments: { project_id: projectId, name: "Persistent cube" },
  });
  assert.equal(createCube.result?.isError, undefined);

  const listObjects = await request(5, "tools/call", {
    name: "list_objects",
    arguments: { project_id: projectId },
  });
  const content = listObjects.result?.structuredContent;
  assert.ok(content);
  assert.ok(Array.isArray(content.objects));
  assert.equal(content.objects.length, 1);
  assert.equal(content.objects[0].name, "Persistent cube");

  const invalidToolCall = await request(6, "tools/call", {
    name: "create_cube",
    arguments: { project_id: projectId, width: -1 },
  });
  assert.ok(invalidToolCall.error || invalidToolCall.result?.isError);

  child.stdin.end();
});

test("Supabase MCP storage rejects service-role JWTs", () => {
  const createToken = (role: string) => [
    Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"),
    Buffer.from(JSON.stringify({
      role,
      sub: "00000000-0000-4000-8000-000000000001",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })).toString("base64url"),
    "signature",
  ].join(".");
  const serviceRoleToken = createToken("service_role");

  assert.throws(
    () => createPolyMeshServer({
      VITE_SUPABASE_URL: "https://example.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      POLYMESH_SUPABASE_ACCESS_TOKEN: serviceRoleToken,
    }),
    /authenticated-user token, not an anonymous or service-role key/,
  );

  assert.throws(
    () => createPolyMeshServer({
      VITE_SUPABASE_URL: "https://example.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: serviceRoleToken,
      POLYMESH_SUPABASE_ACCESS_TOKEN: createToken("authenticated"),
    }),
    /VITE_SUPABASE_PUBLISHABLE_KEY must not be a service-role key/,
  );
});
