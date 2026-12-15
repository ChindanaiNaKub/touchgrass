import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { InspectEvent, LiveActor, MachineSummary } from "../domain/session.ts";
import {
  activeStateId,
  projectFloor,
  type FloorGraph,
  type TestRunEvent,
  type TrailLine,
} from "./graph.ts";
import "./floor.css";

type SessionWire = {
  machines: MachineSummary[];
  actors: LiveActor[];
  events: InspectEvent[];
};

function App() {
  const session = useSession();
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [seenRunId, setSeenRunId] = useState<string | null>(null);
  const [selectedActorId, setSelectedActorId] = useState<string | null>(null);
  const floor = projectFloor(
    session.machines,
    session.actors,
    session.events,
    selectedActorId ?? undefined,
    selectedRunId ?? undefined,
  );
  const newestRunId = floor.runs[0]?.id ?? null;

  useEffect(() => {
    if (newestRunId && newestRunId !== seenRunId) {
      setSeenRunId(newestRunId);
      setSelectedRunId(null);
    }
  }, [newestRunId, seenRunId]);

  const connected = session.connected;
  const run = floor.selectedRun;
  const statusText = !connected ? (session.error ?? "Connecting…") : null;
  const isRunPreview = Boolean(
    run && floor.machine && String(floor.machine.id) === String(run.machineId) &&
      String(floor.actor?.machineId ?? "") !== String(run.machineId),
  );

  return (
    <main className="page" data-active-state={floor.activeState ?? ""}>
      <header className="statusbar">
        <span className="dot" data-live={connected ? "true" : "false"} aria-hidden="true" />
        <p className="wordmark">TouchGrass</p>
        {statusText ? (
          <span className="status-text status-error">{statusText}</span>
        ) : session.actors.length > 0 ? (
          <>
            <label className="actor-picker">
              Actor
              <select
                aria-label="Actor"
                value={selectedActorId ?? ""}
                onChange={(change) => setSelectedActorId(change.target.value || null)}
              >
                <option value="">Follow latest</option>
                {session.actors.map((actor) => (
                  <option key={actor.id} value={String(actor.id)}>
                    {actor.id} · {actor.machineId} ·{" "}
                    {activeStateId(actor.snapshot) ?? actor.snapshot.status}
                  </option>
                ))}
              </select>
            </label>
            {floor.actor ? (
              <span className="chip">
                Actor <strong>{floor.actor.id}</strong>
              </span>
            ) : null}
            <span className="chip">
              State <strong>{floor.activeState ?? "—"}</strong>
            </span>
            {run ? (
              <span className="chip">
                Run {run.tool} <strong>{run.result.ok ? "passed" : "failed"}</strong>
              </span>
            ) : null}
          </>
        ) : (
          <span className="status-text">
            Waiting for an actor. Register a machine, then create an actor.
          </span>
        )}
      </header>

      <section className="floor">
        <div className="panel panel-machine">
          <div className="panel-head">
            <h2>Machine</h2>
            {floor.machine ? (
              <p className="panel-note">
                {String(floor.machine.id)}
                {isRunPreview ? " · run preview" : ""}
              </p>
            ) : null}
            {floor.graph ? (
              <ul className="legend" aria-label="Legend">
                <li>
                  <span className="swatch swatch-active" aria-hidden="true" /> Active
                </li>
                <li>
                  <span className="swatch swatch-initial" aria-hidden="true" /> Initial
                </li>
                <li>
                  <span className="swatch swatch-cex" aria-hidden="true" /> Counterexample
                </li>
              </ul>
            ) : null}
          </div>
          {floor.graph ? (
            <GraphView
              graph={floor.graph}
              active={floor.active}
              activeState={floor.activeState}
              cexStates={floor.cexStates}
              cexEdges={floor.cexEdges}
            />
          ) : (
            <p className="empty">Register a machine to draw the graph.</p>
          )}
        </div>
        <div className="panel panel-runs">
          <h2>Runs</h2>
          {floor.runs.length > 0 ? (
            <RunsView
              runs={floor.runs}
              selectedRun={floor.selectedRun}
              onSelect={(id) => setSelectedRunId(id)}
            />
          ) : (
            <p className="hint">
              No runs yet. Run <code>property_test</code> or <code>test_paths</code> over MCP.
            </p>
          )}
        </div>
        <div className="panel panel-trail">
          <h2>Trail</h2>
          {floor.trail.length > 0 ? <TrailView lines={floor.trail} /> : <p className="hint">No events yet.</p>}
        </div>
      </section>
    </main>
  );
}

function RunsView({
  runs,
  selectedRun,
  onSelect,
}: {
  runs: readonly TestRunEvent[];
  selectedRun: TestRunEvent | null;
  onSelect: (id: string) => void;
}) {
  const detail =
    selectedRun && !selectedRun.result.ok && selectedRun.result.error.code === "counterexample"
      ? selectedRun.result.error
      : null;
  return (
    <>
      <ul className="runs">
        {runs.map((entry) => {
          const ok = entry.result.ok;
          const selected = entry.id === selectedRun?.id;
          return (
            <li key={entry.id}>
              <button
                type="button"
                className={`run${ok ? "" : " run-fail"}`}
                data-run-id={entry.id}
                data-ok={ok ? "true" : "false"}
                aria-pressed={selected}
                onClick={() => onSelect(entry.id)}
              >
                <span className="run-tool">{entry.tool}</span>
                <span className="run-machine">{entry.machineId}</span>
                <span className="run-result">{ok ? "passed" : "failed"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {detail ? (
        <p className="run-detail" data-cex-summary="true">
          {detail.events.map((event) => event.type).join(" → ") || "no events"} · expected{" "}
          {formatObserved(detail.expected)} · actual {formatObserved(detail.actual)}
        </p>
      ) : null}
    </>
  );
}

function formatObserved(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function GraphView({
  graph,
  active,
  activeState,
  cexStates,
  cexEdges,
}: {
  graph: FloorGraph;
  active: ReadonlySet<string>;
  activeState: string | null;
  cexStates: ReadonlySet<string>;
  cexEdges: ReadonlySet<string>;
}) {
  useEffect(() => {
    if (!activeState) return;
    const node = document.querySelector<SVGElement>(`[data-state="${activeState}"]`);
    if (!node) return;
    performance.mark("floor-highlight");
    if (performance.getEntriesByName("floor-event-in").at(-1)) {
      performance.measure("floor-event-to-highlight", "floor-event-in", "floor-highlight");
    }
    const card = node.closest(".graph-card");
    if (card) {
      const r = node.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollTo({
        left: card.scrollLeft + r.left - c.left - c.width / 2 + r.width / 2,
        behavior: reduce ? "auto" : "smooth",
      });
    }
  }, [activeState]);

  const graphWidth = Number(graph.viewBox.split(" ")[2]) || 620;
  return (
    <div className="graph-card">
      <svg
        className="graph"
        style={{ width: graphWidth }}
        viewBox={graph.viewBox}
        role="img"
        aria-label="Machine graph"
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0L8 4L0 8z" fill="#3e6b4f" />
          </marker>
          <marker
            id="arrow-cex"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0L8 4L0 8z" fill="#8c2f24" />
          </marker>
        </defs>
        {graph.edges.map((edge) => {
          const isCex = cexEdges.has(edge.key);
          return (
            <g key={edge.key}>
              <path
                className={`edge${isCex ? " cex" : ""}`}
                data-cex={isCex ? "true" : "false"}
                d={edge.d}
                markerEnd={`url(#${isCex ? "arrow-cex" : "arrow"})`}
              />
              <text
                className={`edge-label${isCex ? " cex" : ""}`}
                x={edge.text.x}
                y={edge.text.y}
              >
                {edge.label}
              </text>
            </g>
          );
        })}
        {graph.nodes.map((node) => {
          const isActive = active.has(node.id);
          const isCex = cexStates.has(node.id);
          const isInitial = node.id === graph.initial;
          if (node.kind === "anchor") {
            return (
              <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
                <rect
                  className="anchor"
                  x={-graph.box.w / 2}
                  y={-graph.box.h / 2}
                  width={graph.box.w}
                  height={graph.box.h}
                  rx={12}
                />
                <text className="state-label" y={1}>
                  {node.label}
                </text>
              </g>
            );
          }
          return (
            <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
              <rect
                className={`state${isActive ? " active" : ""}${isCex ? " cex" : ""}${isInitial ? " initial" : ""}`}
                data-state={node.id}
                data-active={isActive ? "true" : "false"}
                data-cex={isCex ? "true" : "false"}
                x={-graph.box.w / 2}
                y={-graph.box.h / 2}
                width={graph.box.w}
                height={graph.box.h}
                rx={14}
              />
              <text className="state-label" y={1}>
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function TrailView({ lines }: { lines: readonly TrailLine[] }) {
  const newest = lines.at(-1)?.seq;
  return (
    <ol className="trail">
      {[...lines].reverse().map((line) => (
        <li key={line.seq} data-kind={line.kind} data-newest={line.seq === newest ? "true" : "false"}>
          <span className="seq">#{line.seq}</span>
          <span className="text">{line.text}</span>
        </li>
      ))}
    </ol>
  );
}

function useSession(): SessionWire & { connected: boolean; error: string | null } {
  const [machines, setMachines] = useState<MachineSummary[]>([]);
  const [actors, setActors] = useState<LiveActor[]>([]);
  const [events, setEvents] = useState<InspectEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let closed = false;
    let retry: number | null = null;

    function apply(body: SessionWire) {
      performance.mark("floor-event-in");
      setMachines(body.machines);
      setActors(body.actors);
      setEvents(body.events);
      setConnected(true);
      setError(null);
    }

    function connect() {
      const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`;
      socket = new WebSocket(url);
      socket.addEventListener("open", () => setConnected(true));
      socket.addEventListener("message", (message) => {
        try {
          apply(JSON.parse(String(message.data)) as SessionWire);
        } catch {
          setError("Bad session payload");
        }
      });
      socket.addEventListener("close", () => {
        setConnected(false);
        if (closed) return;
        setError("Reconnecting…");
        retry = window.setTimeout(connect, 750);
      });
      socket.addEventListener("error", () => {
        setError("Live feed error");
      });
    }

    void fetch("/api/session")
      .then(async (response) => {
        if (!response.ok) throw new Error(`session ${response.status}`);
        apply((await response.json()) as SessionWire);
      })
      .catch(() => setError("Could not load session"))
      .finally(() => {
        if (!closed) connect();
      });

    return () => {
      closed = true;
      if (retry !== null) window.clearTimeout(retry);
      socket?.close();
    };
  }, []);

  return { machines, actors, events, connected, error };
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(<App />);
