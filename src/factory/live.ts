import { angles } from "../domain/types.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";
import { runAngle, scoutRepo, synthesize } from "./crew.ts";
import { runSwarm } from "./runSwarm.ts";
import { verifyQuote } from "./verify.ts";
import { mkdir, rename } from "node:fs/promises";

export type LiveOptions = {
  runId?: string;
  limit?: number;
  paceMs?: number;
  artifacts?: boolean;
};

export async function liveSwarm(
  prompt: string,
  publish: (snapshot: RunSnapshot) => Promise<void> | void,
  options: LiveOptions = {},
): Promise<RunSnapshot> {
  const runId = options.runId ?? crypto.randomUUID();
  return runSwarm({
    prompt,
    runId,
    limit: options.limit ?? 2,
    paceMs: options.paceMs ?? 0,
    skipScout: false,
    scout: scoutRepo,
    work: (angle) => runAngle(angle),
    synthesize,
    verify: () => [verifyQuote()],
    onRaw: options.artifacts ? (angle, claims) => writeJson(`artifacts/${runId}/${angle}.json`, claims) : undefined,
    publish: async (snapshot) => {
      if (options.artifacts) await writeJson(`artifacts/${runId}/snapshot.json`, snapshot);
      await publish(snapshot);
    },
  });
}

export const workerCount = angles.length;

const writes = new Map<string, Promise<void>>();

async function writeJson(path: string, value: unknown): Promise<void> {
  const previous = writes.get(path) ?? Promise.resolve();
  const run = previous.then(() => writeOne(path, value));
  writes.set(
    path,
    run.then(
      () => {},
      () => {},
    ),
  );
  return run;
}

async function writeOne(path: string, value: unknown): Promise<void> {
  const slash = path.lastIndexOf("/");
  if (slash > 0) await mkdir(path.slice(0, slash), { recursive: true });
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  await Bun.write(tmp, JSON.stringify(value, null, 2));
  await rename(tmp, path);
}
