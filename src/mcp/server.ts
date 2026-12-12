import { liveSwarm } from "../factory/live.ts";
import { pushConvex } from "../publish/convex.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";
import { handleMcp } from "./handle.ts";
import { encodeFrame, takeFrames } from "./protocol.ts";

let latest: RunSnapshot | null = null;

const deps = {
  start: async (prompt: string) => {
    const snapshot = await liveSwarm(
      prompt,
      async (next) => {
        await pushConvex(next);
      },
      { paceMs: 0, limit: 2, artifacts: true },
    );
    latest = snapshot;
    return snapshot;
  },
  latest: () => latest,
};

if (import.meta.main) {
  let pending = new Uint8Array();
  for await (const chunk of Bun.stdin.stream()) {
    const next = new Uint8Array(pending.byteLength + chunk.byteLength);
    next.set(pending, 0);
    next.set(chunk, pending.byteLength);
    const taken = takeFrames(next);
    pending = new Uint8Array(taken.rest);
    for (const frame of taken.frames) {
      const response = await handleMcp(frame, deps);
      if (response) await Bun.write(Bun.stdout, encodeFrame(response));
    }
  }
}
