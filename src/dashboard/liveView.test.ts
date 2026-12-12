import { expect, test } from "bun:test";
import {
  boardOf,
  caseSentence,
  claimsOf,
  findingOf,
  runStatus,
  stepLabel,
  swarmGraph,
  lineIsAside,
  pathCaption,
  runHops,
  traceGraph,
  visibleEdgeKeys,
  viewBoxOf,
  workerCaption,
  workerCounts,
  workerGraph,
  type Graph,
  type GraphNode,
  type TracedEdge,
} from "./liveView.ts";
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

test("a finished run keeps the edges it took and names the path", () => {
  const trace = ["scout", "workers", "synthesis", "verification", "done"];
  const hops = runHops(trace, swarmGraph().edges);
  expect(hops.map((hop) => hop.key)).toEqual([
    "idle->scout:START",
    "scout->workers:SCOUT_DONE",
    "workers->synthesis:WORKERS_SETTLED",
    "synthesis->verification:SYNTH_DONE",
    "verification->done:VERIFY_DONE",
  ]);
  expect(pathCaption(trace, 1)).toBe(
    "Idle, then Scout, then Workers, then Synthesis, then Verify, then Done. 1 worker rejected.",
  );
  expect(visibleEdgeKeys(hops, null)).toEqual(hops.map((hop) => hop.key));
  expect(visibleEdgeKeys(hops, "idle")).toEqual([]);
  expect(visibleEdgeKeys(hops, "workers")).toEqual([
    "idle->scout:START",
    "scout->workers:SCOUT_DONE",
  ]);
});

test("skip scout and a stop use those edges", () => {
  expect(runHops(["workers", "synthesis", "done"], swarmGraph().edges).map((hop) => hop.key)).toEqual([
    "idle->workers:START",
    "workers->synthesis:WORKERS_SETTLED",
    "synthesis->done:SYNTH_DONE",
  ]);
  expect(runHops(["workers", "failed"], swarmGraph().edges).map((hop) => hop.key)).toEqual([
    "idle->workers:START",
    "*->failed:FAIL",
  ]);
  expect(runHops(["scout", "failed"], swarmGraph().edges).map((hop) => hop.key)).toEqual([
    "idle->scout:START",
    "scout->failed:SCOUT_FAILED",
  ]);
  expect(pathCaption([], 0)).toBe("");
});

test("replay puts the current step's lines in front", () => {
  const scout = { id: "scout", voice: "scout" as const, title: "Looked", body: "", tone: "note" as const };
  const worker = { id: "w", voice: "worker" as const, title: "Tests stopped", body: "", tone: "ruled-out" as const };
  expect(lineIsAside(scout, "workers")).toBe(true);
  expect(lineIsAside(worker, "workers")).toBe(false);
  expect(lineIsAside(scout, "done")).toBe(false);
  expect(lineIsAside(scout, null)).toBe(false);
  expect(lineIsAside(worker, "idle")).toBe(true);
});

test("the worker graph draws start, fulfill, and reject", () => {
  const { edges } = workerGraph();
  expect(edges).toContainEqual({ from: "queued", event: "START", to: "running" });
  expect(edges).toContainEqual({ from: "running", event: "FULFILL", to: "fulfilled" });
  expect(edges).toContainEqual({ from: "running", event: "REJECT", to: "rejected" });
});

test("an idle run has no claims and no conversation", () => {
  expect(boardOf(null)).toEqual([]);
  expect(claimsOf(null)).toEqual([]);
  expect(boardOf(snap({ stage: "idle", workers: [] }))).toEqual([]);
  expect(claimsOf(snap({ stage: "idle" }))).toEqual([]);
  expect(findingOf(null, "Check the coupon")).toEqual({
    headline: "Check the coupon",
    detail: "This checks the coupon already in this repo. The result stays on this screen.",
    proof: "",
    status: "idle",
  });
  expect(findingOf(snap({ stage: "idle", workers: [], prompt: "stored" }), "Check the coupon").headline).toBe(
    "Check the coupon",
  );
});

test("a settled run says what failed, who stopped, and what held", () => {
  const settled = snap({
    stage: "done",
    brief: "src/factory/cart.ts",
    workers: [
      { id: "implementation", angle: "implementation", status: "fulfilled", heldBack: 1, error: "" },
      { id: "tests", angle: "tests", status: "queued", heldBack: 0, error: "" },
      { id: "docs", angle: "docs", status: "rejected", heldBack: 0, error: "docs worker stopped" },
    ],
    synthesis: "An empty cart quotes 0. A full discount still leaves a remainder, so that claim gets proved.",
    promoted: [
      {
        id: "bound",
        text: "The quote stays inside the subtotal",
        evidence: "fast-check",
        status: "verified",
      },
    ],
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
        counterexample: '{"unitCents":1,"percentOff":100}',
        replay: "tpbt1_test",
        runs: 12,
        shrinkTrials: 4,
      },
    ],
  });
  const lines = boardOf(settled);
  expect(lines.map((line) => line.title)).toEqual([
    "Looked at the coupon",
    "Docs stopped",
    "An empty cart quotes 0. A full discount still leaves a remainder, so that claim gets proved.",
    "A 1 cent item at 100% off.",
  ]);
  expect(lines.map((line) => `${line.title}\n${line.body}`).join("\n")).not.toContain("Tear");
  expect(lines.map((line) => `${line.title}\n${line.body}`).join("\n")).not.toContain("1 note held");
  expect(lines.map((line) => line.tone)).toEqual(["note", "ruled-out", "note", "fail"]);
  expect(lines[0]?.body).toBe("src/factory/cart.ts");
  expect(lines[1]?.body).toBe("");
  expect(lines[3]?.body).toBe("");
  expect(claimsOf(settled)).toEqual([
    { id: "claim:bound", text: "The quote stays inside the subtotal", tone: "pass" },
    { id: "claim:full", text: "100% off still leaves a remainder", tone: "fail" },
  ]);
  expect(findingOf(settled, "Check the coupon")).toEqual({
    headline: "100% off still leaves a remainder",
    detail: "A 1 cent item at 100% off.",
    proof: "4 smaller cases",
    status: "found",
  });
});

test("a passed check names the property and leaves open claims open", () => {
  const passed = snap({
    stage: "done",
    brief: "src/factory/cart.ts",
    synthesis: "The quote stays inside the subtotal.",
    hypotheses: [{ id: "maybe", text: "Zero still pays", evidence: "", status: "hypothesis" }],
    verification: [
      {
        property: "A coupon quote stays inside the subtotal",
        status: "pass",
        counterexample: "",
        replay: "",
        runs: 20,
        shrinkTrials: 0,
      },
    ],
  });
  expect(findingOf(passed, "Check the coupon")).toEqual({
    headline: "The check passed",
    detail: "A coupon quote stays inside the subtotal",
    proof: "20 runs",
    status: "clear",
  });
  expect(boardOf(passed).find((line) => line.voice === "tear")).toEqual({
    id: "check:A coupon quote stays inside the subtotal",
    voice: "tear",
    title: "The check passed",
    body: "A coupon quote stays inside the subtotal",
    tone: "pass",
  });
  expect(claimsOf(passed)).toEqual([{ id: "claim:maybe", text: "Zero still pays", tone: "open" }]);
});

test("a failed scout with no brief is ruled out", () => {
  const failed = snap({ stage: "failed", brief: "", failure: "no files", workers: [] });
  expect(boardOf(failed)).toEqual([
    { id: "scout", voice: "scout", title: "Looked at the code", body: "no files", tone: "ruled-out" },
  ]);
  expect(findingOf(failed, "Check the coupon")).toEqual({
    headline: "This run stopped",
    detail: "no files",
    proof: "",
    status: "stopped",
  });
});

test("a failure after a brief is its own stopped line", () => {
  const stopped = snap({ stage: "failed", brief: "src/factory/cart.ts", failure: "disk full", workers: [] });
  expect(boardOf(stopped).at(-1)).toEqual({
    id: "failure",
    voice: "run",
    title: "Stopped",
    body: "disk full",
    tone: "ruled-out",
  });
});

test("a run in progress uses the step sentence", () => {
  expect(findingOf(snap({ stage: "workers" }), "Check the coupon")).toEqual({
    headline: "Check the coupon",
    detail: "Reading the coupon from five angles.",
    proof: "",
    status: "running",
  });
  expect(findingOf(snap({ stage: "scout" }), "Check the coupon").detail).toBe("Looking at the code.");
  expect(findingOf(snap({ stage: "synthesis" }), "Check the coupon").detail).toBe("Deciding which claims held.");
  expect(findingOf(snap({ stage: "verification" }), "Check the coupon").detail).toBe("Proving the risky claim.");
  expect(findingOf(snap({ stage: "done", synthesis: "" }), "Check the coupon").detail).toBe("Done.");
  expect(findingOf(snap({ stage: "done", synthesis: "Nothing risky." }), "Check the coupon").detail).toBe(
    "Nothing risky.",
  );
  expect(findingOf(snap({ stage: "failed", failure: "" }), "Check the coupon").detail).toBe("Stopped.");
});

test("a coupon case is a sentence and any other case stays quoted", () => {
  expect(caseSentence('{"unitCents":500,"percentOff":100}')).toBe("A 500 cent item at 100% off.");
  expect(caseSentence('{"unitCents":1}')).toBe('Smallest failing case: {"unitCents":1}');
  expect(caseSentence("")).toBe("");
  expect(findingOf(
    snap({
      stage: "done",
      hypotheses: [],
      verification: [
        {
          property: "bounds",
          status: "shrunk_failure",
          counterexample: "",
          replay: "",
          runs: 0,
          shrinkTrials: 0,
        },
      ],
    }),
    "Check the coupon",
  ).headline).toBe("A check failed");
});

test("the status line names the step in plain words", () => {
  expect(stepLabel("idle")).toBe("Ready");
  expect(stepLabel("scout")).toBe("Looking at the code");
  expect(stepLabel("workers")).toBe("Reading the coupon");
  expect(stepLabel("synthesis")).toBe("Deciding what held");
  expect(stepLabel("verification")).toBe("Proving it");
  expect(stepLabel("done")).toBe("Done");
  expect(stepLabel("failed")).toBe("Stopped");
  expect(stepLabel("mystery")).toBe("mystery");
});

test("the top bar names a settled issue and a live step", () => {
  expect(runStatus("idle", "Ready", 0)).toBe("Waiting");
  expect(runStatus("running", "Reading the coupon", 0)).toBe("Reading the coupon");
  expect(runStatus("found", "Done", 1)).toBe("Done · 1 issue found");
  expect(runStatus("found", "Done", 0)).toBe("Done · 1 issue found");
  expect(runStatus("found", "Done", 2)).toBe("Done · 2 issues found");
  expect(runStatus("clear", "Done", 0)).toBe("Done · check passed");
  expect(runStatus("stopped", "Stopped", 0)).toBe("Stopped");
});

test("worker counts read as one line on the swarm", () => {
  expect(workerCaption({ queued: 0, running: 0, fulfilled: 0, rejected: 0 })).toBe("Workers");
  expect(workerCaption({ queued: 1, running: 2, fulfilled: 4, rejected: 1 })).toBe(
    "Workers · 2 working · 1 waiting · 4 fulfilled · 1 rejected",
  );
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
