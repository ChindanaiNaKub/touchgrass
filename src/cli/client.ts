import {
  runPathsAgainstSession,
  runPropertyAgainstSession,
} from "../test-model/session-run.ts";

export type ToolResult = { readonly ok: boolean; readonly body: unknown };

export type SessionClient = {
  registerMachine: (body: unknown) => Promise<ToolResult>;
  createActor: (body: unknown) => Promise<ToolResult>;
  send: (body: unknown) => Promise<ToolResult>;
  getSnapshot: (actorId: string) => Promise<ToolResult>;
  listActors: () => Promise<ToolResult>;
  getInspectEvents: (query: {
    since?: number;
    limit?: number;
    actorId?: string;
  }) => Promise<ToolResult>;
  getSession: () => Promise<ToolResult>;
  testPaths: (args: {
    machineId: string;
    sutModule: string;
    kind?: "shortest" | "simple";
  }) => Promise<ToolResult>;
  propertyTest: (args: {
    machineId: string;
    sutModule: string;
    numberOfRuns?: number;
    maxLength?: number;
    eventTypes?: string[];
    seed?: number;
  }) => Promise<ToolResult>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

/** HTTP client for the local session server. Same endpoints the MCP process uses. */
export function createSessionClient(baseUrl?: string): SessionClient {
  const base = (baseUrl ?? process.env.TOUCHGRASS_URL ?? "http://127.0.0.1:8787").replace(
    /\/$/,
    "",
  );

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

  const getSession = () => get("/api/session");

  return {
    registerMachine: (body) => post("/api/register_machine", body),
    createActor: (body) => post("/api/create_actor", body),
    send: (body) => post("/api/send", body),
    getSnapshot: (actorId) => get("/api/snapshot", { actorId }),
    listActors: async () => {
      const result = await getSession();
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
    getSession,
    testPaths: (args) =>
      runPathsAgainstSession(getSession, args, (body) => post("/api/record_test_run", body)),
    propertyTest: (args) =>
      runPropertyAgainstSession(getSession, args, (body) => post("/api/record_test_run", body)),
  };
}
