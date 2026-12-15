import {
  runPathsAgainstSession,
  runPropertyAgainstSession,
} from "../test-model/session-run.ts";
import { handleMcp, type McpDeps, type ToolResult } from "./handle.ts";
import { encodeFrame, takeFrames } from "./protocol.ts";

const base = (process.env.TOUCHGRASS_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");

const down: ToolResult = {
  ok: false,
  body: { error: "The session server is not up. Start it with bun run dev." },
};

async function readResult(response: Response): Promise<ToolResult> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return down;
  }
  return { ok: response.ok, body };
}

async function post(path: string, body: unknown): Promise<ToolResult> {
  try {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return await readResult(response);
  } catch {
    return down;
  }
}

async function get(path: string, query: Record<string, string> = {}): Promise<ToolResult> {
  try {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== "") url.searchParams.set(key, value);
    }
    const response = await fetch(url);
    return await readResult(response);
  } catch {
    return down;
  }
}

const fetchSession = () => get("/api/session");

const deps: McpDeps = {
  registerMachine: (body) => post("/api/register_machine", body),
  createActor: (body) => post("/api/create_actor", body),
  send: (body) => post("/api/send", body),
  getSnapshot: (actorId) => get("/api/snapshot", { actorId }),
  listActors: async () => {
    const result = await get("/api/session");
    if (!result.ok || !isRecord(result.body) || !Array.isArray(result.body.actors)) {
      return result;
    }
    return { ok: true, body: { actors: result.body.actors } };
  },
  getInspectEvents: async (query) => {
    const params: Record<string, string> = {};
    if (query.since !== undefined) params.since = String(query.since);
    if (query.limit !== undefined) params.limit = String(query.limit);
    if (query.actorId !== undefined) params.actorId = query.actorId;
    const result = await get("/api/session", params);
    if (!result.ok || !isRecord(result.body) || !Array.isArray(result.body.events)) {
      return result;
    }
    return { ok: true, body: { events: result.body.events } };
  },
  testPaths: (args) =>
    runPathsAgainstSession(fetchSession, args, (body) => post("/api/record_test_run", body)),
  propertyTest: (args) =>
    runPropertyAgainstSession(fetchSession, args, (body) => post("/api/record_test_run", body)),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

if (import.meta.main) {
  let pending = new Uint8Array();
  let ndjson = false;
  for await (const chunk of Bun.stdin.stream()) {
    const next = new Uint8Array(pending.byteLength + chunk.byteLength);
    next.set(pending, 0);
    next.set(chunk, pending.byteLength);
    const taken = takeFrames(next);
    ndjson = ndjson || taken.ndjson;
    pending = new Uint8Array(taken.rest);
    for (const frame of taken.frames) {
      const response = await handleMcp(frame, deps);
      if (response) await Bun.write(Bun.stdout, encodeFrame(response, ndjson));
    }
  }
}
