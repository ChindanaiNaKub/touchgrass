import { expect, test } from "bun:test";
import { quoteFixed, type Line } from "../factory/cart.ts";
import type { RunSnapshot } from "../domain/snapshot.ts";
import { returnViewOf } from "./returnView.ts";

const fullMoney: Line = { sku: "seed", unitCents: 1, qty: 1 };

test("a shrunk coupon check shows the failing branch and the line in cart.ts", async () => {
  const view = returnViewOf(
    snap({
      verification: [
        {
          property: "A coupon quote stays inside the subtotal",
          status: "shrunk_failure",
          counterexample: '{"unitCents":1,"qty":1,"percentOff":100}',
          replay: "tpbt1_test",
          runs: 0,
          shrinkTrials: 16,
        },
      ],
    }),
    "Check the coupon quote in src/factory/cart.ts",
  );
  expect(view).not.toBeNull();
  if (!view) return;
  expect(view.prompt).toBe("Check the coupon quote in src/factory/cart.ts");
  expect(view.branches.map((branch) => branch.id)).toEqual(["empty", "none", "partial", "full-zero", "full-money"]);
  expect(view.branches.filter((branch) => branch.tone === "failed").map((branch) => branch.id)).toEqual(["full-money"]);
  expect(view.branches.find((branch) => branch.id === "full-money")?.detail).toBe(
    "100 percent off must return 0. This branch returns 1 when the total is above 0.",
  );
  expect(view.tear).toEqual({
    trials: 16,
    runs: 0,
    input: "1 cent, quantity 1, 100 percent off",
    got: "quote returned 1",
    want: "the rule wants 0",
    token: "tpbt1_test",
  });
  const failing = view.source.find((line) => line.tone === "fail");
  expect(failing?.text).toContain("percentOff >= 100");
  const file = await Bun.file(new URL("../factory/cart.ts", import.meta.url)).text();
  expect(file).toContain(failing?.text ?? "");
  for (const line of view.source) expect(file).toContain(line.text.trim());
});

test("a passing hit hides the shrink and still reports the planted branch", () => {
  const view = returnViewOf(
    snap({
      verification: [
        {
          property: "coupon",
          status: "pass",
          counterexample: "",
          replay: "",
          runs: 200,
          shrinkTrials: 0,
        },
      ],
    }),
    "Check the coupon",
  );
  expect(view?.tear).toBeNull();
  expect(view?.source.every((line) => line.tone === "held")).toBe(true);
  expect(view?.branches.find((branch) => branch.id === "full-money")?.tone).toBe("failed");
  expect(quoteFixed([fullMoney], 100)).toBe(0);
});

test("a run with no finished check has no return screen", () => {
  expect(returnViewOf(null, "Check the coupon")).toBeNull();
  expect(
    returnViewOf(
      snap({
        stage: "workers",
        verification: [
          {
            property: "coupon",
            status: "shrunk_failure",
            counterexample: "{}",
            replay: "",
            runs: 0,
            shrinkTrials: 1,
          },
        ],
      }),
      "Check the coupon",
    ),
  ).toBeNull();
});

function snap(patch: Partial<RunSnapshot>): RunSnapshot {
  return {
    runId: "run-1",
    prompt: "check the coupon",
    stage: "done",
    brief: "",
    workers: [],
    synthesis: "",
    promoted: [],
    hypotheses: [],
    verification: [],
    heldBack: 0,
    failure: "",
    trace: [],
    ...patch,
  };
}
