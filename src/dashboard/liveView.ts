import { edgesOf, swarmMachine, workerMachine } from "../domain/machine.ts";
import type { PublicHit, RunSnapshot } from "../domain/snapshot.ts";

export type GraphEdge = { from: string; event: string; to: string };

export type StateKind = "wait" | "look" | "work" | "check" | "good" | "bad";

export type GraphNode = {
  id: string;
  x: number;
  y: number;
  kind: StateKind;
  box?: { w: number; h: number };
};

export type Graph = {
  viewBox: string;
  box: { w: number; h: number };
  nodes: GraphNode[];
  edges: GraphEdge[];
  anchor?: GraphNode;
};

export type EdgeTone = "forward" | "skip" | "stop";

export type TracedEdge = {
  event: string;
  label: string;
  tone: EdgeTone;
  d: string;
  start: { x: number; y: number };
  control: { x: number; y: number };
  end: { x: number; y: number };
  text: { x: number; y: number };
};

export type BoardLine = {
  id: string;
  voice: "scout" | "worker" | "synthesis" | "tear" | "run";
  title: string;
  body: string;
  tone: "note" | "ruled-out" | "fail" | "pass";
};

const workerStates = ["queued", "running", "fulfilled", "rejected"] as const;

export type WorkerCounts = Record<(typeof workerStates)[number], number>;

const stateNames: Record<string, string> = {
  idle: "Idle",
  scout: "Scout",
  workers: "Workers",
  synthesis: "Synthesis",
  verification: "Verify",
  done: "Done",
  failed: "Failed",
  queued: "Queued",
  running: "Running",
  fulfilled: "Fulfilled",
  rejected: "Rejected",
};

export function stateName(id: string): string {
  return stateNames[id] ?? id;
}

export function swarmGraph(): Graph {
  return {
    viewBox: "0 0 1080 320",
    box: { w: 136, h: 48 },
    nodes: [
      { id: "idle", x: 108, y: 128, kind: "wait" },
      { id: "scout", x: 322, y: 128, kind: "look" },
      { id: "workers", x: 548, y: 128, kind: "work" },
      { id: "synthesis", x: 778, y: 128, kind: "work" },
      { id: "verification", x: 990, y: 128, kind: "check" },
      { id: "done", x: 990, y: 252, kind: "good" },
      { id: "failed", x: 322, y: 252, kind: "bad" },
    ],
    anchor: { id: "any", x: 108, y: 252, kind: "wait", box: { w: 112, h: 36 } },
    edges: namedEdges(swarmMachine),
  };
}

export function workerGraph(): Graph {
  return {
    viewBox: "0 0 700 270",
    box: { w: 128, h: 52 },
    nodes: [
      { id: "queued", x: 110, y: 92, kind: "wait" },
      { id: "running", x: 320, y: 92, kind: "work" },
      { id: "fulfilled", x: 540, y: 92, kind: "good" },
      { id: "rejected", x: 320, y: 196, kind: "bad" },
    ],
    edges: namedEdges(workerMachine),
  };
}

type Side = "top" | "right" | "bottom" | "left";

type Route = { leave: Side; enter: Side; lift: number; label: string; tone: EdgeTone; text?: { x: number; y: number } };

const routes: Record<string, Route> = {
  "idle->scout:START": { leave: "right", enter: "left", lift: -32, label: "Start", tone: "forward" },
  "idle->workers:START": { leave: "top", enter: "top", lift: -86, label: "Skip scout", tone: "skip" },
  "scout->workers:SCOUT_DONE": { leave: "right", enter: "left", lift: -32, label: "Scout done", tone: "forward" },
  "workers->synthesis:WORKERS_SETTLED": { leave: "right", enter: "left", lift: -32, label: "Settled", tone: "forward" },
  "synthesis->verification:SYNTH_DONE": { leave: "right", enter: "left", lift: -32, label: "Check", tone: "forward" },
  "synthesis->done:SYNTH_DONE": {
    leave: "bottom",
    enter: "left",
    lift: 36,
    label: "Skip check",
    tone: "skip",
    text: { x: 742, y: 196 },
  },
  "verification->done:VERIFY_DONE": { leave: "bottom", enter: "top", lift: -64, label: "Checked", tone: "forward" },
  "scout->failed:SCOUT_FAILED": { leave: "bottom", enter: "top", lift: 56, label: "Scout failed", tone: "stop" },
  "*->failed:FAIL": { leave: "right", enter: "left", lift: -42, label: "Stop", tone: "stop" },
  "queued->running:START": { leave: "right", enter: "left", lift: -30, label: "Start", tone: "forward" },
  "running->fulfilled:FULFILL": { leave: "right", enter: "left", lift: -30, label: "Fulfilled", tone: "forward" },
  "running->rejected:REJECT": { leave: "bottom", enter: "top", lift: 52, label: "Rejected", tone: "stop" },
};

export function traceGraph(graph: Graph): TracedEdge[] {
  return graph.edges.map((edge) => traceEdge(graph, edge));
}

function traceEdge(graph: Graph, edge: GraphEdge): TracedEdge {
  const route = routes[`${edge.from}->${edge.to}:${edge.event}`] ?? {
    leave: "right" as const,
    enter: "left" as const,
    lift: -28,
    label: edge.event,
    tone: "forward" as const,
  };
  const from = nodeById(graph, edge.from);
  const to = nodeById(graph, edge.to);
  const start = place(from, route.leave, graph.box);
  const end = place(to, route.enter, graph.box);
  const control = bend(start, end, route.lift);
  const peak = {
    x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x,
    y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y,
  };
  const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
  const text = route.text ??
    (horizontal
      ? { x: peak.x, y: peak.y + Math.sign(route.lift || -1) * 20 }
      : { x: peak.x + Math.sign(route.lift || 1) * 62, y: peak.y });
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    event: edge.event,
    label: route.label,
    tone: route.tone,
    d: `M ${round(start.x)} ${round(start.y)} Q ${round(control.x)} ${round(control.y)} ${round(end.x)} ${round(end.y)}`,
    start,
    control,
    end,
    text,
  };
}

function nodeById(graph: Graph, id: string): GraphNode {
  if (id === "*") {
    if (!graph.anchor) throw new Error("missing any-step anchor");
    return graph.anchor;
  }
  const found = graph.nodes.find((node) => node.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
}

function place(node: GraphNode, side: Side, fallback: { w: number; h: number }): { x: number; y: number } {
  const w = (node.box?.w ?? fallback.w) / 2;
  const h = (node.box?.h ?? fallback.h) / 2;
  if (side === "top") return { x: node.x, y: node.y - h };
  if (side === "bottom") return { x: node.x, y: node.y + h };
  if (side === "left") return { x: node.x - w, y: node.y };
  return { x: node.x + w, y: node.y };
}

function bend(start: { x: number; y: number }, end: { x: number; y: number }, lift: number): { x: number; y: number } {
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;
  if (Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)) return { x, y: y + lift };
  return { x: x + lift, y };
}

export function viewBoxOf(graph: Graph): { w: number; h: number } {
  const parts = graph.viewBox.split(" ").map(Number);
  return { w: parts[2] ?? 0, h: parts[3] ?? 0 };
}

export function workerCounts(snap: RunSnapshot | null): WorkerCounts {
  const counts: WorkerCounts = { queued: 0, running: 0, fulfilled: 0, rejected: 0 };
  if (!snap) return counts;
  for (const worker of snap.workers) {
    if (worker.status === "queued" || worker.status === "running" || worker.status === "fulfilled" || worker.status === "rejected") {
      counts[worker.status] += 1;
    }
  }
  return counts;
}

export function linesOf(snap: RunSnapshot | null): BoardLine[] {
  if (!snap || (snap.stage === "idle" && snap.workers.length === 0)) return [];
  const lines: BoardLine[] = [];
  const scoutFailed = snap.stage === "failed" && snap.brief.length === 0;
  lines.push({
    id: "scout",
    voice: "scout",
    title: "Scout",
    body: scoutFailed ? snap.failure : snap.brief || "Mapped the factory",
    tone: scoutFailed ? "ruled-out" : "note",
  });
  for (const worker of snap.workers) {
    if (worker.status === "queued") continue;
    lines.push({
      id: `worker:${worker.id}`,
      voice: "worker",
      title: worker.angle,
      body: worker.error || notesHeld(worker.heldBack),
      tone: worker.status === "rejected" ? "ruled-out" : "note",
    });
  }
  if (snap.synthesis) {
    lines.push({
      id: "synthesis",
      voice: "synthesis",
      title: "Synthesis",
      body: snap.synthesis,
      tone: "note",
    });
  }
  for (const claim of [...snap.promoted, ...snap.hypotheses]) {
    lines.push({
      id: `claim:${claim.id}`,
      voice: "synthesis",
      title: claim.text,
      body: claim.evidence,
      tone: claim.status === "contradicted" ? "ruled-out" : "note",
    });
  }
  for (const hit of snap.verification) {
    lines.push({
      id: `tear:${hit.property}`,
      voice: "tear",
      title: "Tear",
      body: tearBody(hit),
      tone: hit.status === "shrunk_failure" ? "fail" : "pass",
    });
  }
  if (snap.failure && snap.brief) {
    lines.push({
      id: "failure",
      voice: "run",
      title: "Stopped",
      body: snap.failure,
      tone: "ruled-out",
    });
  }
  return lines;
}

function notesHeld(count: number): string {
  return count === 1 ? "1 note held" : `${count} notes held`;
}

function tearBody(hit: PublicHit): string {
  const parts = [hit.property];
  if (hit.counterexample) parts.push(hit.counterexample);
  const stats: string[] = [];
  if (hit.runs > 0) stats.push(`${hit.runs} runs`);
  stats.push(`${hit.shrinkTrials} shrink trials`);
  if (hit.replay) stats.push(hit.replay);
  parts.push(stats.join(" · "));
  return parts.join("\n");
}

function namedEdges(machine: Parameters<typeof edgesOf>[0]): GraphEdge[] {
  return edgesOf(machine).filter((edge) => edge.to.length > 0);
}
