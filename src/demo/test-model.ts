/**
 * Live check for PR-5: path + property tests against the toggle example SUT.
 * No session server required — runs in-process.
 */
import { resolve } from "node:path";
import { machineConfig } from "../test-model/examples/toggle.ts";
import { propertyTestFromConfig, testPathsFromConfig } from "../test-model/run.ts";

const good = resolve(import.meta.dir, "../test-model/examples/toggle.ts");
const bad = resolve(import.meta.dir, "../test-model/examples/toggle-bad.ts");

const goodPaths = await testPathsFromConfig({
  config: machineConfig,
  sutModule: good,
  kind: "shortest",
});
if (!goodPaths.ok) {
  throw new Error(`good paths failed: ${JSON.stringify(goodPaths.error)}`);
}

const goodProp = await propertyTestFromConfig({
  config: machineConfig,
  sutModule: good,
  numberOfRuns: 40,
  maxLength: 10,
  seed: 7,
});
if (!goodProp.ok) {
  throw new Error(`good property failed: ${JSON.stringify(goodProp.error)}`);
}

const badPaths = await testPathsFromConfig({
  config: machineConfig,
  sutModule: bad,
});
if (badPaths.ok || badPaths.error.code !== "counterexample") {
  throw new Error(`bad paths should counterexample, got ${JSON.stringify(badPaths)}`);
}

console.log(
  `ok: coverage=${JSON.stringify(goodPaths.coverage)} property_runs=${goodProp.coverage.runs} bad_events=${JSON.stringify(badPaths.error.events)}`,
);
