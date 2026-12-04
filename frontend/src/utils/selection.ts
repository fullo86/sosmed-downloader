export interface Range {
  mode: "index" | "date";
  from: string;
  to: string;
}
export function validRange(range: Range) {
  const valid = (s: string) => range.mode === "index"
    ? /^[1-9]\d{0,6}$/.test(s)
    : /^\d{4}-\d{2}-\d{2}$/.test(s) &&
      new Date(s + "T00:00:00Z").toJSON()?.slice(0, 10) === s;
  return valid(range.from) && valid(range.to) &&
    (range.mode === "index" ? +range.from <= +range.to : range.from <= range.to);
}
export function selectRange<T extends { id: string; date: string }>(items: T[], range: Range) {
  if (!validRange(range)) return [];
  return items.filter((item, i) => range.mode === "index"
    ? i + 1 >= +range.from && i + 1 <= +range.to
    : !!item.date && item.date >= range.from && item.date <= range.to,
  ).map((item) => item.id);
}
