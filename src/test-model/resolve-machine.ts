import type { MachineConfig } from "../domain/machine.ts";
import type { TestModelError } from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Pull a registered machine's portable config from a GET /api/session body.
 */
export function machineConfigFromSession(
  body: unknown,
  machineId: string,
): { ok: true; config: MachineConfig } | { ok: false; error: TestModelError } {
  if (!isRecord(body) || !Array.isArray(body.machines)) {
    return {
      ok: false,
      error: { code: "bad_input", path: "session", message: "session body missing machines[]" },
    };
  }

  for (const entry of body.machines) {
    if (!isRecord(entry)) continue;
    if (entry.id !== machineId) continue;
    if (!isRecord(entry.config)) {
      return {
        ok: false,
        error: {
          code: "bad_input",
          path: "config",
          message: `machine ${machineId} has no config object`,
        },
      };
    }
    return { ok: true, config: entry.config as MachineConfig };
  }

  return {
    ok: false,
    error: {
      code: "bad_input",
      path: "machineId",
      message: `machine ${machineId} is not registered in the session`,
    },
  };
}
