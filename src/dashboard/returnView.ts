import { quote, subtotal, type Line } from "../factory/cart.ts";
import type { PublicHit, RunSnapshot } from "../domain/snapshot.ts";

export type SourceLine = { text: string; tone: "plain" | "held" | "fail" };

export type ReturnBranch = {
  id: "empty" | "none" | "partial" | "full-zero" | "full-money";
  title: string;
  detail: string;
  tone: "held" | "failed";
};

export type TearShrink = {
  trials: number;
  runs: number;
  input: string;
  got: string;
  want: string;
  token: string;
};

export type ReturnView = {
  prompt: string;
  file: "src/factory/cart.ts";
  source: SourceLine[];
  branches: ReturnBranch[];
  tear: TearShrink | null;
};

type BranchId = ReturnBranch["id"];

type BranchSpec = {
  id: BranchId;
  title: string;
  lines: readonly Line[];
  percentOff: number;
};

const branches: readonly BranchSpec[] = [
  { id: "empty", title: "Empty cart", lines: [], percentOff: 100 },
  {
    id: "none",
    title: "No discount",
    lines: [{ sku: "seed", unitCents: 10, qty: 2 }],
    percentOff: 0,
  },
  {
    id: "partial",
    title: "Partial discount",
    lines: [{ sku: "seed", unitCents: 10, qty: 2 }],
    percentOff: 25,
  },
  {
    id: "full-zero",
    title: "Full discount, nothing owed",
    lines: [{ sku: "seed", unitCents: 0, qty: 3 }],
    percentOff: 100,
  },
  {
    id: "full-money",
    title: "Full discount, money in the cart",
    lines: [{ sku: "seed", unitCents: 1, qty: 1 }],
    percentOff: 100,
  },
];

const quoteSource = [
  "export function quote(lines: readonly Line[], percentOff: number): number {",
  "  const total = subtotal(lines);",
  "  if (percentOff <= 0) return total;",
  "  // planted: a full discount still leaves one cent",
  "  if (percentOff >= 100) return total > 0 ? 1 : 0;",
  "  return total - Math.floor((total * percentOff) / 100);",
  "}",
];

export function returnViewOf(snap: RunSnapshot | null, prompt: string): ReturnView | null {
  const hit = snap?.verification[0];
  if (!snap || !hit) return null;
  if (snap.stage !== "done" && snap.stage !== "failed") return null;
  const failed = hit.status === "shrunk_failure";
  return {
    prompt,
    file: "src/factory/cart.ts",
    source: quoteSource.map((text) => ({
      text,
      tone: failed && text.includes("percentOff >= 100") ? "fail" : "held",
    })),
    branches: branches.map((branch) => judge(branch)),
    tear: failed ? tearOf(hit) : null,
  };
}

function judge(branch: BranchSpec): ReturnBranch {
  const total = subtotal(branch.lines);
  const got = quote(branch.lines, branch.percentOff);
  const held = ruleHolds(branch, total, got);
  return {
    id: branch.id,
    title: branch.title,
    tone: held ? "held" : "failed",
    detail: held ? heldDetail(branch, total, got) : failedDetail(got),
  };
}

function ruleHolds(branch: BranchSpec, total: number, got: number): boolean {
  if (branch.id === "partial") return got >= 0 && got <= total;
  if (branch.percentOff === 0) return got === total;
  return got === 0;
}

function heldDetail(branch: BranchSpec, total: number, got: number): string {
  if (branch.id === "empty") return `Total ${total}. Quote returned ${got}.`;
  if (branch.id === "none") return `0 percent off returned the subtotal, ${got}.`;
  if (branch.id === "partial") return `${branch.percentOff} percent off returned ${got}, inside 0 to ${total}.`;
  if (branch.id === "full-zero") return `100 percent off on a ${total} total returned ${got}.`;
  return `100 percent off returned ${got}.`;
}

function failedDetail(got: number): string {
  return `100 percent off must return 0. This branch returns ${got} when the total is above 0.`;
}

function tearOf(hit: PublicHit): TearShrink {
  const sample = readSample(hit.counterexample);
  if (!sample) {
    return { trials: hit.shrinkTrials, runs: hit.runs, input: hit.counterexample, got: "", want: "", token: hit.replay };
  }
  const got =
    sample.qty === undefined
      ? ""
      : `quote returned ${quote([{ sku: "seed", unitCents: sample.unitCents, qty: sample.qty }], sample.percentOff)}`;
  const qty = sample.qty === undefined ? "" : `, quantity ${sample.qty}`;
  const money = sample.unitCents === 1 ? "1 cent" : `${sample.unitCents} cents`;
  return {
    trials: hit.shrinkTrials,
    runs: hit.runs,
    input: `${money}${qty}, ${sample.percentOff} percent off`,
    got,
    want: sample.percentOff === 100 ? "the rule wants 0" : "",
    token: hit.replay,
  };
}

function readSample(text: string): { unitCents: number; qty?: number; percentOff: number } | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    if (!("unitCents" in value) || !("percentOff" in value)) return null;
    const { unitCents, percentOff, qty } = value as { unitCents: unknown; percentOff: unknown; qty?: unknown };
    if (typeof unitCents !== "number" || typeof percentOff !== "number") return null;
    if (qty !== undefined && typeof qty !== "number") return null;
    return { unitCents, percentOff, qty: typeof qty === "number" ? qty : undefined };
  } catch {
    return null;
  }
}
