import * as fc from "fast-check";
import type { AnyStateMachine } from "xstate";
import { initialState, stepFrom } from "../domain/actors.ts";
import { edgesOf, type MachineConfig } from "../domain/machine.ts";
import type { SnapshotView } from "../domain/snapshot.ts";
import { transitionKey, valueKey, valuesEqual } from "./observe.ts";
import type {
  ActorEvent,
  Counterexample,
  SutFactory,
  TestCoverage,
  TestModelResult,
} from "./types.ts";

export type PropertyTestOptions = {
  readonly numberOfRuns?: number;
  readonly maxLength?: number;
  /** Event types to sample. Defaults to every edge event on the machine. */
  readonly eventTypes?: readonly string[];
  readonly seed?: number;
};

function eventTypesOf(machine: AnyStateMachine): string[] {
  const edges = edgesOf({ config: machine.config as MachineConfig });
  return [...new Set(edges.map((edge) => edge.event))];
}

function advance(
  machine: AnyStateMachine,
  view: SnapshotView,
  event: ActorEvent,
): SnapshotView | { readonly crashed: string } {
  const step = stepFrom(machine, view, event);
  if (step.kind === "moved") return step.after;
  if (step.kind === "crashed") return { crashed: step.error };
  return view;
}

/**
 * Random event sequences via fast-check. The machine is the oracle; the SUT
 * must match snapshot.value after every event. Failures shrink to a minimal sequence.
 */
export async function runPropertyTest(
  machine: AnyStateMachine,
  createSut: SutFactory,
  options: PropertyTestOptions = {},
): Promise<TestModelResult> {
  const numberOfRuns = options.numberOfRuns ?? 100;
  const maxLength = options.maxLength ?? 20;
  const types = options.eventTypes?.length
    ? [...options.eventTypes]
    : eventTypesOf(machine);

  if (types.length === 0) {
    return {
      ok: false,
      error: {
        code: "bad_input",
        path: "eventTypes",
        message: "machine has no events to sample; pass eventTypes",
      },
    };
  }

  const eventArb = fc.constantFrom(...types).map((type) => ({ type }) as ActorEvent);
  const seqArb = fc.array(eventArb, { maxLength });

  const states = new Set<string>();
  const transitions = new Set<string>();
  let runs = 0;
  let failure: Counterexample | null = null;

  const checked = await fc.check(
    fc.asyncProperty(seqArb, async (events) => {
      runs += 1;
      let view = initialState(machine);
      const sut = await createSut();
      try {
        let previous = view.value;
        states.add(valueKey(previous));
        const initial = await Promise.resolve(sut.read());
        if (!valuesEqual(previous, initial)) {
          failure = {
            code: "counterexample",
            events: [],
            expected: previous,
            actual: initial,
          };
          return false;
        }

        for (let i = 0; i < events.length; i += 1) {
          const event = events[i]!;
          const next = advance(machine, view, event);
          if (!("status" in next)) {
            failure = {
              code: "counterexample",
              events: events.slice(0, i + 1),
              expected: `oracle ok`,
              actual: `oracle crashed: ${next.crashed}`,
            };
            return false;
          }
          view = next;
          await sut.send(event);
          const expected = view.value;
          const actual = await Promise.resolve(sut.read());
          states.add(valueKey(expected));
          transitions.add(transitionKey(previous, event.type, expected));
          if (!valuesEqual(expected, actual)) {
            failure = {
              code: "counterexample",
              events: events.slice(0, i + 1),
              expected,
              actual,
            };
            return false;
          }
          previous = expected;
        }
        return true;
      } finally {
        await sut.dispose?.();
      }
    }),
    {
      numRuns: numberOfRuns,
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
    },
  );

  if (!checked.failed) {
    const coverage: TestCoverage = {
      paths: 0,
      states: [...states].sort(),
      transitions: [...transitions].sort(),
      runs,
    };
    return { ok: true, coverage };
  }

  if (failure) return { ok: false, error: failure };

  const shrunk = Array.isArray(checked.counterexample)
    ? (checked.counterexample[0] as ActorEvent[])
    : [];
  return {
    ok: false,
    error: {
      code: "counterexample",
      events: shrunk,
      expected: null,
      actual: null,
    },
  };
}
