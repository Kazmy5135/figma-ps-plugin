import type { FillIR, Gradient, RGBA } from '../ps/types.ts';
import type { FBlend, PaintSpec, Transform2x3 } from './plan.ts';

export function round(n: number, digits = 3): number {
  const f = Math.pow(10, digits);
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r; // 去掉 -0
}

export function solid(c: RGBA, opacity = 1, blendMode: FBlend = 'NORMAL'): PaintSpec {
  return {
    type: 'SOLID',
    color: { r: round(c.r, 4), g: round(c.g, 4), b: round(c.b, 4) },
    opacity: round(c.a * opacity, 4),
    blendMode,
  };
}

/**
 * PS 渐变 → Figma 渐变。width/height 是节点尺寸（px）。
 *
 * Figma 的 gradientTransform 把节点的归一化坐标 (u,v)∈[0,1]² 映射到渐变空间：
 * 线性渐变沿渐变空间的 x 从 0 到 1；径向/菱形/角度渐变以 (0.5,0.5) 为中心、半径 0.5。
 * PS 的渐变（与图层对齐时）以图层中心为中心，沿角度方向铺满包围盒：
 *   长度 L = (|W·cosθ| + |H·sinθ|) × 缩放
 * PS 角度是逆时针（y 轴朝下所以 sin 取负）。
 */
export function gradientPaint(g: Gradient, width: number, height: number, opacity = 1, blendMode: FBlend = 'NORMAL'): PaintSpec {
  const W = Math.max(width, 1e-6);
  const H = Math.max(height, 1e-6);
  const th = (g.angle * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const L = Math.max((Math.abs(W * cos) + Math.abs(H * sin)) * (g.scale || 1), 1e-6);
  const cx = W / 2 + (g.offset.x / 100) * W;
  const cy = H / 2 + (g.offset.y / 100) * H;
  const t: Transform2x3 = [
    [round((W * cos) / L, 6), round((-H * sin) / L, 6), round(0.5 - (cx * cos - cy * sin) / L, 6)],
    [round((W * sin) / L, 6), round((H * cos) / L, 6), round(0.5 - (cx * sin + cy * cos) / L, 6)],
  ];
  let stops = g.stops.map((s) => ({
    position: round(s.position, 4),
    color: { r: round(s.color.r, 4), g: round(s.color.g, 4), b: round(s.color.b, 4), a: round(s.color.a, 4) },
  }));
  let type: 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL' | 'GRADIENT_ANGULAR' | 'GRADIENT_DIAMOND' = 'GRADIENT_LINEAR';
  switch (g.type) {
    case 'radial':
      type = 'GRADIENT_RADIAL';
      break;
    case 'angle':
      type = 'GRADIENT_ANGULAR';
      break;
    case 'diamond':
      type = 'GRADIENT_DIAMOND';
      break;
    case 'reflected': {
      // 对称渐变：中心是起点，向两边铺开
      const left = stops.map((s) => ({ position: round(0.5 - s.position / 2, 4), color: s.color })).reverse();
      const right = stops.map((s) => ({ position: round(0.5 + s.position / 2, 4), color: s.color }));
      stops = left.concat(right.slice(stops[0] && stops[0].position === 0 ? 1 : 0));
      break;
    }
  }
  if (stops.length === 1) stops = [stops[0], { position: 1, color: stops[0].color }];
  return { type, gradientStops: stops, gradientTransform: t, opacity: round(opacity, 4), blendMode };
}

/** FillIR → Figma Paint；图案返回 null（Figma 没有对应物，由调用方决定栅格化）。 */
export function fillToPaint(f: FillIR, width: number, height: number, opacity = 1, blendMode: FBlend = 'NORMAL'): PaintSpec | null {
  if (f.kind === 'solid') return solid(f.color, opacity, blendMode);
  if (f.kind === 'gradient') return gradientPaint(f.gradient, width, height, opacity, blendMode);
  return null;
}
