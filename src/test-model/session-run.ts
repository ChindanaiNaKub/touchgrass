import type { MachineConfig } from "../domain/machine.ts";
import type { PathKind } from "./paths.ts";
import { machineConfigFromSession } from "./resolve-machine.ts";
import { propertyTestFromConfig, testPathsFromConfig } from "./run.ts";
import type { TestModelError, TestModelResult } from "./types.ts";

export type SessionFetch = () => Promise<{ ok: boolean; body: unknown }>;

export type PathsArgs = {
  readonly machineId: string;
  readonly sutModule: string;
  readonly kind?: PathKind;
  /** Inline config skips the session lookup (offline / demo). */
  readonly config?: MachineConfig;
};

export type PropertyArgs = {
  readonly machineId: string;
  readonly sutModule: string;
  readonly numberOfRuns?: number;
  readonly maxLength?: number;
  readonly eventTypes?: readonly string[];
  readonly seed?: number;
  readonly config?: MachineConfig;
};

type ResolvedConfig =
  | { readonly ok: true; readonly config: MachineConfig }
  | { readonly ok: false; readonly error: TestModelError };

async function resolveConfig(
  fetchSession: SessionFetch | undefined,
  args: { machineId: string; config?: MachineConfig },
): Promise<ResolvedConfig> {
  if (args.config !== undefined) return { ok: true, config: args.config };
  if (!fetchSession) {
    return {
      ok: false,
      error: {
        code: "bad_input",
        path: "config",
        message: "pass config or a session with the machine registered",
      },
    };
  }
  const session = await fetchSession();
  if (!session.ok) {
    return {
      ok: false,
      error: {
        code: "bad_input",
        path: "session",
        message: "could not read session; is bun run dev up?",
      },
    };
  }
  return machineConfigFromSession(session.body, args.machineId);
}

function toToolBody(result: TestModelResult): { ok: boolean; body: unknown } {
  if (result.ok) return { ok: true, body: { coverage: result.coverage } };
  return { ok: false, body: { error: result.error } };
}

export async function runPathsAgainstSession(
  fetchSession: SessionFetch | undefined,
  args: PathsArgs,
): Promise<{ ok: boolean; body: unknown }> {
  const resolved = await resolveConfig(fetchSession, args);
  if (!resolved.ok) return toToolBody(resolved);
  return toToolBody(
    await testPathsFromConfig({
      config: resolved.config,
      sutModule: args.sutModule,
      kind: args.kind,
    }),
  );
}

export async function runPropertyAgainstSession(
  fetchSession: SessionFetch | undefined,
  args: PropertyArgs,
): Promise<{ ok: boolean; body: unknown }> {
  const resolved = await resolveConfig(fetchSession, args);
  if (!resolved.ok) return toToolBody(resolved);
  return toToolBody(
    await propertyTestFromConfig({
      config: resolved.config,
      sutModule: args.sutModule,
      numberOfRuns: args.numberOfRuns,
      maxLength: args.maxLength,
      eventTypes: args.eventTypes,
      seed: args.seed,
    }),
  );
}
