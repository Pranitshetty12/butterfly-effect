export interface DiffLine {
  kind: 'same' | 'removed' | 'added';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

/** Longest common subsequence over lines. Inputs are trimmed at both ends first, so it stays quick. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  const same = (): void => {
    out.push({ kind: 'same', text: a[i]!, oldLine: i + 1, newLine: j + 1 });
    i++;
    j++;
  };
  const removed = (): void => {
    out.push({ kind: 'removed', text: a[i]!, oldLine: i + 1, newLine: null });
    i++;
  };
  const added = (): void => {
    out.push({ kind: 'added', text: b[j]!, oldLine: null, newLine: j + 1 });
    j++;
  };
  while (i < start) same();
  if (x.length * y.length > 1_500_000) {
    while (i < a.length - end) removed();
    while (j < b.length - end) added();
  } else {
    const w = y.length + 1;
    const table = new Uint32Array((x.length + 1) * w);
    for (let p = x.length - 1; p >= 0; p--) {
      for (let q = y.length - 1; q >= 0; q--) {
        table[p * w + q] = x[p] === y[q] ? table[(p + 1) * w + q + 1]! + 1 : Math.max(table[(p + 1) * w + q]!, table[p * w + q + 1]!);
      }
    }
    while (i - start < x.length || j - start < y.length) {
      const p = i - start;
      const q = j - start;
      if (p < x.length && q < y.length && x[p] === y[q]) same();
      else if (p < x.length && (q >= y.length || table[(p + 1) * w + q]! >= table[p * w + q + 1]!)) removed();
      else added();
    }
  }
  while (i < a.length) same();
  return out;
}

/** Long unchanged stretches become null markers. */
export function foldDiff(lines: readonly DiffLine[], context = 3): (DiffLine | { fold: number })[] {
  const keep = lines.map(() => false);
  lines.forEach((line, i) => {
    if (line.kind === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true;
  });
  const out: (DiffLine | { fold: number })[] = [];
  let hidden = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (hidden > 0) out.push({ fold: hidden });
      hidden = 0;
      out.push(line);
    } else hidden++;
  });
  if (hidden > 0) out.push({ fold: hidden });
  return out;
}
