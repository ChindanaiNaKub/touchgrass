import type { AnyMachineSnapshot, StateValue } from "xstate";

export type ActorEvent = { type: string } & Record<string, unknown>;

export type JsonObject = Record<string, unknown>;

type SnapshotBody = {
  /** XState state value, verbatim. A string for atomic machines, an object for parallel ones. */
  value: StateValue;
  /** Active leaf state paths, dot-joined ("review.notes"). */
  active: string[];
  /** Machine context, verbatim. Keeping it JSON-safe is the machine author's contract. */
  context: JsonObject;
  /** State tags, projected from XState's Set to an array. */
  tags: string[];
};

/** The only snapshot shape callers see. `stopped` never reaches a view. */
export type SnapshotView =
  | (SnapshotBody & { status: "active" })
  | (SnapshotBody & { status: "done"; output: unknown })
  | (SnapshotBody & { status: "error"; error: string });

export function statePaths(value: StateValue): string[] {
  if (typeof value === "string") return [value];
  const paths: string[] = [];
  for (const [name, child] of Object.entries(value)) {
    if (child === undefined) continue;
    for (const path of statePaths(child)) paths.push(`${name}.${path}`);
  }
  return paths;
}

export function toSnapshotView(snapshot: AnyMachineSnapshot): SnapshotView {
  const body: SnapshotBody = {
    value: snapshot.value,
    active: statePaths(snapshot.value),
    context: snapshot.context ?? {},
    tags: [...snapshot.tags],
  };
  if (snapshot.status === "error") return { ...body, status: "error", error: messageOf(snapshot.error) };
  if (snapshot.status === "done") return { ...body, status: "done", output: snapshot.output };
  return { ...body, status: "active" };
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return JSON.stringify(error) ?? "unknown error";
}
