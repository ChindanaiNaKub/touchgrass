import { createSessionClient } from "./client.ts";
import { parseArgs } from "./parse.ts";
import { runCommand, runParseFailure } from "./run.ts";

if (import.meta.main) {
  const parsed = await parseArgs(Bun.argv.slice(2));
  if (!parsed.ok) {
    const failed = runParseFailure(parsed.error);
    if (failed.stderr) await Bun.write(Bun.stderr, failed.stderr);
    process.exit(failed.exitCode);
  }

  const result = await runCommand(parsed.command, createSessionClient());
  if (result.stdout) await Bun.write(Bun.stdout, result.stdout);
  if (result.stderr) await Bun.write(Bun.stderr, result.stderr);
  process.exit(result.exitCode);
}
