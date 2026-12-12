import type { RunSnapshot } from "../domain/snapshot.ts";

type Pusher = (snapshot: RunSnapshot) => Promise<unknown>;

let pusher: Pusher | null = null;
let tail: Promise<void> = Promise.resolve();

export function pushConvex(snapshot: RunSnapshot): Promise<boolean> {
  const run = tail.then(() => pushOne(snapshot));
  tail = run.then(
    () => {},
    () => {},
  );
  return run;
}

async function pushOne(snapshot: RunSnapshot): Promise<boolean> {
  const url = process.env.CONVEX_URL;
  if (!url) return false;
  try {
    if (!pusher) {
      const { ConvexHttpClient } = await import("convex/browser");
      const { api } = await import("../../convex/_generated/api");
      const client = new ConvexHttpClient(url);
      pusher = (next) => client.mutation(api.factory.upsert, next);
    }
    const push = pusher(snapshot);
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
