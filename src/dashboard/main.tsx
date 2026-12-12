import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api } from "../../convex/_generated/api";
import { parseSnapshot, type PublicHit, type RunSnapshot } from "../domain/snapshot.ts";
import {
  linesOf,
  swarmGraph,
  workerCounts,
  workerGraph,
  type BoardLine,
  type Graph,
  type GraphEdge,
  type GraphNode,
  type WorkerCounts,
} from "./liveView.ts";
import "./floor.css";

const enterDelays = [0, 50, 90, 125, 155, 180, 200, 215];

function App() {
  const [convexUrl, setConvexUrl] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/config")
      .then((response) => response.json())
      .then((body: { convexUrl?: string }) => setConvexUrl(body.convexUrl ?? ""))
      .catch(() => setConvexUrl(""));
  }, []);
  if (convexUrl === null) return <p className="page">Opening the floor…</p>;
  if (!convexUrl) return <Floor remote={null} convex={false} />;
  return (
    <ConvexProvider client={clientFor(convexUrl)}>
      <ConnectedFloor />
    </ConvexProvider>
  );
}

function ConnectedFloor() {
  const remote = useQuery(api.factory.latest);
  return <Floor remote={remote} convex />;
}

const clients = new Map<string, ConvexReactClient>();

function clientFor(url: string): ConvexReactClient {
  const existing = clients.get(url);
  if (existing) return existing;
  const client = new ConvexReactClient(url);
  clients.set(url, client);
  return client;
}

function Floor({ remote, convex }: { remote: unknown; convex: boolean }) {
  const local = useLocal();
  const [prompt, setPrompt] = useState("Check the coupon quote in src/factory/cart.ts");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const runAtClick = useRef("");

  const remoteSnap = remote ? parseSnapshot(remote) : null;
  const snap = pickSnapshot(local, remoteSnap);
  const lines = linesOf(snap);
  const counts = workerCounts(snap);

  useEffect(() => {
    if (!busy || !snap) return;
    if (snap.runId !== runAtClick.current && (snap.stage === "done" || snap.stage === "failed")) setBusy(false);
  }, [busy, snap]);

  const source = !convex
    ? "This process"
    : remoteSnap && snap === remoteSnap
      ? "Convex live"
      : snap
        ? "Convex catching up"
        : "Convex connected";

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    runAtClick.current = snap?.runId ?? "";
    setBusy(true);
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
    if (!response.ok) {
      setBusy(false);
      setError(await response.text());
    }
  }

  return (
    <main className="page">
      <p className="eyebrow">The floor</p>
      <h1>TouchGrass</h1>
      <p className="leave">
        This run checks the coupon in src/factory/cart.ts. The prompt is the label. It does not generate a new app.
      </p>
      <form className="prompt" onSubmit={onSubmit}>
        <label htmlFor="prompt">Prompt</label>
        <textarea id="prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
        <div className="row">
          <button type="submit" disabled={busy}>
            {busy ? "Swarm is working" : "Start the swarm"}
          </button>
          <span className="chip">{source}</span>
          <span className="live" aria-live="polite">
            {snap ? stageLabel(snap.stage) : "Waiting for a prompt."}
          </span>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
      </form>
      <section className="machine" aria-label="State machines">
        <h2>Swarm</h2>
        <MachineGraph graph={swarmGraph()} current={snap?.stage} marker="swarm-arrow" box={{ w: 108, h: 34 }} />
        <h2>Workers</h2>
        <MachineGraph graph={workerGraph()} counts={counts} marker="worker-arrow" box={{ w: 78, h: 36 }} />
      </section>
      <TearPanel snap={snap} />
      <div className="live-grid">
        <section aria-label="Leads">
          <h2>Leads</h2>
          {lines.length === 0 ? <p className="empty">Start the swarm. Notes land here as each step settles.</p> : null}
          <ol className="leads">
            {lines.map((line) => (
              <li key={line.id} className={`lead tone-${line.tone}`}>
                <span className="dot" aria-hidden="true" />
                <span>{line.title}</span>
              </li>
            ))}
          </ol>
        </section>
        <section aria-label="Message board">
          <h2>Message board</h2>
          {lines.length === 0 ? <p className="empty">Start the swarm. Notes land here as each step settles.</p> : null}
          <ol className="board">
            {lines.map((line, index) => (
              <BoardCard key={line.id} line={line} index={index} />
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}

function BoardCard({ line, index }: { line: BoardLine; index: number }) {
  const delay = enterDelays[Math.min(index, enterDelays.length - 1)] ?? 0;
  return (
    <li
      className={index === 0 ? "board-card lead-card" : "board-card"}
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className="voice">{line.voice}</span>
      <strong>{line.title}</strong>
      <p>{line.body}</p>
    </li>
  );
}

function TearPanel({ snap }: { snap: RunSnapshot | null }) {
  const hit = snap?.verification[0];
  return (
    <section className="tear" aria-label="Tear">
      <h2>Tear</h2>
      {hit ? <TearHit hit={hit} /> : <p>{snap?.stage === "verification" ? "Shrinking the coupon property." : "Tear has not run."}</p>}
    </section>
  );
}

function TearHit({ hit }: { hit: PublicHit }) {
  const stats = [
    hit.runs > 0 ? `${hit.runs} runs` : "",
    `${hit.shrinkTrials} shrink trials`,
    hit.replay,
  ].filter(Boolean);
  return (
    <article className={hit.status === "shrunk_failure" ? "tear-hit fail" : "tear-hit"}>
      <strong>{hit.status === "shrunk_failure" ? "Shrunk failure" : "Property passed"}</strong>
      <p>{hit.property}</p>
      {hit.counterexample ? <p className="mono">{hit.counterexample}</p> : null}
      <p className="meta">{stats.join(" · ")}</p>
    </article>
  );
}

function MachineGraph({
  graph,
  current,
  counts,
  marker,
  box,
}: {
  graph: Graph;
  current?: string;
  counts?: WorkerCounts;
  marker: string;
  box: { w: number; h: number };
}) {
  const at = new Map(graph.nodes.map((node) => [node.id, node]));
  return (
    <svg className="graph" viewBox={graph.viewBox} role="img" aria-label={graphLabel(graph, current)}>
      <defs>
        <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M 0 0 L 10 5 L 0 10 z" />
        </marker>
      </defs>
      {graph.edges.map((edge) => (
        <Edge key={`${edge.from}-${edge.event}-${edge.to}`} edge={edge} at={at} marker={marker} box={box} />
      ))}
      {graph.nodes.map((node) => {
        const hot = node.id === current || (counts?.[node.id as keyof WorkerCounts] ?? 0) > 0;
        const count = counts?.[node.id as keyof WorkerCounts];
        return (
          <g key={node.id} className={hot ? "state now" : "state"}>
            <rect x={node.x - box.w / 2} y={node.y - box.h / 2} width={box.w} height={box.h} rx="8" />
            <text x={node.x} y={count === undefined ? node.y : node.y - 4}>
              {node.id}
            </text>
            {count !== undefined ? (
              <text className="count" x={node.x} y={node.y + 12}>
                {count}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function Edge({
  edge,
  at,
  marker,
  box,
}: {
  edge: GraphEdge;
  at: Map<string, GraphNode>;
  marker: string;
  box: { w: number; h: number };
}) {
  const from = at.get(edge.from) ?? { id: edge.from, x: 70, y: 230 };
  const to = at.get(edge.to);
  if (!to) return null;
  const drawn = bend(from, to, edge, box);
  const width = Math.max(28, edge.event.length * 6.4);
  return (
    <g className="edge">
      <path d={drawn.d} markerEnd={`url(#${marker})`} />
      <rect x={drawn.label.x - width / 2} y={drawn.label.y - 8} width={width} height={14} rx="3" />
      <text x={drawn.label.x} y={drawn.label.y + 3}>
        {edge.event}
      </text>
    </g>
  );
}

function bend(from: GraphNode, to: GraphNode, edge: GraphEdge, box: { w: number; h: number }): { d: string; label: { x: number; y: number } } {
  const amount = bendAmount(edge);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const control = {
    x: (from.x + to.x) / 2 + (-dy / len) * amount,
    y: (from.y + to.y) / 2 + (dx / len) * amount,
  };
  const hw = box.w / 2;
  const hh = box.h / 2;
  const t0 = edgeT(from, control, to, from, hw, hh, "leave");
  const t1 = edgeT(from, control, to, to, hw, hh, "enter");
  const tail = onCurve(from, control, to, t0);
  const tip = onCurve(from, control, to, t1);
  const label = onCurve(from, control, to, (t0 + t1) / 2);
  return {
    d: `M ${tail.x} ${tail.y} Q ${control.x} ${control.y} ${tip.x} ${tip.y}`,
    label,
  };
}

function bendAmount(edge: GraphEdge): number {
  const key = `${edge.from}->${edge.to}`;
  if (key === "idle->scout" || key === "scout->workers" || key === "workers->synthesis") return -64;
  if (key === "idle->workers") return 96;
  if (key === "synthesis->verification") return -40;
  if (key === "synthesis->done") return 48;
  if (key === "verification->done") return 120;
  if (key === "scout->failed") return 36;
  if (key === "*->failed") return -26;
  if (key === "running->rejected") return 100;
  return 0;
}

function onCurve(from: GraphNode, control: { x: number; y: number }, to: GraphNode, t: number): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  };
}

function edgeT(
  from: GraphNode,
  control: { x: number; y: number },
  to: GraphNode,
  box: GraphNode,
  hw: number,
  hh: number,
  side: "leave" | "enter",
): number {
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 14; step += 1) {
    const mid = (lo + hi) / 2;
    const point = onCurve(from, control, to, mid);
    const inside = Math.abs(point.x - box.x) <= hw && Math.abs(point.y - box.y) <= hh;
    if (side === "leave") {
      if (inside) lo = mid;
      else hi = mid;
    } else if (inside) hi = mid;
    else lo = mid;
  }
  return side === "leave" ? hi : lo;
}

function graphLabel(graph: Graph, current: string | undefined): string {
  const names = graph.nodes.map((node) => node.id).join(", ");
  return current ? `On ${current}. States ${names}.` : `States ${names}.`;
}

function stageLabel(stage: string): string {
  if (stage === "done") return "Ready to read.";
  if (stage === "failed") return "The run stopped.";
  return `On ${stage}.`;
}

function pickSnapshot(local: RunSnapshot | null, remote: RunSnapshot | null): RunSnapshot | null {
  if (local && remote && local.runId === remote.runId && remote.trace.length >= local.trace.length) return remote;
  return local ?? remote;
}

function useLocal(): RunSnapshot | null {
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  useEffect(() => {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`);
    socket.onmessage = (event) => {
      const parsed = parseSnapshot(JSON.parse(String(event.data)));
      if (parsed) setSnapshot(parsed);
    };
    return () => socket.close();
  }, []);
  return snapshot;
}

const root = document.getElementById("root") as (HTMLElement & { __floor?: ReturnType<typeof createRoot> }) | null;
if (root) {
  root.__floor ??= createRoot(root);
  root.__floor.render(<App />);
}
