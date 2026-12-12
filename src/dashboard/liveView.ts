import { edgesOf, swarmMachine, workerMachine } from "../domain/machine.ts";
import type { PublicHit, RunSnapshot } from "../domain/snapshot.ts";

export type GraphEdge = { from: string; event: string; to: string };

export type GraphNode = { id: string; x: number; y: number };

export type Graph = { viewBox: string; nodes: GraphNode[]; edges: GraphEdge[] };

export type BoardLine = {
  id: string;
  voice: "scout" | "worker" | "synthesis" | "tear" | "run";
  title: string;
  body: string;
  tone: "note" | "ruled-out" | "fail" | "pass";
};

const workerStates = ["queued", "running", "fulfilled", "rejected"] as const;

export type WorkerCounts = Record<(typeof workerStates)[number], number>;

export function swarmGraph(): Graph {
  return {
    viewBox: "0 0 820 280",
    nodes: [
      { id: "idle", x: 70, y: 100 },
      { id: "scout", x: 200, y: 100 },
      { id: "workers", x: 350, y: 100 },
      { id: "synthesis", x: 510, y: 100 },
      { id: "verification", x: 680, y: 60 },
      { id: "done", x: 680, y: 160 },
      { id: "failed", x: 350, y: 220 },
    ],
    edges: namedEdges(swarmMachine),
  };
}

export function workerGraph(): Graph {
  return {
    viewBox: "0 0 520 88",
    nodes: [
      { id: "queued", x: 52, y: 44 },
      { id: "running", x: 180, y: 44 },
      { id: "fulfilled", x: 320, y: 44 },
      { id: "rejected", x: 452, y: 44 },
    ],
    edges: namedEdges(workerMachine),
  };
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
