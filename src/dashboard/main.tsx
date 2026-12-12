import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api } from "../../convex/_generated/api";
import { stages } from "../domain/types.ts";
import { parseSnapshot, type RunSnapshot } from "../domain/snapshot.ts";
import "./floor.css";
const terraceOrder = [
  { id: "scout", name: "Scout", hint: "Map the job" },
  { id: "workers", name: "Workers", hint: "Five angles, two at a time" },
  { id: "synthesis", name: "Synthesis", hint: "One reader, every note" },
  { id: "verification", name: "Tear", hint: "Shrink what is risky" },
] as const;

const statusWord: Record<string, string> = {
  queued: "waiting",
  running: "working",
  fulfilled: "settled",
  rejected: "stopped",
  shrunk: "shrunk",
};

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
  const running = busy;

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
      <p className="eyebrow">Four terraces</p>
      <h1>TouchGrass</h1>
      <p className="leave">Paste a prompt. Go outside. The floor keeps the run.</p>
      <form className="prompt" onSubmit={onSubmit}>
        <label htmlFor="prompt">Prompt</label>
        <textarea id="prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
        <div className="row">
          <button type="submit" disabled={running}>
            {running ? "Swarm is working" : "Start the swarm"}
          </button>
          <span className="chip">{source}</span>
          <span className="live" aria-live="polite">
            {snap ? stageLabel(snap.stage) : "Waiting for a prompt."}
          </span>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
      </form>
      <section className="mound" aria-label="Factory floor">
        <div className="terraces">
          {terraceOrder.map((terrace, index) => (
            <article
              key={terrace.id}
              className={snap?.stage === terrace.id ? "terrace active" : "terrace"}
              style={{ "--step": index } as CSSProperties}
            >
              <h2>{terrace.name}</h2>
              <p className="hint">{terrace.hint}</p>
              <div className="bench">{packets(terrace.id, snap)}</div>
            </article>
          ))}
        </div>
      </section>
      <div className="below">
        <section className="roots-wrap">
          <h2>The run</h2>
          <div className="roots">
            {stages.map((stage) => (
              <span key={stage} className={snap?.stage === stage ? "node now" : "node"}>
                {stage}
              </span>
            ))}
          </div>
        </section>
        <Findings snap={snap} />
      </div>
    </main>
  );
}

function packets(terrace: string, snap: RunSnapshot | null) {
  if (!snap) return null;
  if (terrace === "scout" && snap.stage !== "idle") {
    const status = snap.stage === "scout" ? "running" : snap.stage === "failed" && !snap.brief ? "rejected" : "fulfilled";
    return <Packet name="Scout" status={status} detail={snap.failure && !snap.brief ? snap.failure : "Mapped the factory"} />;
  }
  if (terrace === "workers") {
    return snap.workers.map((worker) => (
      <Packet
        key={worker.id}
        name={worker.angle}
        status={worker.status}
        detail={worker.error || heldLabel(worker.heldBack)}
      />
    ));
  }
  if (terrace === "synthesis" && (snap.synthesis || snap.stage === "synthesis")) {
    const status = snap.stage === "synthesis" ? "running" : "fulfilled";
    return <Packet name="Synthesis" status={status} detail={snap.synthesis || "Reading every note"} />;
  }
  if (terrace === "verification" && (snap.stage === "verification" || snap.verification.length > 0)) {
    const hit = snap.verification[0];
    const status = snap.stage === "verification" ? "running" : hit?.status === "shrunk_failure" ? "shrunk" : "fulfilled";
    return <Packet name="Tear" status={status} detail={hit?.counterexample || "Running the property"} />;
  }
  return null;
}

function Packet({ name, status, detail }: { name: string; status: string; detail: string }) {
  return (
    <article className={`packet ${status}`}>
      <strong>{name}</strong>
      <span className="meta">
        {statusWord[status] ?? status}
        {detail ? ` · ${detail}` : ""}
      </span>
    </article>
  );
}

function Findings({ snap }: { snap: RunSnapshot | null }) {
  if (!snap || (snap.promoted.length === 0 && snap.hypotheses.length === 0 && snap.verification.length === 0 && !snap.failure)) {
    return (
      <section className="findings">
        <h2>Checked</h2>
        <p>Verified lines show up here. Worker notes stay off this bench.</p>
      </section>
    );
  }
  return (
    <section className="findings">
      <h2>Checked</h2>
      {snap.failure ? <p className="form-error">{snap.failure}</p> : null}
      {snap.synthesis ? <p>{snap.synthesis}</p> : null}
      {snap.promoted.map((claim) => (
        <article key={claim.id} className="finding">
          <strong>{claim.text}</strong>
          <p className="mono">{claim.evidence}</p>
        </article>
      ))}
      {snap.hypotheses.map((claim) => (
        <article key={claim.id} className="finding hypothesis">
          <strong>{claim.text}</strong>
          <p className="mono">{claim.evidence}</p>
        </article>
      ))}
      {snap.verification.map((hit) => (
        <article key={hit.property} className={hit.status === "shrunk_failure" ? "finding fail" : "finding"}>
          <strong>{hit.status === "shrunk_failure" ? "Shrunk failure" : "Property passed"}</strong>
          <p>{hit.property}</p>
          {hit.counterexample ? <p className="mono">{hit.counterexample}</p> : null}
          <p className="meta">
            {hit.runs > 0 ? `${hit.runs} runs · ` : ""}
            {hit.shrinkTrials} shrink trials
            {hit.replay ? ` · ${hit.replay}` : ""}
          </p>
        </article>
      ))}
    </section>
  );
}

function heldLabel(count: number): string {
  return count === 1 ? "1 note held" : `${count} notes held`;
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

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
