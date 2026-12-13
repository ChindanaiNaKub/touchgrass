import {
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
  actorId,
  type Session,
} from "./src/domain/index.ts";

const port = Number(process.env.PORT ?? 8787);

/** One session for the process. PR-3 adds a watcher feed. */
let session: Session = emptySession();

const usage = [
  "TouchGrass session.",
  "GET  /api/session?since=&limit=&actorId=",
  "GET  /api/snapshot?actorId=",
  "POST /api/register_machine { id, config }",
  "POST /api/create_actor     { machineId, id?, input? }",
  "POST /api/send             { actorId, event }",
].join("\n");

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

Bun.serve({
  port,
  routes: {
    "/": {
      GET: () => new Response(usage, { headers: { "content-type": "text/plain; charset=utf-8" } }),
    },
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
        session = result.value.session;
        return Response.json({ machine: result.value.machine });
      },
    },
    "/api/create_actor": {
      POST: async (req) => {
        const input = parseCreateActorInput(await body(req));
        if (!input.ok) return failed(input.error);
        const result = createActor(session, input.value);
        if (!result.ok) return failed(result.error);
        session = result.value.session;
        return Response.json({ actor: result.value.actor });
      },
    },
    "/api/send": {
      POST: async (req) => {
        const input = parseSendInput(await body(req));
        if (!input.ok) return failed(input.error);
        const result = send(session, input.value.actorId, input.value.event);
        if (!result.ok) return failed(result.error);
        session = result.value.session;
        return Response.json({ snapshot: result.value.snapshot });
      },
    },
  },
});

console.log(`TouchGrass session on http://127.0.0.1:${port}`);
