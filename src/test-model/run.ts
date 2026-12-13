import type { AnyStateMachine } from "xstate";
import { compileMachine, type MachineConfig } from "../domain/machine.ts";
import { runTestPaths, type PathKind } from "./paths.ts";
import { runPropertyTest, type PropertyTestOptions } from "./property.ts";
import { loadSutFactory } from "./sut.ts";
import type { SutFactory, TestModelError, TestModelResult } from "./types.ts";

export type RunPathsInput = {
  readonly config: MachineConfig;
  readonly sutModule: string;
  readonly kind?: PathKind;
};

export type RunPropertyInput = {
  readonly config: MachineConfig;
  readonly sutModule: string;
} & PropertyTestOptions;

type Compiled =
  | { readonly ok: true; readonly machine: AnyStateMachine }
  | { readonly ok: false; readonly error: TestModelError };

type LoadedSut =
  | { readonly ok: true; readonly create: SutFactory }
  | { readonly ok: false; readonly error: TestModelError };

function machineFromConfig(config: MachineConfig): Compiled {
  const compiled = compileMachine(config);
  if (!compiled.ok) {
    return { ok: false, error: { code: "machine_invalid", message: compiled.message } };
  }
  return { ok: true, machine: compiled.machine };
}

async function resolveSut(sutModule: string): Promise<LoadedSut> {
  return loadSutFactory(sutModule);
}

/** Compile + load SUT + walk graph paths. */
export async function testPathsFromConfig(input: RunPathsInput): Promise<TestModelResult> {
  const machine = machineFromConfig(input.config);
  if (!machine.ok) return machine;
  const sut = await resolveSut(input.sutModule);
  if (!sut.ok) return sut;
  return runTestPaths(machine.machine, sut.create, { kind: input.kind });
}

/** Compile + load SUT + property-test with fast-check. */
export async function propertyTestFromConfig(input: RunPropertyInput): Promise<TestModelResult> {
  const machine = machineFromConfig(input.config);
  if (!machine.ok) return machine;
  const sut = await resolveSut(input.sutModule);
  if (!sut.ok) return sut;
  return runPropertyTest(machine.machine, sut.create, {
    numberOfRuns: input.numberOfRuns,
    maxLength: input.maxLength,
    eventTypes: input.eventTypes,
    seed: input.seed,
  });
}
