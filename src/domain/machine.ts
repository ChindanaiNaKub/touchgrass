import { assign, createActor, setup, type AnyStateMachine, type SnapshotFrom } from "xstate";
import {
  isStage,
  type Claim,
  type RunContext,
  type Stage,
  type SwarmEvent,
  type WorkerStatus,
} from "./types.ts";

const blank: RunContext = {
  runId: "",
  prompt: "",
  brief: "",
  workers: [],
  synthesis: "",
  promoted: [],
  hypotheses: [],
  verification: [],
  failure: "",
};

function stepStatus(status: WorkerStatus, event: { type: "START" | "FULFILL" | "REJECT" }): WorkerStatus {
  const snapshot = workerMachine.resolveState({ value: status, context: { error: "" } });
  const actor = createActor(workerMachine, { snapshot });
  actor.start();
  actor.send(event);
  const next = actor.getSnapshot().value;
  return typeof next === "string" ? (next as WorkerStatus) : status;
}

export const workerMachine = setup({
  types: { context: {} as { error: string } },
}).createMachine({
  id: "worker",
  initial: "queued",
  context: { error: "" },
  states: {
    queued: { on: { START: "running" } },
    running: {
      on: {
        FULFILL: "fulfilled",
        REJECT: "rejected",
      },
    },
    fulfilled: { type: "final" },
    rejected: { type: "final" },
  },
});

export const swarmMachine = setup({
  types: {
    context: {} as RunContext,
    events: {} as SwarmEvent,
  },
  guards: {
    skipScout: ({ event }) => event.type === "START" && event.skipScout,
    needsVerification: ({ event }) => event.type === "SYNTH_DONE" && event.needsVerification,
    allSettled: ({ context }) =>
      context.workers.every((worker) => worker.status === "fulfilled" || worker.status === "rejected"),
  },
  actions: {
    openRun: assign(({ event }) => {
      if (event.type !== "START") return {};
      return {
        ...blank,
        runId: event.runId,
        prompt: event.prompt,
        workers: event.workers.map((worker) => ({
          id: worker.id,
          angle: worker.angle,
          status: "queued" as const,
          claims: [],
          error: "",
        })),
      };
    }),
    saveBrief: assign(({ event }) => {
      if (event.type !== "SCOUT_DONE") return {};
      return { brief: event.brief };
    }),
    markRunning: assign(({ context, event }) => {
      if (event.type !== "WORKER_STARTED") return {};
      return {
        workers: context.workers.map((worker) =>
          worker.id === event.id ? { ...worker, status: stepStatus(worker.status, { type: "START" }) } : worker,
        ),
      };
    }),
    fulfill: assign(({ context, event }) => {
      if (event.type !== "WORKER_FULFILLED") return {};
      return {
        workers: context.workers.map((worker) => {
          if (worker.id !== event.id) return worker;
          const status = stepStatus(worker.status, { type: "FULFILL" });
          if (status === worker.status) return worker;
          const claims: Claim[] = event.claims.map((claim) => ({ ...claim, status: "unverified" }));
          return { ...worker, status, claims };
        }),
      };
    }),
    rejectWorker: assign(({ context, event }) => {
      if (event.type !== "WORKER_REJECTED") return {};
      return {
        workers: context.workers.map((worker) => {
          if (worker.id !== event.id) return worker;
          const status = stepStatus(worker.status, { type: "REJECT" });
          if (status === worker.status) return worker;
          return { ...worker, status, error: event.error };
        }),
      };
    }),
    applySynth: assign(({ event }) => {
      if (event.type !== "SYNTH_DONE") return {};
      return {
        synthesis: event.synthesis,
        promoted: event.promoted.filter(
          (claim) => claim.status === "verified" || claim.status === "contradicted",
        ),
        hypotheses: event.hypotheses.map((claim) => ({ ...claim, status: "hypothesis" as const })),
      };
    }),
    applyVerify: assign(({ event }) => {
      if (event.type !== "VERIFY_DONE") return {};
      return { verification: event.hits };
    }),
    setFailure: assign(({ event }) => {
      if (event.type === "FAIL" || event.type === "SCOUT_FAILED") return { failure: event.reason };
      return {};
    }),
  },
}).createMachine({
  id: "swarm",
  initial: "idle",
  context: blank,
  on: {
    FAIL: { target: ".failed", actions: "setFailure" },
  },
  states: {
    idle: {
      on: {
        START: [
          { guard: "skipScout", target: "workers", actions: "openRun" },
          { target: "scout", actions: "openRun" },
        ],
      },
    },
    scout: {
      on: {
        SCOUT_DONE: { target: "workers", actions: "saveBrief" },
        SCOUT_FAILED: { target: "failed", actions: "setFailure" },
      },
    },
    workers: {
      on: {
        WORKER_STARTED: { actions: "markRunning" },
        WORKER_FULFILLED: { actions: "fulfill" },
        WORKER_REJECTED: { actions: "rejectWorker" },
        WORKERS_SETTLED: { guard: "allSettled", target: "synthesis" },
      },
    },
    synthesis: {
      on: {
        SYNTH_DONE: [
          { guard: "needsVerification", target: "verification", actions: "applySynth" },
          { target: "done", actions: "applySynth" },
        ],
      },
    },
    verification: {
      on: {
        VERIFY_DONE: { target: "done", actions: "applyVerify" },
      },
    },
    done: { type: "final" },
    failed: { type: "final" },
  },
});

export type SwarmSnapshot = SnapshotFrom<typeof swarmMachine>;

type TransitionTarget = { target?: string | undefined } | string;

export type MachineEdge = { from: string; event: string; to: string };

function targetsOf(handler: TransitionTarget | readonly TransitionTarget[]): string[] {
  const list = Array.isArray(handler) ? handler : [handler];
  const names: string[] = [];
  for (const item of list) {
    if (typeof item === "string") names.push(item.replace(/^\./, ""));
    else if (item?.target) names.push(item.target.replace(/^\./, ""));
  }
  return names;
}

export function edgesOf(machine: { config: AnyStateMachine["config"] }): MachineEdge[] {
  const edges: MachineEdge[] = [];
  const rootOn = machine.config.on ?? {};
  for (const [event, handler] of Object.entries(rootOn)) {
    for (const to of targetsOf(handler as TransitionTarget | TransitionTarget[])) {
      edges.push({ from: "*", event, to });
    }
  }
  const states = machine.config.states ?? {};
  for (const [from, state] of Object.entries(states)) {
    const on = (state as { on?: Record<string, TransitionTarget | TransitionTarget[]> }).on ?? {};
    for (const [event, handler] of Object.entries(on)) {
      for (const to of targetsOf(handler)) edges.push({ from, event, to });
    }
  }
  return edges;
}

export function stageOf(snapshot: { value: unknown }): Stage {
  if (typeof snapshot.value !== "string" || !isStage(snapshot.value)) {
    throw new Error(`Unexpected stage ${String(snapshot.value)}`);
  }
  return snapshot.value;
}

export function startSwarm(): SwarmSnapshot {
  const actor = createActor(swarmMachine);
  actor.start();
  return actor.getSnapshot();
}

export function sendSwarm(snapshot: SwarmSnapshot, event: SwarmEvent): SwarmSnapshot {
  const actor = createActor(swarmMachine, { snapshot });
  actor.start();
  actor.send(event);
  return actor.getSnapshot();
}
