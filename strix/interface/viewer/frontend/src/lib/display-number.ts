// Pure formatter for finding display numbers in the local viewer.
export function formatArcxId(num: number): string {
  return `ARCX-${num}`;
}

/** Format an integer with locale thousands separators (e.g. 68339486 -> "68,339,486"). */
export function formatNumber(num: number): string {
  return new Intl.NumberFormat("en-US").format(num);
}
