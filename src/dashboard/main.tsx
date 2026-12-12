import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api } from "../../convex/_generated/api";
import { parseSnapshot, type PublicHit, type RunSnapshot } from "../domain/snapshot.ts";
import {
  linesOf,
  stateName,
  swarmGraph,
  traceGraph,
  workerCounts,
  workerGraph,
  type BoardLine,
  type Graph,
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
        <p className="machine-note">
          <span className="key forward">Forward</span>
          <span className="key skip">Skip</span>
          <span className="key stop">Stop</span>
          The dark step is where this run is.
        </p>
        <MachineGraph graph={swarmGraph()} current={snap?.stage} marker="swarm-arrow" className="swarm" />
        <h2>Workers</h2>
        <p className="machine-note">A filled step has workers in it. The number is how many.</p>
        <MachineGraph graph={workerGraph()} counts={counts} marker="worker-arrow" className="workers" />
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
  className,
}: {
  graph: Graph;
  current?: string;
  counts?: WorkerCounts;
  marker: string;
  className: string;
}) {
  const traced = traceGraph(graph);
  const box = graph.box;
  return (
    <div className="graph-scroll">
      <svg className={`graph ${className}`} viewBox={graph.viewBox} role="img" aria-label={graphLabel(graph, current)}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="context-stroke" />
          </marker>
        </defs>
        {traced.map((edge) => (
          <path
            key={`${edge.event}-${edge.d}`}
            className={`edge tone-${edge.tone}`}
            d={edge.d}
            markerEnd={`url(#${marker})`}
          >
            <title>{edge.event}</title>
          </path>
        ))}
        {graph.anchor ? (
          <g className="any-step">
            <rect
              x={graph.anchor.x - (graph.anchor.box?.w ?? box.w) / 2}
              y={graph.anchor.y - (graph.anchor.box?.h ?? box.h) / 2}
              width={graph.anchor.box?.w ?? box.w}
              height={graph.anchor.box?.h ?? box.h}
              rx="999"
            />
            <text x={graph.anchor.x} y={graph.anchor.y}>
              Any step
            </text>
          </g>
        ) : null}
        {graph.nodes.map((node) => {
          const count = counts?.[node.id as keyof WorkerCounts];
          const here = node.id === current;
          const live = (count ?? 0) > 0;
          const width = box.w;
          const height = box.h;
          return (
            <g key={node.id} className={["state", `kind-${node.kind}`, here ? "now" : "", live ? "live" : ""].filter(Boolean).join(" ")}>
              <rect x={node.x - width / 2} y={node.y - height / 2} width={width} height={height} rx="12" />
              <text x={node.x} y={count === undefined ? node.y : node.y - 8}>
                {stateName(node.id)}
              </text>
              {count !== undefined ? (
                <text className="count" x={node.x} y={node.y + 14}>
                  {count}
                </text>
              ) : null}
            </g>
          );
        })}
        {traced.map((edge) => (
          <text key={`${edge.label}-${edge.text.x}`} className={`edge-label tone-${edge.tone}`} x={edge.text.x} y={edge.text.y}>
            {edge.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function graphLabel(graph: Graph, current: string | undefined): string {
  const names = graph.nodes.map((node) => stateName(node.id)).join(", ");
  return current ? `On ${stateName(current)}. Steps ${names}.` : `Steps ${names}.`;
}

function stageLabel(stage: string): string {
  if (stage === "done") return "Ready to read.";
  if (stage === "failed") return "The run stopped.";
  return `On ${stateName(stage)}.`;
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
