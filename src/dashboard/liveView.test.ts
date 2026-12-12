import { expect, test } from "bun:test";
import { linesOf, swarmGraph, traceGraph, viewBoxOf, workerCounts, workerGraph, type Graph, type GraphNode, type TracedEdge } from "./liveView.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";

test("arrows stay inside the card and off the steps", () => {
  for (const graph of [swarmGraph(), workerGraph()]) {
    const card = viewBoxOf(graph);
    const obstacles = boxes(graph);
    const labels: Array<{ name: string; x: number; y: number; w: number; h: number }> = [];
    for (const edge of traceGraph(graph)) {
      for (const point of samples(edge)) {
        expect(inside(point, card), `${edge.label} leaves the card`).toBe(true);
        for (const obstacle of obstacles) {
          expect(covers(obstacle, point), `${edge.label} cuts through ${obstacle.id}`).toBe(false);
        }
      }
      const label = labelBox(edge);
      expect(inside({ x: label.x, y: label.y }, card), `${edge.label} text`).toBe(true);
      expect(inside({ x: label.x + label.w, y: label.y + label.h }, card), `${edge.label} text`).toBe(true);
      for (const obstacle of obstacles) {
        expect(overlaps(label, obstacle), `${edge.label} sits on ${obstacle.id}`).toBe(false);
      }
      labels.push({ name: edge.label, ...label });
    }
    for (const edge of traceGraph(graph)) {
      for (const point of samples(edge)) {
        for (const label of labels) {
          expect(covers(label, point), `${edge.label} runs through ${label.name}`).toBe(false);
        }
      }
    }
    for (let i = 0; i < labels.length; i += 1) {
      for (let j = i + 1; j < labels.length; j += 1) {
        const a = labels[i];
        const b = labels[j];
        if (!a || !b) continue;
        expect(overlaps(a, b), `${a.name} covers ${b.name}`).toBe(false);
      }
    }
  }
});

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

function samples(edge: TracedEdge): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  for (let step = 1; step < 12; step += 1) {
    const t = step / 12;
    const u = 1 - t;
    points.push({
      x: u * u * edge.start.x + 2 * u * t * edge.control.x + t * t * edge.end.x,
      y: u * u * edge.start.y + 2 * u * t * edge.control.y + t * t * edge.end.y,
    });
  }
  return points;
}

function boxes(graph: Graph): Array<{ id: string; x: number; y: number; w: number; h: number }> {
  const nodes = graph.anchor ? [...graph.nodes, graph.anchor] : graph.nodes;
  return nodes.map((node) => rectOf(node, graph.box));
}

function rectOf(node: GraphNode, fallback: { w: number; h: number }) {
  const w = node.box?.w ?? fallback.w;
  const h = node.box?.h ?? fallback.h;
  return { id: node.id, x: node.x - w / 2 + 2, y: node.y - h / 2 + 2, w: w - 4, h: h - 4 };
}

function labelBox(edge: TracedEdge) {
  const w = edge.label.length * 6.9;
  const h = 14;
  return { x: edge.text.x - w / 2, y: edge.text.y - h / 2, w, h };
}

function inside(point: { x: number; y: number }, card: { w: number; h: number }): boolean {
  return point.x > 6 && point.y > 6 && point.x < card.w - 6 && point.y < card.h - 6;
}

function covers(box: { x: number; y: number; w: number; h: number }, point: { x: number; y: number }): boolean {
  return point.x > box.x && point.x < box.x + box.w && point.y > box.y && point.y < box.y + box.h;
}

function overlaps(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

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
