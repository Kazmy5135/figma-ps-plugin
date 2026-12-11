// 原始描述符（batchPlay 写法）→ 中间表示 IR。
// 这里只做「读懂 PS」，不做任何转换取舍；取舍都在 convert/ 里按规则做。
import type {
  Desc,
  DocIR,
  EffectIR,
  FillIR,
  Gradient,
  GradientStop,
  GradientType,
  LayerIR,
  LayerKind,
  PathComponent,
  PathOp,
  PathPoint,
  RawEnvelope,
  RawTreeNode,
  Rect,
  RGBA,
  ShapeOrigin,
  StrokeAlign,
  StrokeIR,
  SubPath,
  TextAlign,
  TextIR,
  TextRun,
  Vec2,
} from './types.ts';
import {
  bool,
  clamp01,
  color,
  deepFind,
  enumVal,
  isObj,
  layerOpacity,
  list,
  num,
  pct,
  px,
  rect,
} from './descriptor.ts';

type Ctx = {
  res: number;
  docW: number;
  docH: number;
  globalAngle: number;
  warnings: string[];
};

export function normalizeEnvelope(env: RawEnvelope): DocIR {
  if (!env || env.format !== 'ps2figma/raw-v1') {
    throw new Error('不认识的数据格式：' + (env && (env as any).format));
  }
  const d = env.document;
  const ctx: Ctx = {
    res: d.resolution || 72,
    docW: d.width,
    docH: d.height,
    globalAngle: typeof d.globalAngle === 'number' ? d.globalAngle : 120,
    warnings: [],
  };
  if (d.mode && !/rgb/i.test(d.mode)) {
    ctx.warnings.push(`文档颜色模式是 ${d.mode}，颜色按近似换算成 sRGB，可能有偏差`);
  }
  if (d.profile && !/srgb/i.test(d.profile)) {
    ctx.warnings.push(`文档颜色配置是「${d.profile}」，不是 sRGB，Figma 里颜色可能有偏差`);
  }
  const layers = env.tree
    .map((n) => normalizeNode(n, env, ctx))
    .filter((l): l is LayerIR => l !== null);
  return {
    name: d.name,
    width: d.width,
    height: d.height,
    resolution: ctx.res,
    colorMode: d.mode,
    profile: d.profile,
    appVersion: env.app?.version ?? '',
    layers,
    warnings: ctx.warnings,
  };
}

const KIND_BY_CODE: { [k: number]: LayerKind } = {
  1: 'pixel',
  2: 'adjustment',
  3: 'text',
  4: 'shape',
  5: 'smartObject',
  6: 'video',
  7: 'group',
  8: '3d',
  9: 'gradientFill',
  10: 'patternFill',
  11: 'solidFill',
  12: 'background',
};

function detectKind(desc: Desc, node: RawTreeNode): LayerKind {
  if (node.children) return 'group';
  const code = num(desc.layerKind, NaN);
  if (isFinite(code) && KIND_BY_CODE[code]) return KIND_BY_CODE[code];
  if (enumVal(desc.layerSection) === 'layerSectionStart') return 'group';
  if (desc.background === true) return 'background';
  if (desc.textKey) return 'text';
  if (desc.smartObject) return 'smartObject';
  const adj = list(desc.adjustment)[0];
  if (isObj(adj)) {
    const cls = adj._obj;
    if (cls === 'solidColorLayer' || cls === 'gradientLayer' || cls === 'patternLayer') {
      if (desc.hasVectorMask || desc.AGMStrokeStyleInfo) return 'shape';
      return cls === 'solidColorLayer' ? 'solidFill' : cls === 'gradientLayer' ? 'gradientFill' : 'patternFill';
    }
    return 'adjustment';
  }
  return 'pixel';
}

function normalizeNode(node: RawTreeNode, env: RawEnvelope, ctx: Ctx): LayerIR | null {
  const raw = env.layers[String(node.id)];
  if (!raw) {
    ctx.warnings.push(`图层 ${node.id} 缺少数据，已跳过`);
    return null;
  }
  const desc = raw.desc || {};
  const kind = detectKind(desc, node);
  const bounds = rect(desc.boundsNoEffects, ctx.res) || rect(desc.bounds, ctx.res) || zeroRect();
  const boundsWithEffects = rect(desc.bounds, ctx.res) || bounds;

  const layer: LayerIR = {
    id: node.id,
    name: typeof desc.name === 'string' ? desc.name : `图层 ${node.id}`,
    kind,
    visible: bool(desc.visible, true),
    opacity: kind === 'background' ? 1 : layerOpacity(desc.opacity),
    fillOpacity: layerOpacity(desc.fillOpacity),
    blendMode: enumVal(desc.mode, kind === 'group' ? 'passThrough' : 'normal'),
    clipped: bool(desc.group, false),
    bounds,
    boundsWithEffects,
    hasUserMask: bool(desc.hasUserMask) && desc.userMaskEnabled !== false,
    hasVectorMask: kind !== 'shape' && bool(desc.hasVectorMask) && desc.vectorMaskEnabled !== false,
    hasFilterMask: bool(desc.hasFilterMask) || deepFind(desc.smartObject, 'filterFX') !== undefined,
    effects: desc.layerFXVisible === false ? [] : normalizeEffects(desc.layerEffects, desc, ctx),
  };

  if (kind === 'group') {
    layer.children = (node.children || [])
      .map((c) => normalizeNode(c, env, ctx))
      .filter((l): l is LayerIR => l !== null);
    fixGroupBounds(layer);
  } else if (kind === 'shape') {
    layer.shape = normalizeShape(desc, raw.path, ctx, layer);
  } else if (kind === 'text') {
    layer.text = normalizeText(desc.textKey, ctx, layer);
  } else if (kind === 'solidFill' || kind === 'gradientFill' || kind === 'patternFill') {
    layer.fill = normalizeFillContent(list(desc.adjustment)[0], ctx) || undefined;
  } else if (kind === 'adjustment') {
    const adj = list(desc.adjustment)[0];
    layer.adjustmentType = isObj(adj) ? String(adj._obj) : 'unknown';
  }
  return layer;
}

/**
 * PS 2021 实测：用 AM 读组的 bounds 经常直接给整张画布（组里有调整图层时一定如此），
 * 所以组的边界改用子图层（不算调整图层，优先只算可见的）的并集。
 * 组自己的图层样式会超出这个范围，但带样式的组会整组栅格化，最终位置以导出的 PNG 为准。
 */
function fixGroupBounds(g: LayerIR) {
  const kids = (g.children || []).filter((c) => c.kind !== 'adjustment');
  const vis = kids.filter((c) => c.visible);
  const use = vis.length ? vis : kids;
  const b = unionOf(use.map((c) => c.bounds));
  const bw = unionOf(use.map((c) => c.boundsWithEffects));
  if (b) g.bounds = b;
  if (bw) g.boundsWithEffects = bw;
}

function unionOf(rs: Rect[]): Rect | null {
  const v = rs.filter((r) => r.right > r.left && r.bottom > r.top);
  if (!v.length) return null;
  return {
    left: Math.min(...v.map((r) => r.left)),
    top: Math.min(...v.map((r) => r.top)),
    right: Math.max(...v.map((r) => r.right)),
    bottom: Math.max(...v.map((r) => r.bottom)),
  };
}

function zeroRect(): Rect {
  return { left: 0, top: 0, right: 0, bottom: 0 };
}

// ---------------- 填充 / 渐变 ----------------

const GRADIENT_TYPES: { [k: string]: GradientType } = {
  linear: 'linear',
  Lnr: 'linear',
  radial: 'radial',
  Rdl: 'radial',
  angle: 'angle',
  Angl: 'angle',
  reflected: 'reflected',
  Rflc: 'reflected',
  diamond: 'diamond',
  Dmnd: 'diamond',
};

/** solidColorLayer / gradientLayer / patternLayer，或带 color / gradient 的效果描述符 */
export function normalizeFillContent(d: unknown, ctx: Ctx): FillIR | null {
  if (!isObj(d)) return null;
  const cls = d._obj;
  if (cls === 'patternLayer' || (d.pattern && !d.gradient && !d.color)) return { kind: 'pattern' };
  if (cls === 'gradientLayer' || isObj(d.gradient)) {
    return { kind: 'gradient', gradient: normalizeGradient(d, ctx) };
  }
  if (isObj(d.color)) return { kind: 'solid', color: color(d.color) };
  return null;
}

/** d 是带 gradient/angle/type/reverse/scale/align/offset 的描述符（渐变填充图层或渐变叠加） */
export function normalizeGradient(d: Desc, ctx: Ctx): Gradient {
  const g = isObj(d.gradient) ? d.gradient : {};
  const reverse = bool(d.reverse);
  let stops = mergeStops(g, ctx);
  if (reverse) stops = stops.map((s) => ({ position: 1 - s.position, color: s.color })).reverse();
  const off = isObj(d.offset) ? d.offset : {};
  return {
    type: GRADIENT_TYPES[enumVal(d.type, 'linear')] || 'linear',
    angle: num(d.angle, 90),
    scale: d.scale === undefined ? 1 : pct(d.scale),
    reverse,
    alignWithLayer: d.align === undefined ? true : bool(d.align, true),
    offset: { x: num(off.horizontal), y: num(off.vertical) },
    stops,
  };
}

type RawStop = { pos: number; mid: number };

function mergeStops(g: Desc, ctx: Ctx): GradientStop[] {
  if (enumVal(g.gradientForm) === 'colorNoise') {
    ctx.warnings.push('杂色渐变无法还原，已用黑白渐变代替');
  }
  const cs = list(g.colors).map((c: Desc) => ({
    pos: clamp01(num(c.location) / 4096),
    mid: num(c.midpoint, 50) / 100,
    color: color(c.color),
  }));
  const ts = list(g.transparency).map((t: Desc) => ({
    pos: clamp01(num(t.location) / 4096),
    mid: num(t.midpoint, 50) / 100,
    a: pct(t.opacity, 1),
  }));
  if (cs.length === 0) {
    cs.push({ pos: 0, mid: 0.5, color: { r: 0, g: 0, b: 0, a: 1 } });
    cs.push({ pos: 1, mid: 0.5, color: { r: 1, g: 1, b: 1, a: 1 } });
  }
  if (ts.length === 0) ts.push({ pos: 0, mid: 0.5, a: 1 }, { pos: 1, mid: 0.5, a: 1 });
  cs.sort((a, b) => a.pos - b.pos);
  ts.sort((a, b) => a.pos - b.pos);

  // 采样位置：所有色标位置 + 中点不在 50% 的中点位置
  const positions = new Set<number>();
  const addMid = (arr: RawStop[]) => {
    for (let i = 0; i < arr.length; i++) {
      positions.add(round4(arr[i].pos));
      if (i + 1 < arr.length && Math.abs(arr[i].mid - 0.5) > 0.001) {
        positions.add(round4(arr[i].pos + (arr[i + 1].pos - arr[i].pos) * arr[i].mid));
      }
    }
  };
  addMid(cs);
  addMid(ts);
  const sorted = [...positions].sort((a, b) => a - b);
  return sorted.map((p) => {
    const c = sample(cs, p, (s) => [s.color.r, s.color.g, s.color.b]);
    const a = sample(ts, p, (s) => [s.a])[0];
    return { position: p, color: { r: c[0], g: c[1], b: c[2], a } };
  });
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

/** 按 PS 的方式插值：两个色标之间，中点 m 处取到 50%。 */
function sample<T extends RawStop>(arr: T[], p: number, get: (s: T) => number[]): number[] {
  if (p <= arr[0].pos) return get(arr[0]);
  const last = arr[arr.length - 1];
  if (p >= last.pos) return get(last);
  for (let i = 0; i + 1 < arr.length; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (p >= a.pos && p <= b.pos) {
      const span = b.pos - a.pos;
      let t = span <= 0 ? 0 : (p - a.pos) / span;
      const m = Math.min(0.95, Math.max(0.05, a.mid));
      t = Math.pow(t, Math.log(0.5) / Math.log(m));
      const va = get(a);
      const vb = get(b);
      return va.map((x, k) => x + (vb[k] - x) * t);
    }
  }
  return get(last);
}

// ---------------- 形状 ----------------

function normalizeShape(desc: Desc, pathDesc: Desc | null | undefined, ctx: Ctx, layer: LayerIR) {
  const stroke = isObj(desc.AGMStrokeStyleInfo) ? desc.AGMStrokeStyleInfo : null;
  const fillEnabled = stroke ? stroke.fillEnabled !== false : true;
  const fill = fillEnabled ? normalizeFillContent(list(desc.adjustment)[0], ctx) : null;
  return {
    components: normalizePath(pathDesc, desc, ctx, layer),
    fill,
    stroke: stroke && stroke.strokeEnabled === true ? normalizeShapeStroke(stroke, ctx) : null,
  };
}

const OPS: { [k: string]: PathOp } = {
  add: 'add',
  combine: 'add',
  merge: 'add',
  subtract: 'subtract',
  interfaceIconFrameDimmed: 'intersect', // PS 里「与形状区域相交」的枚举名就叫这个
  intersect: 'intersect',
  xor: 'xor',
};

function normalizePath(pathDesc: Desc | null | undefined, layerDesc: Desc, ctx: Ctx, layer: LayerIR): PathComponent[] {
  const contents = pathDesc ? (isObj(pathDesc.pathContents) ? pathDesc.pathContents : pathDesc) : null;
  const comps = list(contents && contents.pathComponents);
  if (comps.length === 0) {
    ctx.warnings.push(`形状「${layer.name}」没有读到路径，按图层边界当矩形处理`);
    const b = layer.bounds;
    const pt = (x: number, y: number): PathPoint => ({ anchor: [x, y], fwd: [x, y], bwd: [x, y] });
    return [
      {
        op: 'add',
        subpaths: [
          {
            closed: true,
            points: [pt(b.left, b.top), pt(b.right, b.top), pt(b.right, b.bottom), pt(b.left, b.bottom)],
          },
        ],
      },
    ];
  }
  return comps.map((c: Desc, i: number) => {
    const subpaths: SubPath[] = list(c.subpathListKey).map((sp: Desc) => ({
      closed: bool(sp.closedSubpath, false),
      points: list(sp.points).map((p: Desc) => {
        const anchor = point(p.anchor, ctx);
        return {
          anchor,
          fwd: isObj(p.forward) ? point(p.forward, ctx) : anchor,
          bwd: isObj(p.backward) ? point(p.backward, ctx) : anchor,
        };
      }),
    }));
    const origin = readOrigin(c, i, comps.length, layerDesc, ctx);
    const comp: PathComponent = {
      op: i === 0 ? 'add' : OPS[enumVal(c.shapeOperation, 'add')] || 'add',
      subpaths,
    };
    if (origin) comp.origin = origin;
    return comp;
  });
}

function point(p: unknown, ctx: Ctx): Vec2 {
  const d = isObj(p) ? p : {};
  return [px(d.horizontal, ctx.res), px(d.vertical, ctx.res)];
}

const ORIGIN_TYPES: { [k: number]: ShapeOrigin['type'] } = { 1: 'rect', 2: 'roundedRect', 4: 'line', 5: 'ellipse' };

/**
 * 实时形状信息（keyOriginType 等）。不同 PS 版本放的位置不一样：
 * - 路径组件自己带（较新版本）；
 * - PS 2021（22.x）实测：图层描述符的 keyOriginType 是一个列表，每个路径组件一项，
 *   每项是 { keyOriginType: 数字, keyOriginRRectRadii, keyOriginShapeBBox, transform, ... }。
 */
function readOrigin(comp: Desc, index: number, compCount: number, layerDesc: Desc, ctx: Ctx): ShapeOrigin | null {
  let holder: Desc | null = null;
  if (comp.keyOriginType !== undefined && typeof comp.keyOriginType !== 'object') holder = comp;
  if (!holder) {
    const lst = layerDesc.keyOriginType;
    if (Array.isArray(lst)) {
      // 列表与路径组件一一对应；长度对不上时只在单组件时取第一项
      const it = lst.length === compCount ? lst[index] : compCount === 1 ? lst[0] : undefined;
      if (isObj(it) && it.keyOriginType !== undefined) holder = it;
    } else if (lst !== undefined && typeof lst !== 'object' && compCount === 1) {
      holder = layerDesc;
    }
  }
  if (!holder && compCount === 1) {
    for (const src of [comp, layerDesc]) {
      const h = findHolder(src, 'keyOriginType');
      if (h && typeof h.keyOriginType !== 'object') {
        holder = h;
        break;
      }
    }
  }
  if (!holder) return null;
  const t = num(holder.keyOriginType, NaN);
  const type = ORIGIN_TYPES[t] || 'other';
  const origin: ShapeOrigin = { type, transformed: false };
  const radii = holder.keyOriginRRectRadii;
  if (isObj(radii)) {
    origin.radii = [
      px(radii.topLeft, ctx.res),
      px(radii.topRight, ctx.res),
      px(radii.bottomRight, ctx.res),
      px(radii.bottomLeft, ctx.res),
    ];
  }
  const bb = holder.keyOriginShapeBBox;
  if (isObj(bb)) {
    origin.box = { left: px(bb.left, ctx.res), top: px(bb.top, ctx.res), right: px(bb.right, ctx.res), bottom: px(bb.bottom, ctx.res) };
  }
  const tr = holder.Trnf || holder.transform;
  if (isObj(tr)) {
    const xy = num(tr.xy);
    const yx = num(tr.yx);
    if (Math.abs(xy) > 1e-4 || Math.abs(yx) > 1e-4) origin.transformed = true;
  }
  return origin;
}

function findHolder(v: unknown, key: string, depth = 0): Desc | null {
  if (depth > 12 || v === null || typeof v !== 'object') return null;
  if (Array.isArray(v)) {
    for (const it of v) {
      const r = findHolder(it, key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (key in (v as Desc)) return v as Desc;
  for (const k of Object.keys(v as Desc)) {
    const r = findHolder((v as Desc)[k], key, depth + 1);
    if (r) return r;
  }
  return null;
}

const STROKE_ALIGN: { [k: string]: StrokeAlign } = {
  strokeStyleAlignInside: 'inside',
  strokeStyleAlignCenter: 'center',
  strokeStyleAlignOutside: 'outside',
};

function normalizeShapeStroke(s: Desc, ctx: Ctx): StrokeIR | null {
  const width = px(s.strokeStyleLineWidth, ctx.res, 1);
  const fill = normalizeFillContent(s.strokeStyleContent, ctx) || {
    kind: 'solid' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
  };
  const capV = enumVal(s.strokeStyleLineCapType);
  const joinV = enumVal(s.strokeStyleLineJoinType);
  return {
    width,
    align: STROKE_ALIGN[enumVal(s.strokeStyleLineAlignment)] || 'center',
    cap: /round/i.test(capV) ? 'round' : /square/i.test(capV) ? 'square' : 'butt',
    join: /round/i.test(joinV) ? 'round' : /bevel/i.test(joinV) ? 'bevel' : 'miter',
    dash: list(s.strokeStyleLineDashSet).map((d) => num(d) * width),
    opacity: s.strokeStyleOpacity === undefined ? 1 : pct(s.strokeStyleOpacity),
    blendMode: enumVal(s.strokeStyleBlendMode, 'normal'),
    fill,
  };
}

// ---------------- 图层样式 ----------------

/** layerEffects 里的键 → 多实例版本的键 */
const EFFECT_KEYS: [string, string][] = [
  ['dropShadow', 'dropShadowMulti'],
  ['innerShadow', 'innerShadowMulti'],
  ['outerGlow', 'outerGlowMulti'],
  ['innerGlow', 'innerGlowMulti'],
  ['solidFill', 'solidFillMulti'],
  ['gradientFill', 'gradientFillMulti'],
  ['frameFX', 'frameFXMulti'],
  ['bevelEmboss', 'bevelEmbossMulti'],
  ['patternFill', 'patternFillMulti'],
  ['chromeFX', 'chromeFXMulti'],
];
const KNOWN_FX = new Set(EFFECT_KEYS.flat().concat(['scale', 'globalAngle', '_obj', 'masterFXSwitch']));

function normalizeEffects(fx: unknown, layerDesc: Desc, ctx: Ctx): EffectIR[] {
  if (!isObj(fx)) return [];
  if (fx.masterFXSwitch === false) return [];
  const out: EffectIR[] = [];
  const scale = fx.scale === undefined ? 1 : pct(fx.scale);
  const globalAngle = num(layerDesc.globalAngle, ctx.globalAngle);
  for (const [single, multi] of EFFECT_KEYS) {
    const items: Desc[] = Array.isArray(fx[multi]) ? fx[multi] : isObj(fx[single]) ? [fx[single]] : [];
    for (const e of items) {
      if (!isObj(e) || e.enabled === false || e.present === false) continue;
      const r = normalizeEffect(single, e, ctx, scale, globalAngle);
      if (r) out.push(r);
    }
  }
  for (const k of Object.keys(fx)) {
    if (!KNOWN_FX.has(k) && isObj(fx[k]) && fx[k].enabled !== false && fx[k].present !== false) {
      out.push({ kind: 'unknown', psKey: k });
    }
  }
  return out;
}

function normalizeEffect(key: string, e: Desc, ctx: Ctx, scale: number, globalAngle: number): EffectIR | null {
  const mode = enumVal(e.mode, 'normal');
  const opacity = e.opacity === undefined ? 1 : pct(e.opacity);
  const size = (v: unknown) => px(v, ctx.res) * scale;
  switch (key) {
    case 'dropShadow':
    case 'innerShadow':
      return {
        kind: key,
        blendMode: mode,
        color: color(e.color, opacity),
        angle: e.useGlobalAngle === false ? num(e.localLightingAngle, 120) : globalAngle,
        distance: size(e.distance),
        size: size(e.blur),
        spread: num(e.chokeMatte),
        knocksOut: key === 'dropShadow' ? e.layerConceals !== false : undefined,
      };
    case 'outerGlow':
    case 'innerGlow':
      return {
        kind: key,
        blendMode: mode,
        color: color(e.color, opacity),
        size: size(e.blur),
        spread: num(e.chokeMatte),
        usesGradient: !isObj(e.color) && isObj(e.gradient),
      };
    case 'solidFill':
      return { kind: 'colorOverlay', blendMode: mode, color: color(e.color, opacity) };
    case 'gradientFill':
      return { kind: 'gradientOverlay', blendMode: mode, opacity, gradient: normalizeGradient(e, ctx) };
    case 'frameFX': {
      const style = enumVal(e.style, 'outsetFrame');
      const paint = enumVal(e.paintType, 'solidColor');
      let fill: FillIR;
      if (paint === 'gradientFill') fill = { kind: 'gradient', gradient: normalizeGradient(e, ctx) };
      else if (paint === 'pattern') fill = { kind: 'pattern' };
      else fill = { kind: 'solid', color: color(e.color) };
      return {
        kind: 'stroke',
        blendMode: mode,
        opacity,
        size: size(e.size),
        position: style === 'insetFrame' ? 'inside' : style === 'centeredFrame' ? 'center' : 'outside',
        fill,
      };
    }
    case 'bevelEmboss':
      return { kind: 'bevel', psKey: key };
    case 'patternFill':
      return { kind: 'patternOverlay', psKey: key };
    case 'chromeFX':
      return { kind: 'satin', psKey: key };
  }
  return null;
}

// ---------------- 文字 ----------------

const ALIGN: { [k: string]: TextAlign } = {
  left: 'left',
  center: 'center',
  right: 'right',
  justifyLeft: 'justify',
  justifyCenter: 'justify',
  justifyRight: 'justify',
  justifyAll: 'justify',
};

function normalizeText(tk: unknown, ctx: Ctx, layer: LayerIR): TextIR {
  const t: Desc = isObj(tk) ? tk : {};
  const rawContent = typeof t.textKey === 'string' ? t.textKey : '';
  // PS 段落用 \r 分隔，段内软回车是 \u0003；长度不变，区间下标仍然对得上
  const content = rawContent.replace(/[\r\u0003]/g, '\n');
  const shape0: Desc = isObj(list(t.textShape)[0]) ? list(t.textShape)[0] : {};
  const trRaw: Desc = isObj(t.transform) ? t.transform : isObj(shape0.transform) ? shape0.transform : {};
  const transform = {
    xx: num(trRaw.xx, 1),
    xy: num(trRaw.xy, 0),
    yx: num(trRaw.yx, 0),
    yy: num(trRaw.yy, 1),
    tx: num(trRaw.tx, 0),
    ty: num(trRaw.ty, 0),
  };
  const rotatedOrSkewed = Math.abs(transform.xy) > 1e-4 || Math.abs(transform.yx) > 1e-4;
  const scaleY = Math.hypot(transform.yx, transform.yy) || 1;
  const scaleX = Math.hypot(transform.xx, transform.xy) || 1;

  const paraRanges = list(t.paragraphStyleRange);
  const firstPara: Desc = isObj(paraRanges[0]) && isObj(paraRanges[0].paragraphStyle) ? paraRanges[0].paragraphStyle : {};
  const defaultAutoLeading = num(firstPara.autoLeadingPercentage, 1.2);

  const len = content.length;
  const runs: TextRun[] = [];
  for (const r of list(t.textStyleRange)) {
    if (!isObj(r)) continue;
    const start = Math.max(0, Math.min(len, num(r.from)));
    const end = Math.max(0, Math.min(len, num(r.to, len)));
    if (end <= start) continue;
    const st: Desc = isObj(r.textStyle) ? r.textStyle : {};
    const base: Desc = isObj(st.baseParentStyle) ? st.baseParentStyle : {};
    const s: Desc = { ...base, ...st };
    runs.push(readRun(s, start, end, ctx, scaleY, defaultAutoLeading));
  }
  if (runs.length === 0 && len > 0) {
    runs.push(readRun({}, 0, len, ctx, scaleY, defaultAutoLeading));
  }

  const paragraphs = paraRanges
    .filter(isObj)
    .map((p: Desc) => ({
      start: Math.max(0, Math.min(len, num(p.from))),
      end: Math.max(0, Math.min(len, num(p.to, len))),
      align: ALIGN[enumVal(isObj(p.paragraphStyle) ? p.paragraphStyle.align : undefined, 'left')] || 'left',
    }))
    .filter((p) => p.end > p.start || len === 0);
  if (paragraphs.length === 0) paragraphs.push({ start: 0, end: len, align: 'left' as TextAlign });

  const mode = enumVal(shape0.char, 'paint') === 'box' ? 'box' : 'point';
  const orientation = enumVal(shape0.orientation ?? t.orientation, 'horizontal') === 'vertical' ? 'vertical' : 'horizontal';

  const click = isObj(t.textClickPoint) ? t.textClickPoint : null;
  let anchor = { x: layer.bounds.left, y: layer.bounds.bottom };
  if (click) {
    anchor = {
      x: (num(click.horizontal) / 100) * ctx.docW,
      y: (num(click.vertical) / 100) * ctx.docH,
    };
  } else {
    ctx.warnings.push(`文字「${layer.name}」没有读到锚点，用图层边界估算位置`);
  }

  let box: Rect | undefined;
  if (mode === 'box') {
    const b = rect(shape0.bounds, ctx.res);
    if (b) {
      box = {
        left: anchor.x + b.left * scaleX,
        top: anchor.y + b.top * scaleY,
        right: anchor.x + b.right * scaleX,
        bottom: anchor.y + b.bottom * scaleY,
      };
    } else {
      box = { ...layer.bounds };
    }
  }

  const warpStyle = enumVal(isObj(t.warp) ? t.warp.warpStyle : undefined, 'warpNone');
  const ir: TextIR = {
    content,
    runs,
    paragraphs,
    mode,
    orientation,
    anchor,
    transform,
    rotatedOrSkewed,
    warped: warpStyle !== 'warpNone' && warpStyle !== '',
  };
  if (box) ir.box = box;
  return ir;
}

function readRun(s: Desc, start: number, end: number, ctx: Ctx, scaleY: number, defaultAutoLeading: number): TextRun {
  const sizePx =
    s.impliedFontSize !== undefined ? px(s.impliedFontSize, ctx.res) : px(s.size ?? { _unit: 'pointsUnit', _value: 12 }, ctx.res) * scaleY;
  const hasLeading = s.leading !== undefined || s.impliedLeading !== undefined;
  const autoLeading = typeof s.autoLeading === 'boolean' ? s.autoLeading : !hasLeading;
  let leadingPx: number | null = null;
  if (!autoLeading) {
    leadingPx = s.impliedLeading !== undefined ? px(s.impliedLeading, ctx.res) : px(s.leading, ctx.res) * scaleY;
    if (!(leadingPx > 0)) leadingPx = null;
  }
  const caps = enumVal(s.fontCaps, 'normal');
  const underline = enumVal(s.underline, 'underlineOff');
  const strike = enumVal(s.strikethrough, 'strikethroughOff');
  const c: RGBA = isObj(s.color) ? color(s.color) : { r: 0, g: 0, b: 0, a: 1 };
  return {
    start,
    end,
    fontPostScriptName: String(s.fontPostScriptName ?? ''),
    fontFamily: String(s.fontName ?? ''),
    fontStyle: String(s.fontStyleName ?? 'Regular'),
    sizePx,
    color: c,
    tracking: num(s.tracking, 0),
    leadingPx,
    autoLeadingPct: defaultAutoLeading,
    underline: underline !== 'underlineOff' && underline !== '',
    strikethrough: strike !== 'strikethroughOff' && strike !== '',
    caps: caps === 'allCaps' ? 'all' : caps === 'smallCaps' ? 'small' : 'none',
    baselineShiftPx:
      s.impliedBaselineShift !== undefined ? px(s.impliedBaselineShift, ctx.res) : px(s.baselineShift, ctx.res) * scaleY,
    fauxBold: s.syntheticBold === true,
    fauxItalic: s.syntheticItalic === true,
    horizontalScale: s.horizontalScale === undefined ? 1 : num(s.horizontalScale, 100) / 100,
    verticalScale: s.verticalScale === undefined ? 1 : num(s.verticalScale, 100) / 100,
  };
}
