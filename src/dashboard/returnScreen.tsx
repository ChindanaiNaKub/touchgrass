import type { ReturnBranch, ReturnView } from "./returnView.ts";

export function CheckWaiting({ prompt, detail }: { prompt: string; detail: string }) {
  return (
    <section className="return-screen" aria-live="polite">
      <p className="eyebrow">You left this</p>
      <h1>{prompt}</h1>
      {detail ? <p className="detail">{detail}</p> : null}
    </section>
  );
}

export function CheckScreen({ view }: { view: ReturnView }) {
  return (
    <section className="return-screen" aria-label="Checked quote">
      <p className="eyebrow">You left this</p>
      <h1>{view.prompt}</h1>
      <p className="left">Each box is a branch of quote. The clay box is the one that fails.</p>
      <div className="check-stack">
        <pre className="quote-source">
          <span className="file">{view.file}</span>
          {view.source.map((line) => (
            <span key={line.text} className={line.tone === "fail" ? "fail-line" : "held-line"}>
              {line.text}
              {"\n"}
            </span>
          ))}
        </pre>
        <QuoteMachine branches={view.branches} tear={view.tear} />
      </div>
    </section>
  );
}

const shortLabel: Record<ReturnBranch["id"], string> = {
  empty: "Empty",
  none: "0% off",
  partial: "Partial",
  "full-zero": "100% on 0",
  "full-money": "Leaves 1",
};

function QuoteMachine({ branches, tear }: { branches: ReturnBranch[]; tear: ReturnView["tear"] }) {
  const quote = { x: 118, y: 168 };
  const box = { w: 148, h: 46 };
  const branchX = 430;
  const rows = branches.map((branch, index) => ({
    branch,
    x: branchX,
    y: 36 + index * 64,
  }));
  const failed = branches.find((branch) => branch.tone === "failed");
  return (
    <div className="quote-machine">
      <svg className="graph" viewBox="0 0 620 340" role="img" aria-label="Branches of quote">
        <defs>
          <marker id="quote-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
            <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="context-stroke" />
          </marker>
        </defs>
        {rows.map((row) => {
          const stop = row.branch.tone === "failed";
          const d = `M ${quote.x + box.w / 2} ${quote.y} C 250 ${quote.y} 300 ${row.y} ${row.x - box.w / 2} ${row.y}`;
          return (
            <path
              key={row.branch.id}
              className={stop ? "edge tone-stop" : "edge tone-forward"}
              d={d}
              markerEnd="url(#quote-arrow)"
            />
          );
        })}
        <g className="state kind-work">
          <rect x={quote.x - box.w / 2} y={quote.y - box.h / 2} width={box.w} height={box.h} rx="12" />
          <text x={quote.x} y={quote.y}>
            quote
          </text>
        </g>
        {rows.map((row) => {
          const stop = row.branch.tone === "failed";
          return (
            <g key={row.branch.id} className={stop ? "state kind-bad live" : "state kind-good live"}>
              <rect x={row.x - box.w / 2} y={row.y - box.h / 2} width={box.w} height={box.h} rx="12" />
              <text x={row.x} y={row.y}>
                {shortLabel[row.branch.id]}
              </text>
            </g>
          );
        })}
      </svg>
      {failed ? <p className="detail">{failed.detail}</p> : <p className="detail">Every branch held.</p>}
      {tear ? <TearNote tear={tear} /> : null}
    </div>
  );
}

function TearNote({ tear }: { tear: NonNullable<ReturnView["tear"]> }) {
  const chips = [tear.input, tear.got, tear.want, tear.token].filter(Boolean);
  const runs = tear.runs > 0 ? ` ${tear.runs} runs.` : "";
  const trials = tear.trials === 1 ? "1 shrink trial." : `${tear.trials} shrink trials.`;
  return (
    <div className="tear-block">
      <span className="mark">Tear shrink</span>
      <p>
        {trials}
        {runs}
      </p>
      <div className="case-row">
        {chips.map((chip) => (
          <span key={chip} className={chip === tear.want ? "want" : undefined}>
            {chip}
          </span>
        ))}
      </div>
    </div>
  );
}
