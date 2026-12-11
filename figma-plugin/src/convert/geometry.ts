import type { PathComponent, PathPoint, Rect, SubPath, Vec2 } from '../ps/types.ts';
import type { Box } from './plan.ts';
import { round } from './paint.ts';

export type Primitive =
  | { type: 'rect'; box: Box; radii: [number, number, number, number] }
  | { type: 'ellipse'; box: Box };

const EPS = 0.05; // px

export function rectToBox(r: Rect): Box {
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}

export function unionRects(rs: Rect[]): Rect | null {
  const valid = rs.filter((r) => r.right > r.left && r.bottom > r.top);
  if (valid.length === 0) return null;
  return {
    left: Math.min(...valid.map((r) => r.left)),
    top: Math.min(...valid.map((r) => r.top)),
    right: Math.max(...valid.map((r) => r.right)),
    bottom: Math.max(...valid.map((r) => r.bottom)),
  };
}

export function anchorBounds(points: PathPoint[]): Rect {
  const xs = points.map((p) => p.anchor[0]);
  const ys = points.map((p) => p.anchor[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** 锚点和控制柄一起的包围盒（曲线一定落在里面） */
export function controlBounds(components: PathComponent[]): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const c of components)
    for (const sp of c.subpaths)
      for (const p of sp.points)
        for (const q of [p.anchor, p.fwd, p.bwd]) {
          xs.push(q[0]);
          ys.push(q[1]);
        }
  if (xs.length === 0) return { left: 0, top: 0, right: 0, bottom: 0 };
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const near = (a: number, b: number, eps = EPS) => Math.abs(a - b) <= eps;
const same = (a: Vec2, b: Vec2, eps = EPS) => near(a[0], b[0], eps) && near(a[1], b[1], eps);

const sameRect = (a: Rect, b: Rect, eps = 0.5) =>
  near(a.left, b.left, eps) && near(a.top, b.top, eps) && near(a.right, b.right, eps) && near(a.bottom, b.bottom, eps);
const onBoxEdge = ([x, y]: Vec2, b: Rect) => near(x, b.left) || near(x, b.right) || near(y, b.top) || near(y, b.bottom);

function hasHandles(p: PathPoint) {
  return !same(p.fwd, p.anchor) || !same(p.bwd, p.anchor);
}

/**
 * 判断一个路径组件是不是（圆角）矩形或椭圆。
 * 有实时形状信息（origin）时以它为准，但几何尺寸始终取路径锚点（最准）。
 */
export function detectPrimitive(comp: PathComponent, fromPath: boolean): Primitive | null {
  if (comp.subpaths.length !== 1) return null;
  const sp = comp.subpaths[0];
  if (!sp.closed || sp.points.length < 4) return null;
  const b = anchorBounds(sp.points);
  const box = rectToBox(b);
  if (box.width <= 0 || box.height <= 0) return null;

  const o = comp.origin;
  if (o && !o.transformed) {
    if (o.type === 'ellipse') {
      if (isEllipse(sp, b)) return { type: 'ellipse', box };
    } else if (o.type === 'rect' || o.type === 'roundedRect') {
      const fromGeom = rectRadii(sp, b);
      if (fromGeom) {
        const radii = o.radii ? clampRadii(o.radii, box) : fromGeom;
        return { type: 'rect', box, radii };
      }
      // 半径占满短边时（比如 100×100、r=50），PS 存成 4 个锚点的路径，几何上看不出是矩形；
      // 这时只要实时形状记录的外框和锚点外框一致、锚点都在外框边上，就相信实时形状。
      if (o.radii && (!o.box || sameRect(o.box, b)) && sp.points.every((p) => onBoxEdge(p.anchor, b))) {
        return { type: 'rect', box, radii: clampRadii(o.radii, box) };
      }
    }
  }
  if (!fromPath) return null;
  const radii = rectRadii(sp, b);
  if (radii) return { type: 'rect', box, radii };
  if (isEllipse(sp, b)) return { type: 'ellipse', box };
  return null;
}

function clampRadii(r: [number, number, number, number], box: Box): [number, number, number, number] {
  const max = Math.min(box.width, box.height) / 2;
  return r.map((v) => round(Math.max(0, Math.min(max, v)), 3)) as [number, number, number, number];
}

/** 轴对齐的（圆角）矩形 → 四角半径（左上 右上 右下 左下）；不是则 null。 */
function rectRadii(sp: SubPath, b: Rect): [number, number, number, number] | null {
  const pts = sp.points;
  // 所有锚点都在包围盒边上
  for (const p of pts) {
    const [x, y] = p.anchor;
    const onEdge = near(x, b.left) || near(x, b.right) || near(y, b.top) || near(y, b.bottom);
    if (!onEdge) return null;
  }
  const corners: { cx: number; cy: number; sx: number; sy: number }[] = [
    { cx: b.left, cy: b.top, sx: 1, sy: 1 }, // 左上
    { cx: b.right, cy: b.top, sx: -1, sy: 1 }, // 右上
    { cx: b.right, cy: b.bottom, sx: -1, sy: -1 }, // 右下
    { cx: b.left, cy: b.bottom, sx: 1, sy: -1 }, // 左下
  ];
  const radii: number[] = [];
  let expected = 0;
  const used = new Set<number>();
  for (const c of corners) {
    const at = pts.findIndex((p) => same(p.anchor, [c.cx, c.cy]));
    if (at >= 0) {
      if (hasHandles(pts[at])) return null;
      radii.push(0);
      used.add(at);
      expected += 1;
      continue;
    }
    // 横边上离角最近的锚点、竖边上离角最近的锚点
    let hx = -1;
    let hd = Infinity;
    let vx = -1;
    let vd = Infinity;
    pts.forEach((p, i) => {
      const [x, y] = p.anchor;
      if (near(y, c.cy)) {
        const d = (x - c.cx) * c.sx;
        if (d > EPS && d < hd) {
          hd = d;
          hx = i;
        }
      }
      if (near(x, c.cx)) {
        const d = (y - c.cy) * c.sy;
        if (d > EPS && d < vd) {
          vd = d;
          vx = i;
        }
      }
    });
    if (hx < 0 || vx < 0) return null;
    if (Math.abs(hd - vd) > Math.max(0.5, 0.02 * Math.max(hd, vd))) return null; // 椭圆角，Figma 不支持
    // 圆角两端点之间应该是曲线（至少一端有控制柄）
    if (!hasHandles(pts[hx]) && !hasHandles(pts[vx])) return null;
    radii.push((hd + vd) / 2);
    used.add(hx);
    used.add(vx);
    expected += 2;
  }
  if (used.size !== pts.length || expected !== pts.length) return null;
  const w = b.right - b.left;
  const h = b.bottom - b.top;
  // 圆角半径超过边长一半说明其实是椭圆
  if (radii.some((r) => r > Math.min(w, h) / 2 + 0.5)) return null;
  return clampRadii(radii as [number, number, number, number], rectToBox(b));
}

function isEllipse(sp: SubPath, b: Rect): boolean {
  const pts = sp.points;
  if (pts.length !== 4) return false;
  const cx = (b.left + b.right) / 2;
  const cy = (b.top + b.bottom) / 2;
  const rx = (b.right - b.left) / 2;
  const ry = (b.bottom - b.top) / 2;
  const tol = Math.max(0.1, 0.01 * Math.max(rx, ry));
  const targets: Vec2[] = [
    [cx, b.top],
    [b.right, cy],
    [cx, b.bottom],
    [b.left, cy],
  ];
  for (const t of targets) if (!pts.some((p) => same(p.anchor, t, tol))) return false;
  // 控制柄长度 ≈ 0.5523 × 半径
  const K = 0.5523;
  for (const p of pts) {
    const onH = near(p.anchor[1], cy, tol); // 左右两点：控制柄竖直
    const r = onH ? ry : rx;
    for (const h of [p.fwd, p.bwd]) {
      const len = Math.hypot(h[0] - p.anchor[0], h[1] - p.anchor[1]);
      if (Math.abs(len - K * r) > Math.max(0.5, 0.06 * r)) return false;
    }
  }
  return true;
}

/** 子路径 → SVG path 字符串（Figma vectorPaths 用），坐标减去 origin。 */
export function subpathToSvg(sp: SubPath, ox: number, oy: number): string {
  const pts = sp.points;
  if (pts.length === 0) return '';
  const f = (v: Vec2) => `${round(v[0] - ox, 3)} ${round(v[1] - oy, 3)}`;
  const parts: string[] = [`M ${f(pts[0].anchor)}`];
  const seg = (a: PathPoint, b: PathPoint) => {
    if (same(a.fwd, a.anchor, 0.001) && same(b.bwd, b.anchor, 0.001)) parts.push(`L ${f(b.anchor)}`);
    else parts.push(`C ${f(a.fwd)} ${f(b.bwd)} ${f(b.anchor)}`);
  };
  for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
  if (sp.closed) {
    if (pts.length > 1) seg(pts[pts.length - 1], pts[0]);
    parts.push('Z');
  }
  return parts.join(' ');
}
