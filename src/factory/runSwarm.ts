import { angles, type Angle, type Claim, type WorkerReport, type WorkerSeed } from "../domain/types.ts";
import { sendSwarm, stageOf, startSwarm, type SwarmSnapshot } from "../domain/machine.ts";
import { mapPool } from "../domain/pool.ts";
import { toSnapshot, type RunSnapshot } from "../domain/snapshot.ts";
import type { SwarmEvent } from "../domain/types.ts";
import type { Synthesis } from "./crew.ts";
import type { VerificationHit } from "../domain/types.ts";

export type SwarmRun = {
  prompt: string;
  runId: string;
  limit: number;
  paceMs: number;
  skipScout: boolean;
  scout: () => Promise<string>;
  work: (angle: Angle, brief: string) => Promise<Claim[]>;
  synthesize: (reports: readonly WorkerReport[]) => Promise<Synthesis>;
  verify: () => Promise<VerificationHit[]> | VerificationHit[];
  publish: (snapshot: RunSnapshot) => Promise<void> | void;
  onRaw?: (angle: Angle, claims: readonly Claim[]) => Promise<void> | void;
};

export async function runSwarm(run: SwarmRun): Promise<RunSnapshot> {
  let snapshot: SwarmSnapshot = startSwarm();
  const trace: string[] = [];
  const seeds: WorkerSeed[] = angles.map((angle) => ({ id: angle, angle }));

  const send = (event: SwarmEvent) => {
    snapshot = sendSwarm(snapshot, event);
    trace.push(stageOf(snapshot));
    const published = toSnapshot(stageOf(snapshot), snapshot.context, [...trace]);
    void Promise.resolve(run.publish(published)).catch((err) => {
      console.error(`publish failed: ${messageOf(err)}`);
    });
  };

  try {
    await send({
      type: "START",
      runId: run.runId,
      prompt: run.prompt,
      skipScout: run.skipScout,
      workers: seeds,
    });

    if (!run.skipScout) {
      try {
        const brief = await run.scout();
        await send({ type: "SCOUT_DONE", brief });
      } catch (err) {
        await send({ type: "SCOUT_FAILED", reason: messageOf(err) });
        return toSnapshot(stageOf(snapshot), snapshot.context, trace);
      }
    }

    const brief = snapshot.context.brief;
    await mapPool(seeds, run.limit, async (seed) => {
      send({ type: "WORKER_STARTED", id: seed.id });
      if (run.paceMs > 0) await Bun.sleep(run.paceMs);
      try {
        const claims = await run.work(seed.angle, brief);
        await run.onRaw?.(seed.angle, claims);
        send({ type: "WORKER_FULFILLED", id: seed.id, claims });
      } catch (err) {
        send({ type: "WORKER_REJECTED", id: seed.id, error: messageOf(err) });
      }
    });

    await send({ type: "WORKERS_SETTLED" });
    const synth = await run.synthesize(snapshot.context.workers);
    await send({
      type: "SYNTH_DONE",
      synthesis: synth.synthesis,
      promoted: synth.promoted,
      hypotheses: synth.hypotheses,
      needsVerification: synth.needsVerification,
    });

    if (stageOf(snapshot) === "verification") {
      const hits = await run.verify();
      await send({ type: "VERIFY_DONE", hits });
    }

    return toSnapshot(stageOf(snapshot), snapshot.context, trace);
  } catch (err) {
    send({ type: "FAIL", reason: messageOf(err) });
    return toSnapshot(stageOf(snapshot), snapshot.context, trace);
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
