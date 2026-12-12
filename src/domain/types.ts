export const stages = [
  "idle",
  "scout",
  "workers",
  "synthesis",
  "verification",
  "done",
  "failed",
] as const;

export type Stage = (typeof stages)[number];

export const angles = [
  "implementation",
  "tests",
  "edge",
  "docs",
  "performance",
] as const;

export type Angle = (typeof angles)[number];

export const claimStatuses = [
  "unverified",
  "verified",
  "contradicted",
  "hypothesis",
] as const;

export type ClaimStatus = (typeof claimStatuses)[number];

export type Claim = {
  id: string;
  text: string;
  evidence: string;
  status: ClaimStatus;
};

export const workerStatuses = [
  "queued",
  "running",
  "fulfilled",
  "rejected",
] as const;

export type WorkerStatus = (typeof workerStatuses)[number];

export type WorkerReport = {
  id: string;
  angle: Angle;
  status: WorkerStatus;
  claims: Claim[];
  error: string;
};

export type VerificationHit = {
  property: string;
  status: "pass" | "shrunk_failure";
  counterexample: string;
  replay: string;
  runs: number;
  shrinkTrials: number;
};

export type WorkerSeed = { id: string; angle: Angle };

export type SwarmEvent =
  | { type: "START"; runId: string; prompt: string; skipScout: boolean; workers: WorkerSeed[] }
  | { type: "SCOUT_DONE"; brief: string }
  | { type: "SCOUT_FAILED"; reason: string }
  | { type: "WORKER_STARTED"; id: string }
  | { type: "WORKER_FULFILLED"; id: string; claims: Claim[] }
  | { type: "WORKER_REJECTED"; id: string; error: string }
  | { type: "WORKERS_SETTLED" }
  | {
      type: "SYNTH_DONE";
      synthesis: string;
      promoted: Claim[];
      hypotheses: Claim[];
      needsVerification: boolean;
    }
  | { type: "VERIFY_DONE"; hits: VerificationHit[] }
  | { type: "FAIL"; reason: string };

export type RunContext = {
  runId: string;
  prompt: string;
  brief: string;
  workers: WorkerReport[];
  synthesis: string;
  promoted: Claim[];
  hypotheses: Claim[];
  verification: VerificationHit[];
  failure: string;
};

export function isStage(value: string): value is Stage {
  return (stages as readonly string[]).includes(value);
}

export function isAngle(value: string): value is Angle {
  return (angles as readonly string[]).includes(value);
}
