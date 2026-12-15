import { edgesOf, type MachineConfig, type MachineEdge } from "../domain/machine.ts";
import type { InspectEvent, LiveActor, MachineSummary } from "../domain/session.ts";
import type { SnapshotView } from "../domain/snapshot.ts";

export type GraphNode = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly kind: "state" | "anchor";
};

export type TracedEdge = {
  readonly key: string;
  readonly from: string;
  readonly event: string;
  readonly to: string;
  readonly label: string;
  readonly d: string;
  readonly text: { readonly x: number; readonly y: number };
};

export type FloorGraph = {
  readonly viewBox: string;
  readonly box: { readonly w: number; readonly h: number };
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly TracedEdge[];
  readonly initial: string | null;
};

export type TrailLine = {
  readonly seq: number;
  readonly at: number;
  readonly kind: InspectEvent["kind"];
  readonly text: string;
  readonly actorId: string;
};

export type TestRunEvent = Extract<InspectEvent, { kind: "test_run" }>;

export type CounterexampleHighlight = {
  readonly states: ReadonlySet<string>;
  readonly edges: ReadonlySet<string>;
};

export type FloorProjection = {
  readonly actor: LiveActor | null;
  readonly machine: MachineSummary | null;
  /** Leaf state id used for the DOM highlight (`data-active-state`). */
  readonly activeState: string | null;
  readonly active: ReadonlySet<string>;
  readonly graph: FloorGraph | null;
  readonly trail: readonly TrailLine[];
  readonly runs: readonly TestRunEvent[];
  readonly selectedRun: TestRunEvent | null;
  readonly cexStates: ReadonlySet<string>;
  readonly cexEdges: ReadonlySet<string>;
};

const BOX = { w: 128, h: 48 } as const;
const COL_GAP = 196;
const ROW_GAP = 108;
const PAD_X = 96;
const PAD_Y = 56;

/** Pure graph layout from a machine config. Flat machines only for PR-3. */
export function layoutGraph(config: MachineConfig): FloorGraph {
  const states = Object.keys(config.states ?? {});
  const initial = typeof config.initial === "string" ? config.initial : (states[0] ?? null);
  const edges = edgesOf({ config });
  const layers = layerStates(states, edges, initial);
  const hasStar = edges.some((edge) => edge.from === "*");
  const nodes: GraphNode[] = [];

  const tallestColumn = Math.max(1, ...layers.map((column) => column.length));
  for (let col = 0; col < layers.length; col += 1) {
    const column = layers[col] ?? [];
    const offsetY = ((tallestColumn - column.length) * ROW_GAP) / 2;
    for (let row = 0; row < column.length; row += 1) {
      const id = column[row];
      if (!id) continue;
      nodes.push({
        id,
        x: PAD_X + col * COL_GAP,
        y: PAD_Y + offsetY + row * ROW_GAP,
        label: id,
        kind: "state",
      });
    }
  }

  let anchor: GraphNode | null = null;
  if (hasStar) {
    anchor = {
      id: "*",
      x: PAD_X - 64,
      y: PAD_Y + Math.max(0, ((layers[0]?.length ?? 1) - 1) * ROW_GAP) + 72,
      label: "any",
      kind: "anchor",
    };
    nodes.push(anchor);
  }

  const width = Math.max(PAD_X * 2 + Math.max(layers.length - 1, 0) * COL_GAP, 420);
  const height = PAD_Y * 2 + Math.max(0, tallestColumn - 1) * ROW_GAP + (hasStar ? 96 : 0);

  const laneCounts = new Map<string, number>();
  return {
    viewBox: `0 0 ${width} ${height}`,
    box: BOX,
    nodes,
    edges: edges.map((edge) => {
      const pair =
        edge.from <= edge.to ? `${edge.from}->${edge.to}` : `${edge.to}->${edge.from}`;
      const lane = laneCounts.get(pair) ?? 0;
      laneCounts.set(pair, lane + 1);
      return traceEdge({ nodes, box: BOX }, edge, lane);
    }),
    initial,
  };
}

export function activeSet(snapshot: SnapshotView | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!snapshot) return out;
  for (const path of snapshot.active) {
    for (const part of path.split(".")) out.add(part);
    out.add(path);
  }
  return out;
}

/** Prefer the deepest active leaf for the floor highlight attribute. */
export function activeStateId(snapshot: SnapshotView | null | undefined): string | null {
  if (!snapshot || snapshot.active.length === 0) return null;
  let best = snapshot.active[0] ?? null;
  for (const path of snapshot.active) {
    if (!best || path.split(".").length >= best.split(".").length) best = path;
  }
  if (!best) return null;
  const leaf = best.split(".").at(-1);
  return leaf ?? best;
}

export function trailOf(events: readonly InspectEvent[], limit = 24): TrailLine[] {
  const lines: TrailLine[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || event.kind === "test_run") continue;
    const next = events[index + 1];
    if (event.kind === "event" && next?.kind === "snapshot" && next.actorId === event.actorId) {
      lines.push({
        seq: next.seq,
        at: next.at,
        kind: "event",
        actorId: event.actorId,
        text: `${event.event.type} → ${formatValue(next.snapshot.value)}`,
      });
      index += 1;
      continue;
    }
    lines.push({
      seq: event.seq,
      at: event.at,
      kind: event.kind,
      actorId: event.actorId,
      text: lineText(event),
    });
  }
  return lines.length > limit ? lines.slice(-limit) : lines;
}

export function testRunsOf(events: readonly InspectEvent[], limit = 20): TestRunEvent[] {
  const runs: TestRunEvent[] = [];
  for (const event of events) {
    if (event.kind === "test_run") runs.push(event);
  }
  runs.reverse();
  return runs.length > limit ? runs.slice(0, limit) : runs;
}

export function defaultTestRun(runs: readonly TestRunEvent[]): TestRunEvent | null {
  return runs.find((run) => !run.result.ok) ?? runs[0] ?? null;
}

export function counterexampleHighlight(
  run: TestRunEvent | null | undefined,
  config: MachineConfig | null | undefined,
): CounterexampleHighlight {
  const states = new Set<string>();
  const edges = new Set<string>();
  if (!run || !config || run.result.ok || run.result.error.code !== "counterexample") {
    return { states, edges };
  }
  const stateNames = Object.keys(config.states ?? {});
  const initial = typeof config.initial === "string" ? config.initial : (stateNames[0] ?? null);
  if (!initial) return { states, edges };
  const allEdges = edgesOf({ config });
  let current = initial;
  addState(states, current);
  for (const event of run.result.error.events) {
    const edge =
      allEdges.find((entry) => entry.from === current && entry.event === event.type) ??
      allEdges.find((entry) => entry.from === "*" && entry.event === event.type);
    if (!edge) break;
    edges.add(`${edge.from}->${edge.to}:${edge.event}`);
    if (edge.from !== "*") addState(states, edge.from);
    addState(states, edge.to);
    current = edge.to;
  }
  return { states, edges };
}

export function projectFloor(
  machines: readonly MachineSummary[],
  actors: readonly LiveActor[],
  events: readonly InspectEvent[],
  actorId?: string,
  runId?: string,
): FloorProjection {
  const latest = events.reduce<InspectEvent | null>(
    (best, event) =>
      "actorId" in event && (!best || event.seq > best.seq) ? event : best,
    null,
  );
  const actor =
    (actorId ? actors.find((entry) => entry.id === actorId) : undefined) ??
    (latest && "actorId" in latest
      ? actors.find((entry) => entry.id === latest.actorId)
      : undefined) ??
    actors.at(-1) ??
    null;
  const runs = testRunsOf(events);
  const selectedRun =
    (runId ? runs.find((run) => run.id === runId) : undefined) ?? defaultTestRun(runs);
  const runMachine = selectedRun
    ? (machines.find((entry) => entry.id === selectedRun.machineId) ?? null)
    : null;
  const machine =
    runMachine ??
    (actor ? (machines.find((entry) => entry.id === actor.machineId) ?? null) : null);
  const snapshot = actor?.snapshot ?? null;
  const active = activeSet(snapshot);
  const cex = counterexampleHighlight(selectedRun, runMachine?.config);
  return {
    actor,
    machine,
    activeState: activeStateId(snapshot),
    active,
    graph: machine ? layoutGraph(machine.config) : null,
    trail: trailOf(
      events.filter((event) => !actor || ("actorId" in event && event.actorId === actor.id)),
    ),
    runs,
    selectedRun,
    cexStates: cex.states,
    cexEdges: cex.edges,
  };
}

function addState(states: Set<string>, id: string): void {
  states.add(id);
  for (const part of id.split(".")) states.add(part);
}

function lineText(event: InspectEvent): string {
  if (event.kind === "actor") {
    return `actor ${event.actorId} · ${formatValue(event.snapshot.value)}`;
  }
  if (event.kind === "event") {
    return `${event.event.type}`;
  }
  if (event.kind === "snapshot") {
    return `→ ${formatValue(event.snapshot.value)} (${event.snapshot.status})`;
  }
  return `test ${event.tool} ${event.result.ok ? "ok" : "failed"}`;
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function layerStates(
  states: readonly string[],
  edges: readonly MachineEdge[],
  initial: string | null,
): string[][] {
  if (states.length === 0) return [];
  const remaining = new Set(states);
  const layers: string[][] = [];
  let frontier: string[] = [];
  if (initial && remaining.has(initial)) {
    frontier = [initial];
    remaining.delete(initial);
  } else {
    const first = states[0];
    if (first) {
      frontier = [first];
      remaining.delete(first);
    }
  }

  while (frontier.length > 0) {
    layers.push(frontier);
    const next: string[] = [];
    for (const from of frontier) {
      for (const edge of edges) {
        if (edge.from !== from) continue;
        if (!remaining.has(edge.to)) continue;
        remaining.delete(edge.to);
        next.push(edge.to);
      }
    }
    frontier = next;
  }

  if (remaining.size > 0) layers.push([...remaining]);
  return layers;
}

type Side = "top" | "right" | "bottom" | "left";

function traceEdge(
  graph: { nodes: readonly GraphNode[]; box: { w: number; h: number } },
  edge: MachineEdge,
  lane = 0,
): TracedEdge {
  const from = nodeById(graph.nodes, edge.from);
  const to = nodeById(graph.nodes, edge.to);
  const leave: Side = from.x <= to.x ? "right" : "left";
  const enter: Side = from.x <= to.x ? "left" : "right";
  const baseLift = from.y === to.y ? -36 : from.y < to.y ? 28 : -28;
  const lift = baseLift * (1 + lane * 0.65);
  const start = place(from, leave, graph.box);
  const end = place(to, enter, graph.box);
  const control = {
    x: (start.x + end.x) / 2 + (Math.abs(end.x - start.x) < 8 ? lift : 0),
    y: (start.y + end.y) / 2 + (Math.abs(end.x - start.x) >= 8 ? lift : 0),
  };
  const t = lane === 0 ? 0.5 : 0.3;
  const u = 1 - t;
  const peak = {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  };
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    key: `${edge.from}->${edge.to}:${edge.event}`,
    from: edge.from,
    event: edge.event,
    to: edge.to,
    label: edge.event,
    d: `M ${round(start.x)} ${round(start.y)} Q ${round(control.x)} ${round(control.y)} ${round(end.x)} ${round(end.y)}`,
    text: { x: round(peak.x), y: round(peak.y - 10) },
  };
}

function nodeById(nodes: readonly GraphNode[], id: string): GraphNode {
  const found = nodes.find((node) => node.id === id);
  if (!found) throw new Error(`missing graph node ${id}`);
  return found;
}

function place(
  node: GraphNode,
  side: Side,
  box: { w: number; h: number },
): { x: number; y: number } {
  const w = box.w / 2;
  const h = box.h / 2;
  if (side === "top") return { x: node.x, y: node.y - h };
  if (side === "bottom") return { x: node.x, y: node.y + h };
  if (side === "left") return { x: node.x - w, y: node.y };
  return { x: node.x + w, y: node.y };
}
