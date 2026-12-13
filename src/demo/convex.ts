/**
 * Live check for Convex persistence.
 * Requires CONVEX_URL and a reachable Convex backend (bunx convex dev).
 *
 * 1. Push a session with one actor.
 * 2. Pull it back and assert the actor is still there.
 * 3. Time a 50-event hydrate (budget: 200 ms).
 */
import { actorId, machineId } from "../domain/ids.ts";
import type { MachineConfig } from "../domain/machine.ts";
import {
  createActor,
  emptySession,
  fromWire,
  listActors,
  registerMachine,
  send,
  toWire,
  type Session,
} from "../domain/session.ts";
import { pullConvex, pushConvex } from "../publish/convex.ts";

const toggle: MachineConfig = {
  id: "toggle",
  initial: "off",
  states: {
    off: { on: { TOGGLE: "on" } },
    on: { on: { TOGGLE: "off" } },
  },
};

function buildSession(events: number): Session {
  let session = emptySession();
  const registered = registerMachine(session, { id: machineId("toggle"), config: toggle });
  if (!registered.ok) throw new Error(registered.error.code);
  session = registered.value.session;
  const created = createActor(session, { id: actorId("lamp"), machineId: machineId("toggle") });
  if (!created.ok) throw new Error(created.error.code);
  session = created.value.session;
  for (let i = 0; i < events; i += 1) {
    const stepped = send(session, actorId("lamp"), { type: "TOGGLE" });
    if (!stepped.ok) throw new Error(stepped.error.code);
    session = stepped.value.session;
  }
  return session;
}

async function main(): Promise<void> {
  if (!process.env.CONVEX_URL) {
    console.error("CONVEX_URL is unset. Set it (Bun loads .env.local) and retry.");
    process.exit(1);
  }

  const session = buildSession(3);
  const pushed = await pushConvex(session);
  if (!pushed) {
    console.error("Convex push failed. Is `bunx convex dev` running?");
    process.exit(1);
  }

  const loaded = await pullConvex();
  if (!loaded) {
    console.error("Convex pull returned nothing.");
    process.exit(1);
  }
  const actors = listActors(loaded).map((actor) => actor.id);
  if (!actors.includes(actorId("lamp"))) {
    console.error(`Expected actor lamp after pull; got ${JSON.stringify(actors)}`);
    process.exit(1);
  }
  console.log("pull ok: lamp still present");

  const fat = toWire(buildSession(49));
  const started = performance.now();
  const hydrated = fromWire(fat);
  const ms = performance.now() - started;
  if (!hydrated.ok) {
    console.error(`hydrate failed: ${hydrated.error.code}`);
    process.exit(1);
  }
  if (ms >= 200) {
    console.error(`hydrate of 50-event session took ${ms.toFixed(1)} ms (budget 200 ms)`);
    process.exit(1);
  }
  console.log(`hydrate ok: ${ms.toFixed(1)} ms for ${fat.events.length} events`);
}

await main();
