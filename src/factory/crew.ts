import { quote } from "./cart.ts";
import type { Angle, Claim, WorkerReport } from "../domain/types.ts";

export type Synthesis = {
  synthesis: string;
  promoted: Claim[];
  hypotheses: Claim[];
  needsVerification: boolean;
};

export async function scoutRepo(): Promise<string> {
  const glob = new Bun.Glob("src/factory/*");
  const files: string[] = [];
  for await (const file of glob.scan(".")) files.push(file);
  files.sort();
  if (files.length === 0) throw new Error("factory folder is empty");
  return files.join(", ");
}

export async function runAngle(angle: Angle): Promise<Claim[]> {
  if (angle === "docs") throw new Error("docs worker stopped");
  const text = await Bun.file("src/factory/cart.ts").text();
  const line = text.split("\n").findIndex((row) => row.includes("planted:")) + 1;
  const evidence = `src/factory/cart.ts:${line}`;
  if (angle === "implementation") {
    return [{ id: "impl", text: "Full discount branch is marked planted", evidence, status: "unverified" }];
  }
  if (angle === "tests") {
    return [{ id: "tests", text: "100% off already yields 0", evidence, status: "unverified" }];
  }
  if (angle === "edge") {
    return [{ id: "edge", text: "An empty cart quotes 0", evidence: "quote([], 0)", status: "unverified" }];
  }
  return [{ id: "perf", text: "Quote walks the lines once", evidence, status: "unverified" }];
}

export async function synthesize(reports: readonly WorkerReport[]): Promise<Synthesis> {
  const empty = quote([], 0);
  const zero = quote([{ sku: "pot", unitCents: 500, qty: 1 }], 0);
  const full = quote([{ sku: "pot", unitCents: 500, qty: 1 }], 100);
  const promoted: Claim[] = [];
  const hypotheses: Claim[] = [];
  if (empty === 0) {
    promoted.push({
      id: "empty",
      text: "An empty cart quotes 0",
      evidence: "quote([], 0) = 0",
      status: "verified",
    });
  }
  if (zero === 500) {
    promoted.push({
      id: "zero",
      text: "Zero percent off leaves the subtotal",
      evidence: "quote(500¢, 0%) = 500",
      status: "verified",
    });
  }
  if (full !== 0) {
    hypotheses.push({
      id: "full",
      text: "100% off still leaves a remainder",
      evidence: `quote(500¢, 100%) = ${full}`,
      status: "hypothesis",
    });
  }
  const notes = reports.reduce((sum, report) => sum + report.claims.length, 0);
  const stopped = reports.filter((report) => report.status === "rejected").map((report) => report.angle);
  const synthesis = [
    `Read ${notes} worker notes and held them back.`,
    stopped.length > 0 ? `${stopped.join(", ")} stopped. The rest settled.` : "Every worker settled.",
    hypotheses.length > 0
      ? "Spot checks passed for an empty cart and a zero discount. A full discount still leaves a remainder, so Tear runs."
      : "Spot checks passed. Nothing risky enough to verify.",
  ].join(" ");
  return { synthesis, promoted, hypotheses, needsVerification: hypotheses.length > 0 };
}
