/** Rectangles and matrices. No pdf.js and no DOM. */
import type { Box, Matrix } from './model';

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The matrix that applies n first, then m. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c || 1;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function transformBox(m: Matrix, box: Box): Box {
  const [x0, y0, x1, y1] = box;
  const points = [
    applyMatrix(m, x0, y0),
    applyMatrix(m, x1, y0),
    applyMatrix(m, x0, y1),
    applyMatrix(m, x1, y1),
  ];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export const width = (b: Box): number => b[2] - b[0];
export const height = (b: Box): number => b[3] - b[1];
export const area = (b: Box): number => Math.max(0, width(b)) * Math.max(0, height(b));

export const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

/** Share of b that a covers, 0 to 1. */
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, area(b)) : 0;
}

export function inBox(item: { x0: number; x1: number; y: number }, r: Box): boolean {
  return item.x0 >= r[0] - 4 && item.x1 <= r[2] + 4 && item.y >= r[1] - 4 && item.y <= r[3] + 4;
}

const near = (a: Box, b: Box): boolean =>
  a[0] - 6 <= b[2] && b[0] - 6 <= a[2] && a[1] - 6 <= b[3] && b[1] - 6 <= a[3];

interface Cluster {
  box: Box;
  count: number;
}

function mergeClusters(input: Cluster[]): Cluster[] {
  let clusters = input;
  for (let pass = 0; pass < 10; pass++) {
    const out: Cluster[] = [];
    for (const cluster of clusters) {
      const target = out.find((o) => near(o.box, cluster.box));
      if (!target) out.push(cluster);
      else {
        target.box = union(target.box, cluster.box);
        target.count += cluster.count;
      }
    }
    const done = out.length === clusters.length;
    clusters = out;
    if (done) break;
  }
  return clusters;
}

/** Groups drawn paths into areas that look like a chart, diagram or ruled table. */
export function regions(boxes: readonly Box[], page: Box): Box[] {
  const pageArea = area(page);
  const usable = boxes.filter((b) => width(b) >= 0 && height(b) >= 0 && area(b) <= 0.6 * pageArea);
  return mergeClusters(usable.map((box) => ({ box, count: 1 })))
    .filter(({ box, count }) => {
      const size = area(box);
      const big = width(box) >= 40 && height(box) >= 20;
      return count >= 2 && big && size >= 0.004 * pageArea && size <= 0.85 * pageArea;
    })
    .map((c) => c.box);
}
