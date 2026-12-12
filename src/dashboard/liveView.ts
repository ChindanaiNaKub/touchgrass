import { edgesOf, swarmMachine, workerMachine } from "../domain/machine.ts";
import type { PublicHit, RunSnapshot } from "../domain/snapshot.ts";
import { isStage } from "../domain/types.ts";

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

export type RunHop = { from: string; to: string; key: string };

export function runPath(trace: readonly string[]): string[] {
  const path = ["idle"];
  for (const step of trace) {
    if (!isStage(step) || path[path.length - 1] === step) continue;
    path.push(step);
  }
  return path;
}

export function runHops(trace: readonly string[], edges: readonly GraphEdge[]): RunHop[] {
  const path = runPath(trace);
  const hops: RunHop[] = [];
  for (let i = 1; i < path.length; i += 1) {
    const from = path[i - 1] ?? "idle";
    const to = path[i] ?? "done";
    const key = edgeKey(from, to, edges);
    if (key) hops.push({ from, to, key });
  }
  return hops;
}

export function visibleEdgeKeys(hops: readonly RunHop[], cursor: string | null): string[] | null {
  if (hops.length === 0) return null;
  if (!cursor) return hops.map((hop) => hop.key);
  if (cursor === "idle") return [];
  const index = hops.findIndex((hop) => hop.to === cursor);
  if (index === -1) return hops.map((hop) => hop.key);
  return hops.slice(0, index + 1).map((hop) => hop.key);
}

export function pathCaption(trace: readonly string[], rejected: number): string {
  const path = runPath(trace);
  if (path.length < 2) return "";
  const walked = path.map((id) => stateName(id)).join(", then ");
  if (rejected === 1) return `${walked}. 1 worker rejected.`;
  if (rejected > 1) return `${walked}. ${rejected} workers rejected.`;
  return `${walked}.`;
}

export function lineStep(line: BoardLine): string {
  if (line.voice === "scout") return "scout";
  if (line.voice === "worker") return "workers";
  if (line.voice === "synthesis") return "synthesis";
  if (line.voice === "tear") return "verification";
  return "failed";
}

export function lineIsAside(line: BoardLine, cursor: string | null): boolean {
  if (!cursor || cursor === "done") return false;
  if (cursor === "idle") return true;
  return lineStep(line) !== cursor;
}

function edgeKey(from: string, to: string, edges: readonly GraphEdge[]): string | null {
  const exact = edges.find((edge) => edge.from === from && edge.to === to);
  if (exact) return `${exact.from}->${exact.to}:${exact.event}`;
  if (to !== "failed") return null;
  const stop = edges.find((edge) => edge.from === "*" && edge.to === "failed");
  return stop ? `${stop.from}->${stop.to}:${stop.event}` : null;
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

const stepLabels: Record<string, string> = {
  idle: "Ready",
  scout: "Looking at the code",
  workers: "Reading the coupon",
  synthesis: "Deciding what held",
  verification: "Proving it",
  done: "Done",
  failed: "Stopped",
};

export function stepLabel(stage: string): string {
  return stepLabels[stage] ?? stage;
}

export function runStatus(
  status: "idle" | "running" | "found" | "clear" | "stopped",
  step: string,
  issues: number,
): string {
  if (status === "idle") return "Waiting";
  if (status === "running") return step;
  if (status === "stopped") return "Stopped";
  if (status === "clear") return "Done · check passed";
  const count = Math.max(issues, 1);
  return count === 1 ? "Done · 1 issue found" : `Done · ${count} issues found`;
}

export function workerCaption(counts: WorkerCounts): string {
  const parts: string[] = [];
  if (counts.running > 0) parts.push(`${counts.running} working`);
  if (counts.queued > 0) parts.push(`${counts.queued} waiting`);
  if (counts.fulfilled > 0) parts.push(`${counts.fulfilled} fulfilled`);
  if (counts.rejected > 0) parts.push(`${counts.rejected} rejected`);
  return parts.length === 0 ? "Workers" : `Workers · ${parts.join(" · ")}`;
}

export function findingOf(
  snap: RunSnapshot | null,
  prompt: string,
): { headline: string; detail: string; proof: string; status: "idle" | "running" | "found" | "clear" | "stopped" } {
  if (!snap || (snap.stage === "idle" && snap.workers.length === 0)) {
    return {
      headline: prompt,
      detail: "This checks the coupon already in this repo. The result stays on this screen.",
      proof: "",
      status: "idle",
    };
  }
  if (snap.stage === "failed" && snap.failure) {
    return { headline: "This run stopped", detail: snap.failure, proof: "", status: "stopped" };
  }
  const hit = snap.verification[0];
  if (hit?.status === "shrunk_failure") {
    return {
      headline: snap.hypotheses[0]?.text || "A check failed",
      detail: caseSentence(hit.counterexample),
      proof: proofOf(hit),
      status: "found",
    };
  }
  if (hit?.status === "pass") {
    return {
      headline: "The check passed",
      detail: hit.property,
      proof: proofOf(hit),
      status: "clear",
    };
  }
  return { headline: prompt, detail: stepSentence(snap), proof: "", status: "running" };
}

export function caseSentence(counterexample: string): string {
  if (!counterexample) return "";
  const coupon = couponFields(counterexample);
  if (coupon) return `A ${coupon.unitCents} cent item at ${coupon.percentOff}% off.`;
  return `Smallest failing case: ${counterexample}`;
}

export function claimsOf(snap: RunSnapshot | null): { id: string; text: string; tone: "pass" | "open" | "fail" }[] {
  if (!snap || snap.stage === "idle") return [];
  const failed = snap.verification.some((hit) => hit.status === "shrunk_failure");
  return [
    ...snap.promoted.map((claim) => ({ id: `claim:${claim.id}`, text: claim.text, tone: "pass" as const })),
    ...snap.hypotheses.map((claim) => ({
      id: `claim:${claim.id}`,
      text: claim.text,
      tone: failed ? ("fail" as const) : ("open" as const),
    })),
  ];
}

export function boardOf(snap: RunSnapshot | null): BoardLine[] {
  if (!snap || (snap.stage === "idle" && snap.workers.length === 0)) return [];
  const lines: BoardLine[] = [];
  const scoutFailed = snap.stage === "failed" && snap.brief.length === 0;
  const looked = lookedAt(snap.brief);
  lines.push({
    id: "scout",
    voice: "scout",
    title: looked.title,
    body: scoutFailed ? snap.failure : looked.body,
    tone: scoutFailed ? "ruled-out" : "note",
  });
  for (const worker of snap.workers) {
    if (worker.status !== "rejected") continue;
    const title = `${capitalize(worker.angle)} stopped`;
    lines.push({
      id: `worker:${worker.id}`,
      voice: "worker",
      title,
      body: restates(worker.error, title) ? "" : worker.error,
      tone: "ruled-out",
    });
  }
  if (snap.synthesis) {
    lines.push({
      id: "synthesis",
      voice: "synthesis",
      title: snap.synthesis,
      body: "",
      tone: "note",
    });
  }
  const hit = snap.verification[0];
  if (hit) {
    const failed = hit.status === "shrunk_failure";
    const sentence = caseSentence(hit.counterexample);
    lines.push({
      id: `check:${hit.property}`,
      voice: "tear",
      title: failed ? sentence || "Found a failing case" : "The check passed",
      body: failed ? "" : hit.property,
      tone: failed ? "fail" : "pass",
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

function stepSentence(snap: RunSnapshot): string {
  if (snap.stage === "scout") return "Looking at the code.";
  if (snap.stage === "workers") return "Reading the coupon from five angles.";
  if (snap.stage === "synthesis") return "Deciding which claims held.";
  if (snap.stage === "verification") return "Proving the risky claim.";
  if (snap.stage === "done") return snap.synthesis || "Done.";
  if (snap.stage === "failed") return "Stopped.";
  return "Ready.";
}

function proofOf(hit: PublicHit): string {
  if (hit.shrinkTrials > 0) return `${hit.shrinkTrials} smaller cases`;
  if (hit.runs > 0) return `${hit.runs} runs`;
  return "";
}

function lookedAt(brief: string): { title: string; body: string } {
  const files = brief.split(",").map((file) => file.trim()).filter(Boolean);
  const cart = files.find((file) => file.endsWith("cart.ts"));
  if (cart) return { title: "Looked at the coupon", body: cart };
  if (files.length === 0) return { title: "Looked at the code", body: "Mapped the factory" };
  return { title: "Looked at the code", body: files[0] ?? brief };
}

function restates(error: string, title: string): boolean {
  const plain = error.toLowerCase().replaceAll(" worker ", " ");
  return plain === title.toLowerCase();
}

function couponFields(text: string): { unitCents: number; percentOff: number } | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    if (!("unitCents" in value) || !("percentOff" in value)) return null;
    const { unitCents, percentOff } = value;
    if (typeof unitCents !== "number" || typeof percentOff !== "number") return null;
    return { unitCents, percentOff };
  } catch {
    return null;
  }
}

function capitalize(angle: string): string {
  return angle ? angle.charAt(0).toUpperCase() + angle.slice(1) : angle;
}

function namedEdges(machine: Parameters<typeof edgesOf>[0]): GraphEdge[] {
  return edgesOf(machine).filter((edge) => edge.to.length > 0);
}
