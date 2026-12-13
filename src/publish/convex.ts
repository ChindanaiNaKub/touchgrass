import type { Session, SessionWire } from "../domain/session.ts";
import { fromWire, toWire } from "../domain/session.ts";
import { parseSessionWire } from "../domain/parse.ts";

type Pusher = (wire: SessionWire) => Promise<unknown>;

let pusher: Pusher | null = null;
let tail: Promise<void> = Promise.resolve();

/** Push the live Session when CONVEX_URL is set. Failures stay local. */
export function pushConvex(session: Session): Promise<boolean> {
  const run = tail.then(() => pushOne(session));
  tail = run.then(
    () => {},
    () => {},
  );
  return run;
}

/** Load the persisted Session, or null when Convex is unset or down. */
export async function pullConvex(): Promise<Session | null> {
  const url = process.env.CONVEX_URL;
  if (!url) return null;
  try {
    const { ConvexHttpClient } = await import("convex/browser");
    const { api } = await import("../../convex/_generated/api");
    const client = new ConvexHttpClient(url);
    const raw = await client.query(api.session.current, {});
    if (raw === null || raw === undefined) return null;
    const parsed = parseSessionWire(raw);
    if (!parsed.ok) {
      console.error(`Convex session wire rejected: ${parsed.error.path} ${parsed.error.message}`);
      return null;
    }
    const session = fromWire(parsed.value);
    if (!session.ok) {
      console.error(`Convex session hydrate failed: ${session.error.code}`);
      return null;
    }
    return session.value;
  } catch (err) {
    console.error(`Convex read failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function pushOne(session: Session): Promise<boolean> {
  const url = process.env.CONVEX_URL;
  if (!url) return false;
  try {
    if (!pusher) {
      const { ConvexHttpClient } = await import("convex/browser");
      const { api } = await import("../../convex/_generated/api");
      const client = new ConvexHttpClient(url);
      pusher = (wire) =>
        client.mutation(api.session.replace, {
          machines: [...wire.machines],
          actors: [...wire.actors],
          events: [...wire.events],
        });
    }
    const push = pusher(toWire(session));
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("timed out")), 4000);
    });
    await Promise.race([push, timeout]);
    return true;
  } catch (err) {
    pusher = null;
    console.error(`Convex push failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
