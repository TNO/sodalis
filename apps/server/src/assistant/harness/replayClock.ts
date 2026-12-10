/** Whether replay timestamp `left` is after `right`. Date.parse alone discards the replay clock's microsecond precision. */
export function isLater(left: string, right: string): boolean {
  const seconds = Math.floor(Date.parse(left) / 1_000) - Math.floor(Date.parse(right) / 1_000);
  if (seconds !== 0) return seconds > 0;
  const fraction = (value: string) => /\.(\d+)/.exec(value)?.[1] ?? "";
  const a = fraction(left);
  const b = fraction(right);
  const precision = Math.max(a.length, b.length);
  return a.padEnd(precision, "0") > b.padEnd(precision, "0");
}
