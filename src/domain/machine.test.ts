import { expect, test } from "bun:test";
import { edgesOf, sendSwarm, stageOf, startSwarm, swarmMachine } from "./machine.ts";
import type { Claim, SwarmEvent, WorkerSeed } from "./types.ts";

const workers: WorkerSeed[] = [
  { id: "implementation", angle: "implementation" },
  { id: "docs", angle: "docs" },
];

function start(skipScout = false) {
  return sendSwarm(startSwarm(), {
    type: "START",
    runId: "run-1",
    prompt: "check the coupon",
    skipScout,
    workers,
  });
}

const planted: Claim = {
  id: "c1",
  text: "100% off is already zero",
  evidence: "src/factory/cart.ts:1",
  status: "verified",
};

test("scout then workers, and a second start does nothing", () => {
  const scout = start(false);
  expect(stageOf(scout)).toBe("scout");
  expect(scout.context.prompt).toBe("check the coupon");
  const again = sendSwarm(scout, {
    type: "START",
    runId: "other",
    prompt: "nope",
    skipScout: true,
    workers: [],
  });
  expect(stageOf(again)).toBe("scout");
  expect(again.context.runId).toBe("run-1");
});

test("skip scout lands on the worker terrace", () => {
  expect(stageOf(start(true))).toBe("workers");
});

test("one rejected worker still lets the batch settle", () => {
  let snapshot = start(true);
  snapshot = sendSwarm(snapshot, { type: "WORKER_STARTED", id: "implementation" });
  snapshot = sendSwarm(snapshot, { type: "WORKER_STARTED", id: "docs" });
  snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id: "implementation", claims: [planted] });
  snapshot = sendSwarm(snapshot, { type: "WORKER_REJECTED", id: "docs", error: "docs worker stopped" });
  expect(snapshot.context.workers.map((worker) => worker.status)).toEqual(["fulfilled", "rejected"]);
  const early = sendSwarm(start(true), { type: "WORKERS_SETTLED" });
  expect(stageOf(early)).toBe("workers");
  snapshot = sendSwarm(snapshot, { type: "WORKERS_SETTLED" });
  expect(stageOf(snapshot)).toBe("synthesis");
});

test("worker notes stay unverified and a fulfill before start sticks", () => {
  let snapshot = start(true);
  snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id: "implementation", claims: [planted] });
  expect(snapshot.context.workers[0]?.status).toBe("queued");
  expect(snapshot.context.workers[0]?.claims).toEqual([]);
  snapshot = sendSwarm(snapshot, { type: "WORKER_STARTED", id: "implementation" });
  snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id: "implementation", claims: [planted] });
  expect(snapshot.context.workers[0]?.claims[0]?.status).toBe("unverified");
  snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id: "implementation", claims: [] });
  expect(snapshot.context.workers[0]?.claims).toHaveLength(1);
});

test("synthesis can open verification or finish, and drops unverified promotions", () => {
  let snapshot = start(true);
  for (const id of ["implementation", "docs"]) {
    snapshot = sendSwarm(snapshot, { type: "WORKER_STARTED", id });
    snapshot = sendSwarm(snapshot, { type: "WORKER_FULFILLED", id, claims: [] });
  }
  snapshot = sendSwarm(snapshot, { type: "WORKERS_SETTLED" });
  const risky: SwarmEvent = {
    type: "SYNTH_DONE",
    synthesis: "A full discount looks wrong.",
    promoted: [planted, { ...planted, id: "hidden", status: "unverified" }],
    hypotheses: [{ ...planted, id: "h1", status: "verified" }],
    needsVerification: true,
  };
  const verifying = sendSwarm(snapshot, risky);
  expect(stageOf(verifying)).toBe("verification");
  expect(verifying.context.promoted.map((claim) => claim.id)).toEqual(["c1"]);
  expect(verifying.context.hypotheses[0]?.status).toBe("hypothesis");
  const done = sendSwarm(verifying, {
    type: "VERIFY_DONE",
    hits: [
      {
        property: "coupon",
        status: "shrunk_failure",
        counterexample: "{\"percentOff\":100}",
        replay: "tpbt1_x",
        runs: 12,
        shrinkTrials: 4,
      },
    ],
  });
  expect(stageOf(done)).toBe("done");
  expect(done.context.verification[0]?.shrinkTrials).toBe(4);
  const quiet = sendSwarm(snapshot, { ...risky, needsVerification: false });
  expect(stageOf(quiet)).toBe("done");
});

test("scout failure and a later crash both stop on failed", () => {
  const failed = sendSwarm(start(false), { type: "SCOUT_FAILED", reason: "no files" });
  expect(stageOf(failed)).toBe("failed");
  expect(failed.context.failure).toBe("no files");
  const crashed = sendSwarm(start(true), { type: "FAIL", reason: "disk full" });
  expect(stageOf(crashed)).toBe("failed");
  expect(stageOf(sendSwarm(crashed, { type: "FAIL", reason: "again" }))).toBe("failed");
});

test("the graph is the machine, including the root failure edge", () => {
  const edges = edgesOf(swarmMachine);
  expect(edges).toContainEqual({ from: "idle", event: "START", to: "scout" });
  expect(edges).toContainEqual({ from: "idle", event: "START", to: "workers" });
  expect(edges).toContainEqual({ from: "synthesis", event: "SYNTH_DONE", to: "verification" });
  expect(edges).toContainEqual({ from: "synthesis", event: "SYNTH_DONE", to: "done" });
  expect(edges).toContainEqual({ from: "*", event: "FAIL", to: "failed" });
});
