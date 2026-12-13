/**
 * Live check for PR-3: drive a three-step light over HTTP, then assert the
 * floor projection's active state matches the session snapshot.
 *
 * Expects `bun run dev` on TOUCHGRASS_URL (default http://127.0.0.1:8787).
 */
import { projectFloor } from "../dashboard/graph.ts";
import type { InspectEvent, LiveActor, MachineSummary } from "../domain/session.ts";

const base = process.env.TOUCHGRASS_URL ?? "http://127.0.0.1:8787";

const light = {
  id: "light",
  initial: "red",
  states: {
    red: { on: { NEXT: "yellow" } },
    yellow: { on: { NEXT: "green" } },
    green: { on: { NEXT: "red" } },
  },
};

async function post(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(`${path} failed: ${JSON.stringify(json)}`);
  return json;
}

async function getSession(): Promise<{
  machines: MachineSummary[];
  actors: LiveActor[];
  events: InspectEvent[];
}> {
  const response = await fetch(`${base}/api/session`);
  if (!response.ok) throw new Error(`session ${response.status}`);
  return (await response.json()) as {
    machines: MachineSummary[];
    actors: LiveActor[];
    events: InspectEvent[];
  };
}

const machine = (await post("/api/register_machine", {
  id: `light-${Date.now()}`,
  config: light,
})) as { machine: MachineSummary };

const created = (await post("/api/create_actor", {
  machineId: machine.machine.id,
  id: `demo-${Date.now()}`,
})) as { actor: LiveActor };

await post("/api/send", { actorId: created.actor.id, event: { type: "NEXT" } });
await post("/api/send", { actorId: created.actor.id, event: { type: "NEXT" } });
await post("/api/send", { actorId: created.actor.id, event: { type: "NEXT" } });

const session = await getSession();
const actor = session.actors.find((entry) => entry.id === created.actor.id);
if (!actor) throw new Error("actor missing from session");

const floor = projectFloor(session.machines, session.actors, session.events, actor.id);
const expected = String(actor.snapshot.value);
if (floor.activeState !== expected) {
  throw new Error(`floor activeState ${floor.activeState} !== snapshot ${expected}`);
}

const html = await fetch(`${base}/`).then((response) => response.text());
if (!html.includes("TouchGrass") || !html.includes('id="root"')) {
  throw new Error("floor HTML missing dashboard shell");
}

console.log(`ok: floor activeState=${floor.activeState} trail=${floor.trail.length}`);
