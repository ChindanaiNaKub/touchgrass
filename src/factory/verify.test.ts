import { expect, test } from "bun:test";
import { quoteFixed } from "./cart.ts";
import { checkCoupon, verifyQuote } from "./verify.ts";

test("Tear shrinks the planted full-discount bug", () => {
  const hit = verifyQuote();
  expect(hit.status).toBe("shrunk_failure");
  expect(hit.counterexample).toContain("100");
  expect(hit.replay.startsWith("tpbt")).toBe(true);
  expect(hit.shrinkTrials).toBeGreaterThan(0);
});

test("the same property passes once the discount clears the total", () => {
  const hit = checkCoupon(quoteFixed);
  expect(hit.status).toBe("pass");
  expect(hit.runs).toBeGreaterThan(0);
});
