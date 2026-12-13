/** Observable value compared between the machine oracle and a SUT. */
export type Observed = unknown;

export type ActorEvent = { readonly type: string } & Record<string, unknown>;

export type SutDriver = {
  readonly send: (event: ActorEvent) => void | Promise<void>;
  readonly read: () => Observed | Promise<Observed>;
  readonly dispose?: () => void | Promise<void>;
};

export type SutFactory = () => SutDriver | Promise<SutDriver>;

export type TestCoverage = {
  readonly paths: number;
  readonly states: readonly string[];
  readonly transitions: readonly string[];
  readonly runs?: number;
};

export type Counterexample = {
  readonly code: "counterexample";
  readonly events: readonly ActorEvent[];
  readonly expected: Observed;
  readonly actual: Observed;
  /** Path description when the failure came from test_paths. */
  readonly path?: string;
};

export type TestModelError =
  | Counterexample
  | { readonly code: "bad_input"; readonly path: string; readonly message: string }
  | { readonly code: "machine_invalid"; readonly message: string }
  | { readonly code: "sut_invalid"; readonly message: string };

export type TestModelResult =
  | { readonly ok: true; readonly coverage: TestCoverage }
  | { readonly ok: false; readonly error: TestModelError };
