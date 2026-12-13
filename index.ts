import type { ServerWebSocket } from "bun";
import index from "./index.html";
import {
  actorId,
  createActor,
  emptySession,
  getInspectEvents,
  getSnapshot,
  listActors,
  listMachines,
  parseCreateActorInput,
  parseInspectQuery,
  parseRegisterMachineInput,
  parseSendInput,
  registerMachine,
  send,
  toWire,
  type Session,
} from "./src/domain/index.ts";
import { pullConvex, pushConvex } from "./src/publish/convex.ts";

const port = Number(process.env.PORT ?? 8787);

/** One session for the process. Floor clients subscribe over `/live`. */
let session: Session = emptySession();
const sockets = new Set<ServerWebSocket<unknown>>();

function failed(error: unknown): Response {
  return Response.json({ error }, { status: 400 });
}

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

/** searchParams are strings; parseInspectQuery wants whole numbers. */
function inspectParams(url: URL): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of url.searchParams) {
    if (key === "since" || key === "limit") {
      const n = Number(value);
      out[key] = Number.isInteger(n) ? n : value;
    } else {
      out[key] = value;
    }
  }
  return out;
}

function wireSession() {
  return toWire(session);
}

function publish(next: Session): void {
  session = next;
  const payload = JSON.stringify(wireSession());
  for (const socket of sockets) socket.send(payload);
  void pushConvex(next);
}

async function convexUp(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(500) });
    return response.status < 500;
  } catch {
    return false;
  }
}

/** Start a local Convex backend when CONVEX_URL is set but quiet. Optional. */
async function ensureConvex(): Promise<void> {
  const url = process.env.CONVEX_URL;
  if (!url) return;
  if (await convexUp(url)) return;
  Bun.spawn(["bunx", "convex", "dev", "--tail-logs", "disable"], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "inherit",
  });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await convexUp(url)) return;
    await Bun.sleep(250);
  }
  console.error("Convex did not answer. The session still runs in this process.");
}

async function boot(): Promise<void> {
  await ensureConvex();
  const loaded = await pullConvex();
  if (loaded) {
    session = loaded;
    console.log(
      `Loaded session from Convex (${listMachines(session).length} machines, ${listActors(session).length} actors).`,
    );
  }
}

await boot();

Bun.serve({
  port,
  routes: {
    "/": index,
    "/api/session": {
      GET: (req) => {
        const query = parseInspectQuery(inspectParams(new URL(req.url)));
        if (!query.ok) return failed(query.error);
        return Response.json({
          machines: listMachines(session),
          actors: listActors(session),
          events: getInspectEvents(session, query.value),
        });
      },
    },
    "/api/snapshot": {
      GET: (req) => {
        const raw = new URL(req.url).searchParams.get("actorId");
        if (typeof raw !== "string" || raw.trim().length === 0) {
          return failed({ code: "bad_input", path: "actorId", message: "expected a non-empty string" });
        }
        const result = getSnapshot(session, actorId(raw));
        if (!result.ok) return failed(result.error);
        return Response.json({ snapshot: result.value });
      },
    },
    "/api/register_machine": {
      POST: async (req) => {
        const input = parseRegisterMachineInput(await body(req));
        if (!input.ok) return failed(input.error);
        const result = registerMachine(session, input.value);
        if (!result.ok) return failed(result.error);
        publish(result.value.session);
        return Response.json({ machine: result.value.machine });
      },
    },
    "/api/create_actor": {
      POST: async (req) => {
        const input = parseCreateActorInput(await body(req));
        if (!input.ok) return failed(input.error);
        const result = createActor(session, input.value);
        if (!result.ok) return failed(result.error);
        publish(result.value.session);
        return Response.json({ actor: result.value.actor });
      },
    },
    "/api/send": {
      POST: async (req) => {
        const input = parseSendInput(await body(req));
        if (!input.ok) return failed(input.error);
        const result = send(session, input.value.actorId, input.value.event);
        if (!result.ok) return failed(result.error);
        publish(result.value.session);
        return Response.json({ snapshot: result.value.snapshot });
      },
    },
    "/live": {
      GET(req, server) {
        if (server.upgrade(req)) return undefined;
        return new Response("Expected a websocket.", { status: 400 });
      },
    },
  },
  websocket: {
    open(socket) {
      sockets.add(socket);
      socket.send(JSON.stringify(wireSession()));
    },
    message() {},
    close(socket) {
      sockets.delete(socket);
    },
  },
  development: {
    hmr: true,
    console: true,
  },
});

console.log(`TouchGrass floor on http://127.0.0.1:${port}`);
