import {
  createActor,
  emptySession,
  getInspectEvents,
  listActors,
  listMachines,
  parseCreateActorInput,
  parseInspectQuery,
  parseRegisterMachineInput,
  parseSendInput,
  registerMachine,
  send,
  type Session,
} from "./src/domain/index.ts";

const port = Number(process.env.PORT ?? 8787);

/** One session for the process. PR-1 keeps it here; PR-3 adds a watcher feed. */
let session: Session = emptySession();

const usage = [
  "TouchGrass session core.",
  "GET  /api/session?since=&limit=&actorId=",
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

Bun.serve({
  port,
  routes: {
    "/": {
      GET: () => new Response(usage, { headers: { "content-type": "text/plain; charset=utf-8" } }),
    },
    "/api/session": {
      GET: (req) => {
        const query = parseInspectQuery(Object.fromEntries(new URL(req.url).searchParams));
        if (!query.ok) return failed(query.error);
        return Response.json({
          machines: listMachines(session),
          actors: listActors(session),
          events: getInspectEvents(session, query.value),
        });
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
