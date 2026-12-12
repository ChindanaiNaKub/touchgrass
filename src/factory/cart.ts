export type Line = {
  sku: string;
  unitCents: number;
  qty: number;
};

export function subtotal(lines: readonly Line[]): number {
  return lines.reduce((sum, line) => sum + line.unitCents * line.qty, 0);
}

// Demo specimen. The planted branch is what Tear is here to shrink.
export function quote(lines: readonly Line[], percentOff: number): number {
  const total = subtotal(lines);
  if (percentOff <= 0) return total;
  // planted: a full discount still leaves one cent
  if (percentOff >= 100) return total > 0 ? 1 : 0;
  return total - Math.floor((total * percentOff) / 100);
}

export function quoteFixed(lines: readonly Line[], percentOff: number): number {
  const total = subtotal(lines);
  if (percentOff <= 0) return total;
  if (percentOff >= 100) return 0;
  return total - Math.floor((total * percentOff) / 100);
}
