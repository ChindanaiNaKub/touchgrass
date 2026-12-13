import type { Observed } from "./types.ts";

/** Stable string key for coverage sets. */
export function valueKey(value: Observed): string {
  return JSON.stringify(value);
}

export function valuesEqual(left: Observed, right: Observed): boolean {
  return valueKey(left) === valueKey(right);
}

export function snapshotValue(state: { value: unknown }): Observed {
  return state.value;
}

export function transitionKey(from: Observed, eventType: string, to: Observed): string {
  return `${valueKey(from)} --${eventType}--> ${valueKey(to)}`;
}
