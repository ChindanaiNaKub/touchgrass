import { expect, test } from "bun:test";
import { linesOf, swarmGraph, workerCounts, workerGraph } from "./liveView.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";

test("the swarm graph draws the start, verify, and fail arrows", () => {
  const { edges, nodes } = swarmGraph();
  expect(nodes.map((node) => node.id)).toEqual([
    "idle",
    "scout",
    "workers",
    "synthesis",
    "verification",
    "done",
    "failed",
  ]);
  expect(edges).toContainEqual({ from: "idle", event: "START", to: "scout" });
  expect(edges).toContainEqual({ from: "synthesis", event: "SYNTH_DONE", to: "verification" });
  expect(edges).toContainEqual({ from: "*", event: "FAIL", to: "failed" });
});

test("the worker graph draws start, fulfill, and reject", () => {
  const { edges } = workerGraph();
  expect(edges).toContainEqual({ from: "queued", event: "START", to: "running" });
  expect(edges).toContainEqual({ from: "running", event: "FULFILL", to: "fulfilled" });
  expect(edges).toContainEqual({ from: "running", event: "REJECT", to: "rejected" });
});

test("an idle run has no notes", () => {
  expect(linesOf(null)).toEqual([]);
  expect(linesOf(snap({ stage: "idle", workers: [] }))).toEqual([]);
});

test("a settled run lists scout, settled workers, the hypothesis, and the shrunk tear", () => {
  const lines = linesOf(
    snap({
      stage: "done",
      brief: "src/factory/cart.ts",
      workers: [
        { id: "implementation", angle: "implementation", status: "fulfilled", heldBack: 1, error: "" },
        { id: "tests", angle: "tests", status: "queued", heldBack: 0, error: "" },
        { id: "docs", angle: "docs", status: "rejected", heldBack: 0, error: "docs worker stopped" },
      ],
      synthesis: "A full discount still leaves a remainder, so Tear runs.",
      hypotheses: [
        {
          id: "full",
          text: "100% off still leaves a remainder",
          evidence: "quote(500¢, 100%) = 1",
          status: "hypothesis",
        },
      ],
      verification: [
        {
          property: "A coupon quote stays inside the subtotal",
          status: "shrunk_failure",
          counterexample: '{"unitCents":1}',
          replay: "tpbt1_test",
          runs: 12,
          shrinkTrials: 4,
        },
      ],
    }),
  );
  expect(lines.map((line) => line.title)).toEqual([
    "Scout",
    "implementation",
    "docs",
    "Synthesis",
    "100% off still leaves a remainder",
    "Tear",
  ]);
  expect(lines.map((line) => line.tone)).toEqual(["note", "note", "ruled-out", "note", "note", "fail"]);
  expect(lines[1]?.body).toBe("1 note held");
  expect(lines[2]?.body).toBe("docs worker stopped");
  expect(lines[5]?.body).toBe(
    'A coupon quote stays inside the subtotal\n{"unitCents":1}\n12 runs · 4 shrink trials · tpbt1_test',
  );
});

test("a failed scout with no brief is ruled out", () => {
  expect(linesOf(snap({ stage: "failed", brief: "", failure: "no files", workers: [] }))).toEqual([
    { id: "scout", voice: "scout", title: "Scout", body: "no files", tone: "ruled-out" },
  ]);
});

test("worker counts are the numbers on the worker machine", () => {
  expect(
    workerCounts(
      snap({
        workers: [
          { id: "implementation", angle: "implementation", status: "fulfilled", heldBack: 1, error: "" },
          { id: "tests", angle: "tests", status: "queued", heldBack: 0, error: "" },
          { id: "docs", angle: "docs", status: "rejected", heldBack: 0, error: "" },
        ],
      }),
    ),
  ).toEqual({ queued: 1, running: 0, fulfilled: 1, rejected: 1 });
});

function snap(patch: Partial<RunSnapshot>): RunSnapshot {
  return {
    runId: "run-1",
    prompt: "check the coupon",
    stage: "done",
    brief: "",
    workers: [],
    synthesis: "",
    promoted: [],
    hypotheses: [],
    verification: [],
    heldBack: 0,
    failure: "",
    trace: [],
    ...patch,
  };
}
