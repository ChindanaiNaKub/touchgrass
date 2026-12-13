import { createMachine, type AnyStateMachine } from "xstate";
import { messageOf } from "./snapshot.ts";

export type MachineConfig = AnyStateMachine["config"];

export type MachineEdge = { from: string; event: string; to: string };

export type CompiledMachine =
  | { readonly ok: true; readonly machine: AnyStateMachine }
  | { readonly ok: false; readonly message: string };

/**
 * Compiles once at registration. The domain's only cast sits here.
 * A local shape, not Result, so session.ts can import this module without a cycle.
 */
export function compileMachine(config: MachineConfig): CompiledMachine {
  const live = livenessAt(config, []);
  if (live) {
    return {
      ok: false,
      message: `${live} is not supported: PR-1 actors are event-driven and keep no liveness between calls.`,
    };
  }
  try {
    return { ok: true, machine: createMachine(config as Parameters<typeof createMachine>[0]) };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

/** Local shape, so the compile failure message names the field that breaks the rule. */
function livenessAt(node: unknown, path: readonly string[]): string | null {
  if (!isRecord(node)) return null;
  for (const key of ["after", "invoke"] as const) {
    if (node[key] !== undefined) return [...path, key].join(".");
  }
  if (!isRecord(node.states)) return null;
  for (const [name, child] of Object.entries(node.states)) {
    const found = livenessAt(child, [...path, name]);
    if (found) return found;
  }
  return null;
}

/** Pure graph projection. */
export function edgesOf(machine: { config: MachineConfig }): MachineEdge[] {
  const edges: MachineEdge[] = [];
  for (const [event, handler] of Object.entries(machine.config.on ?? {})) {
    for (const to of targetsOf(handler)) edges.push({ from: "*", event, to });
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

type TransitionTarget = { target?: string | undefined } | string;

function targetsOf(handler: unknown): string[] {
  const list = Array.isArray(handler) ? handler : [handler];
  const names: string[] = [];
  for (const item of list) {
    if (typeof item === "string") names.push(item.replace(/^\./, ""));
    else if (isRecord(item) && typeof item.target === "string") names.push(item.target.replace(/^\./, ""));
  }
  return names;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
