import { createActor, type AnyStateMachine } from "xstate";
import { messageOf, toSnapshotView, type ActorEvent, type SnapshotView } from "./snapshot.ts";

/**
 * The only module that calls XState's `createActor`. No actor ref outlives the call,
 * which is why a Session is a plain value a transport can hold.
 */

export function initialState(machine: AnyStateMachine, input?: unknown): SnapshotView {
  const actor = createActor(machine, { input });
  actor.subscribe({ error: () => {} });
  try {
    actor.start();
    return toSnapshotView(actor.getSnapshot());
  } finally {
    actor.stop();
  }
}

export type ActorStep =
  | { readonly kind: "moved"; readonly after: SnapshotView }
  | { readonly kind: "unchanged" }
  | { readonly kind: "crashed"; readonly error: string };

/** Resume from a view, apply one event, drop the ref. This is the whole actor lifecycle. */
export function stepFrom(machine: AnyStateMachine, view: SnapshotView, event: ActorEvent): ActorStep {
  let actor;
  try {
    const snapshot = machine.resolveState({ value: view.value, context: view.context });
    actor = createActor(machine, { snapshot });
    // A throwing action lands in the snapshot as status "error"; without a subscriber
    // XState rethrows it on a timer, which would take the process down.
    actor.subscribe({ error: () => {} });
    actor.start();
  } catch (error) {
    return { kind: "crashed", error: messageOf(error) };
  }
  try {
    if (!actor.getSnapshot().can(event)) return { kind: "unchanged" };
    actor.send(event);
    return { kind: "moved", after: toSnapshotView(actor.getSnapshot()) };
  } catch (error) {
    return { kind: "crashed", error: messageOf(error) };
  } finally {
    actor.stop();
  }
}
