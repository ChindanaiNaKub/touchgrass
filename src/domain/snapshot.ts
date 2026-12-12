import { isAngle, isStage, workerStatuses, type RunContext, type Stage } from "./types.ts";

export type WorkerCard = {
  id: string;
  angle: string;
  status: string;
  heldBack: number;
  error: string;
};

export type PublicClaim = {
  id: string;
  text: string;
  evidence: string;
  status: "verified" | "contradicted" | "hypothesis";
};

export type PublicHit = {
  property: string;
  status: "pass" | "shrunk_failure";
  counterexample: string;
  replay: string;
  runs: number;
  shrinkTrials: number;
};

export type RunSnapshot = {
  runId: string;
  prompt: string;
  stage: Stage;
  brief: string;
  workers: WorkerCard[];
  synthesis: string;
  promoted: PublicClaim[];
  hypotheses: PublicClaim[];
  verification: PublicHit[];
  heldBack: number;
  failure: string;
  trace: string[];
};

export function toSnapshot(stage: Stage, context: RunContext, trace: string[]): RunSnapshot {
  const workers = context.workers.map((worker) => ({
    id: worker.id,
    angle: worker.angle,
    status: worker.status,
    heldBack: worker.claims.length,
    error: worker.error,
  }));
  return {
    runId: context.runId,
    prompt: context.prompt,
    stage,
    brief: context.brief,
    workers,
    synthesis: context.synthesis,
    promoted: context.promoted.flatMap((claim) =>
      claim.status === "verified" || claim.status === "contradicted"
        ? [{ id: claim.id, text: claim.text, evidence: claim.evidence, status: claim.status }]
        : [],
    ),
    hypotheses: context.hypotheses
      .filter((claim) => claim.status === "hypothesis")
      .map((claim) => ({
        id: claim.id,
        text: claim.text,
        evidence: claim.evidence,
        status: "hypothesis" as const,
      })),
    verification: context.verification,
    heldBack: workers.reduce((sum, worker) => sum + worker.heldBack, 0),
    failure: context.failure,
    trace,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readClaim(value: unknown, allowed: Set<string>): PublicClaim | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.text !== "string" || typeof value.evidence !== "string") {
    return null;
  }
  if (typeof value.status !== "string" || !allowed.has(value.status)) return null;
  return {
    id: value.id,
    text: value.text,
    evidence: value.evidence,
    status: value.status as PublicClaim["status"],
  };
}

function readHit(value: unknown): PublicHit | null {
  if (!isRecord(value)) return null;
  if (typeof value.property !== "string" || typeof value.counterexample !== "string" || typeof value.replay !== "string") {
    return null;
  }
  if (value.status !== "pass" && value.status !== "shrunk_failure") return null;
  if (typeof value.runs !== "number" || typeof value.shrinkTrials !== "number") return null;
  return {
    property: value.property,
    status: value.status,
    counterexample: value.counterexample,
    replay: value.replay,
    runs: value.runs,
    shrinkTrials: value.shrinkTrials,
  };
}

export function parseSnapshot(value: unknown): RunSnapshot | null {
  if (!isRecord(value)) return null;
  if (typeof value.runId !== "string" || typeof value.prompt !== "string" || typeof value.stage !== "string") {
    return null;
  }
  if (!isStage(value.stage)) return null;
  if (typeof value.brief !== "string" || typeof value.synthesis !== "string" || typeof value.failure !== "string") {
    return null;
  }
  if (typeof value.heldBack !== "number" || !Array.isArray(value.trace) || !Array.isArray(value.workers)) {
    return null;
  }
  if (!value.trace.every((item) => typeof item === "string")) return null;
  const workers: WorkerCard[] = [];
  for (const item of value.workers) {
    if (!isRecord(item)) return null;
    if (typeof item.id !== "string" || typeof item.angle !== "string" || typeof item.status !== "string") return null;
    if (!isAngle(item.angle)) return null;
    if (!(workerStatuses as readonly string[]).includes(item.status)) return null;
    if (typeof item.heldBack !== "number" || typeof item.error !== "string") return null;
    workers.push({
      id: item.id,
      angle: item.angle,
      status: item.status,
      heldBack: item.heldBack,
      error: item.error,
    });
  }
  if (!Array.isArray(value.promoted) || !Array.isArray(value.hypotheses) || !Array.isArray(value.verification)) {
    return null;
  }
  const promoted: PublicClaim[] = [];
  for (const item of value.promoted) {
    if (!isRecord(item)) return null;
    if (item.status === "unverified") continue;
    const claim = readClaim(item, new Set(["verified", "contradicted"]));
    if (!claim) return null;
    promoted.push(claim);
  }
  const hypotheses: PublicClaim[] = [];
  for (const item of value.hypotheses) {
    if (!isRecord(item)) return null;
    if (item.status === "unverified") continue;
    const claim = readClaim(item, new Set(["hypothesis"]));
    if (!claim) return null;
    hypotheses.push(claim);
  }
  const verification: PublicHit[] = [];
  for (const item of value.verification) {
    const hit = readHit(item);
    if (!hit) return null;
    verification.push(hit);
  }
  return {
    runId: value.runId,
    prompt: value.prompt,
    stage: value.stage,
    brief: value.brief,
    workers,
    synthesis: value.synthesis,
    promoted,
    hypotheses,
    verification,
    heldBack: value.heldBack,
    failure: value.failure,
    trace: value.trace,
  };
}
