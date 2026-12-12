import index from "./index.html";
import type { ServerWebSocket } from "bun";
import { liveSwarm } from "./src/factory/live.ts";
import { pushConvex } from "./src/publish/convex.ts";
import type { RunSnapshot } from "./src/domain/snapshot.ts";

const port = Number(process.env.PORT ?? 8787);
let latest: RunSnapshot | null = null;
let inflight = false;
const sockets = new Set<ServerWebSocket<unknown>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function broadcast(snapshot: RunSnapshot): void {
  latest = snapshot;
  const payload = JSON.stringify(snapshot);
  for (const socket of sockets) socket.send(payload);
}

async function publish(snapshot: RunSnapshot): Promise<void> {
  broadcast(snapshot);
  await pushConvex(snapshot);
}

async function convexUp(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(500) });
    return response.status < 500;
  } catch {
    return false;
  }
}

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
  console.error("Convex did not answer. The floor still runs on this process.");
}

await ensureConvex();

Bun.serve({
  port,
  routes: {
    "/": index,
    "/check": index,
    "/api/config": {
      GET: () => Response.json({ convexUrl: process.env.CONVEX_URL ?? "" }),
    },
    "/api/snapshot": {
      GET: () => Response.json(latest),
    },
    "/api/run": {
      POST: async (req) => {
        if (inflight) return new Response("A swarm is already on the floor.", { status: 409 });
        let body: unknown = null;
        try {
          body = await req.json();
        } catch {
          body = null;
        }
        const prompt = isRecord(body) && typeof body.prompt === "string" ? body.prompt.trim() : "";
        if (!prompt) return new Response("Add a prompt.", { status: 400 });
        inflight = true;
        void liveSwarm(prompt, publish, { paceMs: 280, limit: 2, artifacts: true }).finally(() => {
          inflight = false;
        });
        return Response.json({ ok: true });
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
      if (latest) socket.send(JSON.stringify(latest));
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

console.log(`TouchGrass floor http://127.0.0.1:${port}`);
