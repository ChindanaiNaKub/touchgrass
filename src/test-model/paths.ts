import type { AnyStateMachine } from "xstate";
import { getShortestPaths, getSimplePaths } from "xstate/graph";
import { snapshotValue, transitionKey, valueKey, valuesEqual } from "./observe.ts";
import type {
  ActorEvent,
  SutFactory,
  TestCoverage,
  TestModelResult,
} from "./types.ts";

export type PathKind = "shortest" | "simple";

type GraphPath = {
  readonly state: { value: unknown };
  readonly steps: readonly {
    readonly state: { value: unknown };
    readonly event: { type: string } & Record<string, unknown>;
  }[];
};

function pathLabel(path: GraphPath): string {
  const events = path.steps
    .map((step) => step.event.type)
    .filter((type) => type !== "xstate.init");
  return `Reaches ${valueKey(path.state.value)}: ${["xstate.init", ...events].join(" → ")}`;
}

function collectPaths(machine: AnyStateMachine, kind: PathKind): GraphPath[] {
  const paths = kind === "simple" ? getSimplePaths(machine) : getShortestPaths(machine);
  return paths as GraphPath[];
}

/** Walk every graph path, drive a fresh SUT, compare read() to each step's state value. */
export async function runTestPaths(
  machine: AnyStateMachine,
  createSut: SutFactory,
  options: { readonly kind?: PathKind } = {},
): Promise<TestModelResult> {
  const kind = options.kind ?? "shortest";
  const paths = collectPaths(machine, kind);
  const states = new Set<string>();
  const transitions = new Set<string>();

  for (const path of paths) {
    const sut = await createSut();
    try {
      let previous: unknown | undefined;
      const sent: ActorEvent[] = [];

      for (const step of path.steps) {
        const event = step.event as ActorEvent;
        if (event.type !== "xstate.init") {
          await sut.send(event);
          sent.push(event);
        }

        const expected = snapshotValue(step.state);
        const actual = await Promise.resolve(sut.read());
        if (!valuesEqual(expected, actual)) {
          return {
            ok: false,
            error: {
              code: "counterexample",
              events: sent,
              expected,
              actual,
              path: pathLabel(path),
            },
          };
        }

        states.add(valueKey(expected));
        if (previous !== undefined && event.type !== "xstate.init") {
          transitions.add(transitionKey(previous, event.type, expected));
        }
        previous = expected;
      }
    } finally {
      await sut.dispose?.();
    }
  }

  const coverage: TestCoverage = {
    paths: paths.length,
    states: [...states].sort(),
    transitions: [...transitions].sort(),
  };
  return { ok: true, coverage };
}
