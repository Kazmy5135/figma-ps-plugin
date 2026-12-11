// 读取 batchPlay 写法的描述符值的小工具。
import type { Desc, RGBA, Rect } from './types.ts';

export function isObj(v: unknown): v is Desc {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 取单位值里的数字；普通数字原样返回；取不到返回 fallback。 */
export function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (isObj(v) && typeof v._value === 'number') return v._value;
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) return Number(v);
  return fallback;
}

export function unitOf(v: unknown): string | undefined {
  return isObj(v) && typeof v._unit === 'string' ? v._unit : undefined;
}

/**
 * 长度换算成文档像素。
 * pointsUnit / distanceUnit 是 1/72 英寸，要乘 分辨率/72；
 * 没带单位的数字按像素算。
 */
export function px(v: unknown, resolution: number, fallback = 0): number {
  const n = num(v, NaN);
  if (!isFinite(n)) return fallback;
  switch (unitOf(v)) {
    case 'pointsUnit':
    case 'distanceUnit':
      return (n * resolution) / 72;
    case 'millimetersUnit':
      return (n * resolution) / 25.4;
    case 'centimetersUnit':
      return (n * resolution) / 2.54;
    case 'inchesUnit':
      return n * resolution;
    default:
      return n;
  }
}

/** 百分比单位值 → 0..1；没带单位且 >1 的按 0..100 处理。 */
export function pct(v: unknown, fallback = 1): number {
  const n = num(v, NaN);
  if (!isFinite(n)) return fallback;
  return n / 100;
}

/** 图层的 opacity / fillOpacity：AM 里是 0..255 的整数，也可能是百分比单位值。 */
export function layerOpacity(v: unknown): number {
  if (v === undefined || v === null) return 1;
  if (unitOf(v) === 'percentUnit') return clamp01(num(v) / 100);
  return clamp01(num(v, 255) / 255);
}

export function enumVal(v: unknown, fallback = ''): string {
  if (isObj(v) && typeof v._value === 'string') return v._value;
  if (typeof v === 'string') return v;
  return fallback;
}

export function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function rect(v: unknown, resolution: number): Rect | null {
  if (!isObj(v)) return null;
  const left = px(v.left, resolution, NaN);
  const top = px(v.top, resolution, NaN);
  const right = px(v.right, resolution, NaN);
  const bottom = px(v.bottom, resolution, NaN);
  if (![left, top, right, bottom].every(isFinite)) return null;
  return { left, top, right, bottom };
}

/**
 * PS 颜色描述符 → sRGB 0..1。
 * RGB 文档里的 RGBColor 直接用；其它颜色模型做近似换算。
 */
export function color(v: unknown, alpha = 1): RGBA {
  if (!isObj(v)) return { r: 0, g: 0, b: 0, a: alpha };
  const cls = v._obj;
  if ('red' in v || cls === 'RGBColor') {
    return {
      r: clamp01(num(v.red) / 255),
      g: clamp01(num(v.grain ?? v.green) / 255),
      b: clamp01(num(v.blue) / 255),
      a: alpha,
    };
  }
  if ('gray' in v || cls === 'grayscale') {
    const g = 1 - clamp01(num(v.gray) / 100);
    return { r: g, g, b: g, a: alpha };
  }
  if ('hue' in v || cls === 'HSBColorClass') {
    return { ...hsbToRgb(num(v.hue), num(v.saturation) / 100, num(v.brightness) / 100), a: alpha };
  }
  if ('cyan' in v || cls === 'CMYKColorClass') {
    const c = num(v.cyan) / 100;
    const m = num(v.magenta) / 100;
    const y = num(v.yellowColor ?? v.yellow) / 100;
    const k = num(v.black) / 100;
    return { r: (1 - c) * (1 - k), g: (1 - m) * (1 - k), b: (1 - y) * (1 - k), a: alpha };
  }
  if ('luminance' in v || cls === 'labColor') {
    return { ...labToRgb(num(v.luminance), num(v.a), num(v.b)), a: alpha };
  }
  return { r: 0, g: 0, b: 0, a: alpha };
}

function hsbToRgb(h: number, s: number, v: number) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: f(5), g: f(3), b: f(1) };
}

function labToRgb(L: number, a: number, b: number) {
  // Lab(D50) → XYZ → 线性 sRGB（近似，用 D65 白点，误差可接受）
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = 0.95047 * inv(fx);
  const Y = 1.0 * inv(fy);
  const Z = 1.08883 * inv(fz);
  const lin = [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ];
  const g = lin.map((c) => clamp01(c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  return { r: g[0], g: g[1], b: g[2] };
}

/** 在描述符树里找第一个叫 key 的值（深度优先）。 */
export function deepFind(v: unknown, key: string, depth = 0): any {
  if (depth > 12 || v === null || typeof v !== 'object') return undefined;
  if (Array.isArray(v)) {
    for (const item of v) {
      const r = deepFind(item, key, depth + 1);
      if (r !== undefined) return r;
    }
    return undefined;
  }
  if (key in (v as Desc)) return (v as Desc)[key];
  for (const k of Object.keys(v as Desc)) {
    const r = deepFind((v as Desc)[k], key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

export function list(v: unknown): any[] {
  return Array.isArray(v) ? v : [];
}
