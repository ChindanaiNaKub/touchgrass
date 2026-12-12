import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api } from "../../convex/_generated/api";
import { parseSnapshot, type RunSnapshot } from "../domain/snapshot.ts";
import {
  boardOf,
  claimsOf,
  findingOf,
  lineIsAside,
  pathCaption,
  runHops,
  stateName,
  runStatus,
  stepLabel,
  swarmGraph,
  traceGraph,
  visibleEdgeKeys,
  workerCaption,
  workerCounts,
  workerGraph,
  type BoardLine,
  type Graph,
  type TracedEdge,
  type WorkerCounts,
} from "./liveView.ts";
import { returnViewOf } from "./returnView.ts";
import { CheckScreen, CheckWaiting } from "./returnScreen.tsx";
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
  if (convexUrl === null) return <p className="page">Opening TouchGrass…</p>;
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
  const [composing, setComposing] = useState(false);
  const runAtClick = useRef("");
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const replayTimer = useRef<number | null>(null);
  const seenStage = useRef<{ runId: string; stage: string } | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [hop, setHop] = useState<{ key: string; nonce: number } | null>(null);

  const remoteSnap = remote ? parseSnapshot(remote) : null;
  const snap = pickSnapshot(local, remoteSnap);
  const finding = findingOf(snap, prompt);
  const view = returnViewOf(snap, prompt);
  const checkPage = location.pathname === "/check";
  const claims = claimsOf(snap);
  const lines = boardOf(snap);
  const counts = workerCounts(snap);
  const swarm = swarmGraph();
  const hops = runHops(snap?.trace ?? [], swarm.edges);
  const shownKeys = visibleEdgeKeys(hops, replaying ? cursor : null);
  const shown = shownKeys === null ? null : new Set(shownKeys);
  const caption = pathCaption(snap?.trace ?? [], counts.rejected);
  const here = replaying ? (cursor ?? snap?.stage) : snap?.stage;
  const issues = claims.filter((claim) => claim.tone === "fail").length;
  const running = busy || finding.status === "running";
  const settled = !busy && (finding.status === "found" || finding.status === "clear" || finding.status === "stopped");
  const factory = running || settled;
  const showBoard = claims.length > 0 || lines.length > 0;
  const statusText = busy && finding.status !== "running"
    ? "Starting"
    : runStatus(finding.status, snap ? stepLabel(snap.stage) : "Ready", issues);

  useEffect(() => {
    if (!busy || !snap) return;
    if (snap.runId !== runAtClick.current && (snap.stage === "done" || snap.stage === "failed")) setBusy(false);
  }, [busy, snap]);

  useEffect(() => {
    if (composing) promptRef.current?.focus();
  }, [composing]);

  useEffect(() => {
    return () => {
      if (replayTimer.current !== null) window.clearTimeout(replayTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!snap) return;
    const prev = seenStage.current;
    const switched = !prev || prev.runId !== snap.runId;
    if (switched) {
      if (replayTimer.current !== null) window.clearTimeout(replayTimer.current);
      replayTimer.current = null;
      setReplaying(false);
      setCursor(null);
      setHop(null);
    } else if (running && prev.stage !== snap.stage) {
      const next = runHops(snap.trace, swarmGraph().edges).find((item) => item.to === snap.stage);
      if (next) {
        const nonce = performance.now();
        setHop({ key: next.key, nonce });
        window.setTimeout(() => {
          setHop((current) => (current?.nonce === nonce ? null : current));
        }, 240);
      }
    }
    seenStage.current = { runId: snap.runId, stage: snap.stage };
  }, [snap, running]);

  function startReplay() {
    if (!snap) return;
    const steps = runHops(snap.trace, swarm.edges);
    if (steps.length === 0) return;
    if (replayTimer.current !== null) window.clearTimeout(replayTimer.current);
    setReplaying(true);
    setCursor("idle");
    setHop(null);
    let index = 0;
    const advance = () => {
      const step = steps[index];
      if (!step) {
        replayTimer.current = null;
        setReplaying(false);
        setCursor(null);
        setHop(null);
        return;
      }
      index += 1;
      setCursor(step.to);
      setHop({ key: step.key, nonce: performance.now() });
      replayTimer.current = window.setTimeout(advance, 220);
    };
    replayTimer.current = window.setTimeout(advance, 220);
  }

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
    window.scrollTo(0, 0);
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
    if (!response.ok) {
      setBusy(false);
      setError(await response.text());
      return;
    }
    setComposing(false);
  }

  return (
    <main className="page">
      <header className="topbar">
        <p className="eyebrow">TouchGrass</p>
        <p className={`run-status ${busy && finding.status !== "running" ? "running" : finding.status}`} aria-live="polite">
          {statusText}
        </p>
        <span className="chip">{source}</span>
        <a className="chip" href={checkPage ? "/" : "/check"}>
          {checkPage ? "The floor" : "The check"}
        </a>
        {factory && !composing ? (
          <button type="submit" form="run" className={busy ? undefined : "quiet"} disabled={busy}>
            {busy ? "Swarm is working" : "Run again"}
          </button>
        ) : null}
      </header>
      {checkPage ? (
        <div className="stage">
          {view ? (
            <CheckScreen view={view} />
          ) : (
            <CheckWaiting
              prompt={prompt}
              detail={
                running
                  ? "The check is still running."
                  : finding.status === "stopped"
                    ? finding.detail
                    : "The check shows up here after a run finishes."
              }
            />
          )}
        </div>
      ) : null}
      {factory ? (
        <div className={running ? "stage is-running" : "stage is-settled"}>
          {!checkPage && settled ? (
            <article className={`payoff ${finding.status}`}>
              <p className="eyebrow">Result</p>
              <h1>{finding.headline}</h1>
              {finding.detail ? <p className="detail">{finding.detail}</p> : null}
              {finding.proof ? <p className="meta">{finding.proof}</p> : null}
            </article>
          ) : null}
          <section className="factory" aria-label="State machines">
            <h2>{running ? "How this run is moving" : "How this run moved"}</h2>
            <p className="machine-note">
              <span className="key forward">Forward</span>
              <span className="key skip">Skip</span>
              <span className="key stop">Stop</span>
              <span className="path-caption">
                {caption || "The dark step is this run. A filled worker step shows how many."}
              </span>
              {settled && hops.length > 0 ? (
                <button type="button" className="quiet replay" onClick={startReplay} aria-pressed={replaying}>
                  {replaying ? "Replaying" : "Replay"}
                </button>
              ) : null}
            </p>
            <div className="graph-scroll">
              <div className="graph-sheet">
                <MachineGraph
                  graph={swarm}
                  current={here}
                  shown={shown}
                  hop={hop}
                  marker="swarm-arrow"
                  className="swarm"
                />
                <div className="worker-join">
                  <span className="stem" aria-hidden="true" />
                  <p className="join-label">{workerCaption(counts)}</p>
                </div>
                <MachineGraph
                  graph={workerGraph()}
                  counts={counts}
                  shown={null}
                  hop={null}
                  marker="worker-arrow"
                  className={replaying && cursor !== "workers" ? "workers quiet" : "workers"}
                />
              </div>
            </div>
          </section>
          {!checkPage && showBoard ? (
            <div className={claims.length === 0 ? "live-grid single" : "live-grid"}>
              {claims.length === 0 ? null : (
              <section aria-label="What held">
                <h2>What held</h2>
                <ol className="leads">
                  {claims.map((claim) => (
                    <li key={claim.id} className={`lead tone-${claim.tone}`}>
                      <span className="dot" aria-hidden="true" />
                      <span>{claim.text}</span>
                    </li>
                  ))}
                </ol>
              </section>
              )}
              <section aria-label="What they said">
                <h2>What they said</h2>
                {lines.length === 0 ? <p className="empty">The agents have not spoken yet.</p> : null}
                <ol className="board">
                  {lines.map((line, index) => (
                    <BoardCard key={line.id} line={line} index={index} aside={lineIsAside(line, replaying ? cursor : null)} />
                  ))}
                </ol>
              </section>
            </div>
          ) : null}
        </div>
      ) : null}
      <form id="run" className={factory ? "prompt docked" : "prompt"} onSubmit={onSubmit}>
        {factory && !composing ? (
          <div className="row">
            <p className="prompt-rest">{prompt}</p>
            <button type="button" className="quiet" onClick={() => setComposing(true)}>
              Change prompt
            </button>
          </div>
        ) : (
          <>
            <label htmlFor="prompt">Prompt</label>
            <textarea
              id="prompt"
              ref={promptRef}
              rows={2}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
            <div className="row">
              <button type="submit" disabled={busy}>
                {busy ? "Swarm is working" : factory ? "Run again" : "Start the swarm"}
              </button>
              {factory ? (
                <button type="button" className="quiet" onClick={() => setComposing(false)}>
                  Hide prompt
                </button>
              ) : null}
            </div>
          </>
        )}
        {error ? <p className="form-error">{error}</p> : null}
      </form>
      {factory || checkPage ? null : <p className="detail idle-note">{finding.detail}</p>}
    </main>
  );
}

function BoardCard({ line, index, aside }: { line: BoardLine; index: number; aside: boolean }) {
  const delay = enterDelays[Math.min(index, enterDelays.length - 1)] ?? 0;
  return (
    <li
      className={["board-card", index === 0 ? "lead-card" : "", aside ? "aside" : ""].filter(Boolean).join(" ")}
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className="voice">{roleOf(line)}</span>
      <strong>{line.title}</strong>
      {line.body ? <p>{line.body}</p> : null}
    </li>
  );
}

function roleOf(line: BoardLine): string {
  if (line.voice === "scout") return "Scout";
  if (line.voice === "worker") return line.title.replace(/ stopped$/, "");
  if (line.voice === "synthesis") return "What held";
  if (line.voice === "tear") return "Check";
  return "Stopped";
}

function MachineGraph({
  graph,
  current,
  counts,
  shown,
  hop,
  marker,
  className,
}: {
  graph: Graph;
  current?: string;
  counts?: WorkerCounts;
  shown: Set<string> | null;
  hop: { key: string; nonce: number } | null;
  marker: string;
  className: string;
}) {
  const traced = traceGraph(graph);
  const box = graph.box;
  return (
    <svg className={`graph ${className}`} viewBox={graph.viewBox} role="img" aria-label={graphLabel(graph, current)}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="context-stroke" />
          </marker>
        </defs>
        {graph.edges.map((edge, index) => {
          const drawn = traced[index];
          if (!drawn) return null;
          const key = `${edge.from}->${edge.to}:${edge.event}`;
          return (
            <EdgePath key={key} edge={drawn} marker={marker} dim={shown !== null && !shown.has(key)} />
          );
        })}
        {hop ? (
          <TravelDot
            d={traced[graph.edges.findIndex((edge) => `${edge.from}->${edge.to}:${edge.event}` === hop.key)]?.d}
            nonce={hop.nonce}
          />
        ) : null}
        {className === "swarm" ? (
          <path className="edge tone-forward attach" d="M 548 152 V 318" />
        ) : null}
        {className === "workers" ? (
          <path className="edge tone-forward attach" d="M 320 0 V 66" />
        ) : null}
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
        {graph.edges.map((edge, index) => {
          const drawn = traced[index];
          if (!drawn) return null;
          const key = `${edge.from}->${edge.to}:${edge.event}`;
          const dim = shown !== null && !shown.has(key);
          return (
            <text
              key={`${drawn.label}-${drawn.text.x}`}
              className={dim ? `edge-label tone-${drawn.tone} dim` : `edge-label tone-${drawn.tone}`}
              x={drawn.text.x}
              y={drawn.text.y}
            >
              {drawn.label}
            </text>
          );
        })}
    </svg>
  );
}

function EdgePath({ edge, marker, dim }: { edge: TracedEdge; marker: string; dim: boolean }) {
  return (
    <path
      className={["edge", `tone-${edge.tone}`, dim ? "dim" : ""].filter(Boolean).join(" ")}
      d={edge.d}
      markerEnd={`url(#${marker})`}
    >
      <title>{edge.event}</title>
    </path>
  );
}

function TravelDot({ d, nonce }: { d: string | undefined; nonce: number }) {
  const ref = useRef<SVGCircleElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !d) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    node.style.opacity = "1";
    const animation = node.animate(
      [{ offsetDistance: "0%" }, { offsetDistance: "100%" }],
      { duration: 200, easing: "cubic-bezier(0.77, 0, 0.175, 1)", fill: "forwards" },
    );
    return () => animation.cancel();
  }, [d, nonce]);
  if (!d) return null;
  return <circle ref={ref} className="token" r="5" style={{ offsetPath: `path('${d}')` }} />;
}

function graphLabel(graph: Graph, current: string | undefined): string {
  const names = graph.nodes.map((node) => stateName(node.id)).join(", ");
  return current ? `On ${stateName(current)}. Steps ${names}.` : `Steps ${names}.`;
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
