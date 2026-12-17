/** List items are a flat string[]; a nested item carries one leading tab per level. This turns them into
 * display rows with Word-style markers (1. / a. / i. and • / ◦ / ▪). */
export type ListRow = { depth: number; text: string; marker: string };

const roman = (n: number) => {
  const t: [number, string][] = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  return t.reduce((s, [v, r]) => {
    while (n >= v) {
      s += r;
      n -= v;
    }
    return s;
  }, '');
};

export function listRows(items: string[], ordered: boolean): ListRow[] {
  const count: number[] = [];
  return items.map((raw) => {
    const depth = /^\t*/.exec(raw)![0].length;
    count.length = depth + 1; // a new item resets the numbering of every deeper level
    const n = (count[depth] = (count[depth] ?? 0) + 1);
    const kind = depth % 3;
    const marker = !ordered
      ? ['•', '◦', '▪'][kind]
      : kind === 0
        ? `${n}.`
        : kind === 1
          ? `${String.fromCharCode(96 + ((n - 1) % 26) + 1)}.`
          : `${roman(n)}.`;
    return { depth, text: raw.slice(depth), marker };
  });
}
