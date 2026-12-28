/** Outline of a seal with `n` points. */
export function star(cx: number, cy: number, outer: number, inner: number, n: number): string {
  let d = '';
  for (let i = 0; i < n * 2; i += 1) {
    const r = i % 2 ? inner : outer;
    const t = (Math.PI * i) / n;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.sin(t)).toFixed(1)} ${(cy - r * Math.cos(t)).toFixed(1)}`;
  }
  return `${d}z`;
}
