import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { InspectEvent, LiveActor, MachineSummary } from "../domain/session.ts";
import { projectFloor, type FloorGraph, type TrailLine } from "./graph.ts";
import "./floor.css";

type SessionWire = {
  machines: MachineSummary[];
  actors: LiveActor[];
  events: InspectEvent[];
};

function App() {
  const session = useSession();
  const floor = projectFloor(session.machines, session.actors, session.events);
  const connected = session.connected;

  return (
    <main className="page" data-active-state={floor.activeState ?? ""}>
      <p className="brand">TouchGrass</p>
      <p className="lede">
        Local machine floor. Drive an actor over MCP or HTTP and watch the live state and trail
        update here.
      </p>
      <p className={`meta${connected ? "" : " status-error"}`}>
        {connected
          ? floor.actor
            ? `${floor.actor.machineId} · ${floor.actor.id} · ${floor.activeState ?? "—"}`
            : "Waiting for an actor"
          : session.error ?? "Connecting…"}
      </p>

      <section className="floor">
        <div className="panel">
          <h2>Machine</h2>
          {floor.graph ? (
            <GraphView
              graph={floor.graph}
              active={floor.active}
              activeState={floor.activeState}
            />
          ) : (
            <p className="empty">Register a machine and create an actor to draw the graph.</p>
          )}
        </div>
        <div className="panel">
          <h2>Trail</h2>
          {floor.trail.length > 0 ? <TrailView lines={floor.trail} /> : <p className="empty">No events yet.</p>}
        </div>
      </section>
    </main>
  );
}

function GraphView({
  graph,
  active,
  activeState,
}: {
  graph: FloorGraph;
  active: ReadonlySet<string>;
  activeState: string | null;
}) {
  useEffect(() => {
    if (!activeState) return;
    if (!document.querySelector(`[data-state="${activeState}"]`)) return;
    performance.mark("floor-highlight");
    if (performance.getEntriesByName("floor-event-in").at(-1)) {
      performance.measure("floor-event-to-highlight", "floor-event-in", "floor-highlight");
    }
  }, [activeState]);

  return (
    <div className="graph-card">
      <svg className="graph" viewBox={graph.viewBox} role="img" aria-label="Machine graph">
        {graph.edges.map((edge) => (
          <g key={edge.key}>
            <path className="edge" d={edge.d} />
            <text className="edge-label" x={edge.text.x} y={edge.text.y}>
              {edge.label}
            </text>
          </g>
        ))}
        {graph.nodes.map((node) => {
          const isActive = active.has(node.id);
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
                className={`state${isActive ? " active" : ""}${isInitial ? " initial" : ""}`}
                data-state={node.id}
                data-active={isActive ? "true" : "false"}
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
          <span className="kind">{line.kind}</span>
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
