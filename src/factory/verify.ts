import { checkProperty, gen, PropertyFailureError } from "@anomaly/tear/pbt";
import { quote, subtotal, type Line } from "./cart.ts";
import type { VerificationHit } from "../domain/types.ts";

const couponInput = gen.record({
  unitCents: gen.int({ min: 0, max: 20 }),
  qty: gen.int({ min: 0, max: 4 }),
  percentOff: gen.int({ min: 0, max: 100 }),
});

type Sample = { unitCents: number; qty: number; percentOff: number };

function assertCoupon(fn: (lines: readonly Line[], percentOff: number) => number, sample: Sample): void {
  const lines = [{ sku: "seed", unitCents: sample.unitCents, qty: sample.qty }];
  const total = subtotal(lines);
  const got = fn(lines, sample.percentOff);
  if (got < 0 || got > total) throw new Error(`quote ${got} left the 0..${total} range`);
  if (sample.percentOff === 0 && got !== total) throw new Error(`zero off returned ${got}`);
  if (sample.percentOff === 100 && got !== 0) throw new Error(`full off left ${got}`);
}

export function checkCoupon(
  fn: (lines: readonly Line[], percentOff: number) => number,
  seed = 7,
): VerificationHit {
  const property = "A coupon quote stays inside the subtotal, and 0% or 100% off hit the ends";
  try {
    const report = checkProperty(
      { maxRuns: 200, seed, failureDir: "none", testId: "coupon-quote" },
      couponInput,
      (sample) => {
        assertCoupon(fn, sample);
      },
    );
    return {
      property,
      status: "pass",
      counterexample: "",
      replay: "",
      runs: report.runs,
      shrinkTrials: 0,
    };
  } catch (err) {
    if (!(err instanceof PropertyFailureError)) throw err;
    const sample = err.minimalArgs[0];
    const counterexample = sample === undefined ? err.message.slice(0, 240) : JSON.stringify(sample);
    return {
      property,
      status: "shrunk_failure",
      counterexample,
      replay: err.token ?? "",
      runs: err.propertyReport?.runs ?? 0,
      shrinkTrials: err.details.shrinkTrials ?? 0,
    };
  }
}

export function verifyQuote(): VerificationHit {
  return checkCoupon(quote);
}
