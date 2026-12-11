// IR → Figma 节点描述（Plan）。所有「怎么转」的取舍都在这里，按 Rules 走。
import type {
  DocIR,
  EffectIR,
  FillIR,
  GradientOverlayEffect,
  LayerIR,
  PathComponent,
  ColorOverlayEffect,
  Rect,
  StrokeEffect,
  StrokeIR,
  TextIR,
} from '../ps/types.ts';
import type {
  BooleanSpec,
  Box,
  EffectSpec,
  FBlend,
  GroupSpec,
  ImageSpec,
  NodeSpec,
  PaintSpec,
  Plan,
  Report,
  StrokeSpec,
  TextRunSpec,
  TextSpec,
  VectorSpec,
} from './plan.ts';
import type { Rules } from './rules.ts';
import { mapBlend, PS_BLEND_NAMES } from './blend.ts';
import { fillToPaint, round, solid } from './paint.ts';
import { controlBounds, detectPrimitive, rectToBox, subpathToSvg, unionRects } from './geometry.ts';

type Ctx = { rules: Rules; doc: DocIR; plan: Plan };

const EFFECT_NAMES: { [k: string]: string } = {
  bevel: '斜面和浮雕',
  patternOverlay: '图案叠加',
  satin: '光泽',
  outerGlow: '外发光',
  innerGlow: '内发光',
  unknown: '未知图层样式',
};

const KIND_NAMES: { [k: string]: string } = {
  pixel: '像素图层',
  background: '背景图层',
  smartObject: '智能对象',
  video: '视频图层',
  '3d': '3D 图层',
  patternFill: '图案填充图层',
};

export function convertDocument(doc: DocIR, rules: Rules): Plan {
  const report: Report = { rasterized: [], approximated: [], skipped: [], warnings: [...doc.warnings], missingFonts: [] };
  const plan: Plan = {
    docName: doc.name,
    root: { name: doc.name, box: { x: 0, y: 0, width: doc.width, height: doc.height } },
    nodes: [],
    rasterRequests: [],
    report,
  };
  const ctx: Ctx = { rules, doc, plan };
  plan.nodes = convertList(doc.layers, ctx, true);

  if (rules.rootContainer === 'selection') {
    const u = unionRects(collectBounds(doc.layers, rules));
    if (u) plan.root.box = rectToBox(u);
  }
  const names = doc.layers.map((l) => l.name);
  plan.root.name = `${doc.name} / ${names.length <= 3 ? names.join('、') : names.slice(0, 3).join('、') + ' 等'}`;
  return plan;
}

function collectBounds(layers: LayerIR[], rules: Rules): Rect[] {
  return layers
    .filter((l) => l.visible || rules.hiddenLayers === 'keep')
    .filter((l) => l.kind !== 'adjustment')
    .map((l) => l.boundsWithEffects); // 组的边界在 normalize 里已经改成子图层并集
}

// ---------------- 列表（处理剪贴蒙版） ----------------

function convertList(layers: LayerIR[], ctx: Ctx, topLevel = false): NodeSpec[] {
  const out: NodeSpec[] = [];
  let pendingClip: LayerIR[] = []; // 顶层在前，所以被剪贴的图层先出现，底层在它们后面
  const flushClipped = (why: string | null) => {
    for (const c of pendingClip) {
      const s = convertLayer(c, ctx, topLevel);
      if (s) out.push(s);
      if (why) approx(ctx, c, why);
    }
    pendingClip = [];
  };
  for (const l of layers) {
    if (!l.visible && ctx.rules.hiddenLayers === 'skip') {
      continue;
    }
    if (l.clipped) {
      pendingClip.push(l);
      continue;
    }
    const base = convertLayer(l, ctx, topLevel);
    if (pendingClip.length === 0) {
      if (base) out.push(base);
      continue;
    }
    if (ctx.rules.clippingMask === 'ignore' || !base) {
      flushClipped(base ? '剪贴蒙版按规则忽略' : '剪贴蒙版的底层没有转换，剪贴关系已忽略');
      if (base) out.push(base);
      continue;
    }
    if (base.kind === 'group' || base.kind === 'frame') {
      flushClipped('剪贴到图层组的剪贴蒙版暂不支持，剪贴关系已忽略');
      out.push(base);
      continue;
    }
    const clipped = pendingClip.map((c) => convertLayer(c, ctx, false)).filter((s): s is NodeSpec => !!s);
    pendingClip = [];
    const mask = makeMaskCopy(base);
    const masked: GroupSpec = {
      kind: 'group',
      name: '剪贴内容',
      psLayerId: l.id,
      visible: true,
      opacity: 1,
      blendMode: 'PASS_THROUGH',
      effects: [],
      box: rectToBox(l.bounds),
      children: [...clipped, mask],
    };
    out.push({
      kind: 'group',
      name: `${l.name}（剪贴组）`,
      psLayerId: l.id,
      visible: true,
      opacity: 1,
      blendMode: 'PASS_THROUGH',
      effects: [],
      box: rectToBox(l.boundsWithEffects),
      children: [masked, base],
    });
  }
  if (pendingClip.length) flushClipped('剪贴蒙版的底层没有选中，剪贴关系已忽略');
  return out;
}

/** 剪贴底层的复制品当蒙版：去掉样式和描边，填充不透明度拉满（蒙版只看形状）。 */
function makeMaskCopy(base: NodeSpec): NodeSpec {
  const m: any = JSON.parse(JSON.stringify(base));
  m.name = `${base.name}（蒙版）`;
  m.isMask = true;
  m.visible = true;
  m.opacity = 1;
  m.blendMode = 'NORMAL';
  m.effects = [];
  delete m.stroke;
  if (Array.isArray(m.fills)) {
    m.fills = m.fills.length ? [{ ...m.fills[0], opacity: 1, blendMode: 'NORMAL' }] : [solid({ r: 0, g: 0, b: 0, a: 1 })];
  }
  if (m.kind === 'text') for (const r of m.runs) r.fills = [solid({ r: 0, g: 0, b: 0, a: 1 })];
  return m as NodeSpec;
}

// ---------------- 单个图层 ----------------

function convertLayer(l: LayerIR, ctx: Ctx, topLevel: boolean): NodeSpec | null {
  const reason = rasterReason(l, ctx, topLevel);
  if (reason === 'skip') return null;
  if (reason) return rasterize(l, ctx, reason);

  switch (l.kind) {
    case 'group':
      return convertGroup(l, ctx);
    case 'shape':
      return convertShape(l, ctx);
    case 'text':
      return convertText(l, ctx);
    case 'solidFill':
    case 'gradientFill':
      return convertFillLayer(l, ctx);
    default:
      return rasterize(l, ctx, KIND_NAMES[l.kind] || `${l.kind} 图层`);
  }
}

function isEmpty(l: LayerIR) {
  const b = l.boundsWithEffects;
  return !(b.right > b.left && b.bottom > b.top);
}

/** 返回栅格化原因；null = 可以转原生；'skip' = 跳过 */
function rasterReason(l: LayerIR, ctx: Ctx, topLevel: boolean): string | null | 'skip' {
  const r = ctx.rules;
  if (l.kind === 'adjustment') {
    const why = topLevel
      ? '顶层的调整图层无法单独转换（它作用于下面的图层）'
      : r.adjustmentLayer === 'skip'
        ? '调整图层按规则跳过'
        : '调整图层（所在组已栅格化）';
    if (topLevel || r.adjustmentLayer === 'skip') skip(ctx, l, why);
    return 'skip';
  }
  if (l.kind === 'group' && (!l.children || l.children.length === 0)) {
    skip(ctx, l, '空图层组');
    return 'skip';
  }
  if (isEmpty(l)) {
    skip(ctx, l, '图层没有内容');
    return 'skip';
  }
  if (KIND_NAMES[l.kind]) return KIND_NAMES[l.kind];

  if (l.kind === 'group') {
    if ((l.hasUserMask || l.hasVectorMask) && r.groupMask === 'rasterize') return '图层组带蒙版';
    if (r.adjustmentLayer === 'rasterizeParent') {
      const adj = l.children!.find((c) => c.kind === 'adjustment' && (c.visible || r.hiddenLayers === 'keep'));
      if (adj) return `组内有调整图层「${adj.name}」`;
    }
    if (r.groupOverlayEffect === 'rasterize') {
      const fx = l.effects.find((e) => e.kind === 'colorOverlay' || e.kind === 'gradientOverlay' || e.kind === 'stroke');
      if (fx) return `组上的图层样式：${fx.kind === 'colorOverlay' ? '颜色叠加' : fx.kind === 'gradientOverlay' ? '渐变叠加' : '描边'}`;
    }
  } else {
    if ((l.hasUserMask || l.hasVectorMask) && r.layerMask === 'rasterize') return l.hasUserMask ? '带像素蒙版' : '带矢量蒙版';
    if (l.hasFilterMask) return '带智能滤镜';
  }
  const unsupported = unsupportedEffects(l, r);
  if (unsupported.length && r.unsupportedEffect === 'rasterize') return `图层样式：${unsupported.join('、')}`;

  if (l.kind === 'text' && l.text) {
    const t = l.text;
    if (r.text.transformed === 'rasterize') {
      if (t.warped) return '文字变形';
      if (t.rotatedOrSkewed) return '文字旋转/斜切';
      if (t.orientation === 'vertical') return '竖排文字';
    }
  }
  if (l.kind === 'shape' && l.shape) {
    if (l.shape.fill && l.shape.fill.kind === 'pattern') return '图案填充';
    if (l.shape.stroke && l.shape.stroke.fill.kind === 'pattern') return '图案描边';
  }
  if (l.effects.some((e) => e.kind === 'stroke' && e.fill.kind === 'pattern') && r.unsupportedEffect === 'rasterize') {
    return '图案描边样式';
  }
  if (l.kind === 'solidFill' || l.kind === 'gradientFill') {
    if (!l.fill) return '填充图层读不到内容';
  }
  return null;
}

function unsupportedEffects(l: LayerIR, r: Rules): string[] {
  return l.effects
    .filter(
      (e) =>
        e.kind === 'bevel' ||
        e.kind === 'patternOverlay' ||
        e.kind === 'satin' ||
        e.kind === 'unknown' ||
        ((e.kind === 'outerGlow' || e.kind === 'innerGlow') && (r.glow === 'unsupported' || e.usesGradient)),
    )
    .map((e) => EFFECT_NAMES[e.kind] || e.kind);
}

function rasterize(l: LayerIR, ctx: Ctx, reason: string): ImageSpec {
  ctx.plan.rasterRequests.push({ layerId: l.id, name: l.name, reason });
  ctx.plan.report.rasterized.push({ layerId: l.id, name: l.name, detail: reason });
  return {
    kind: 'image',
    name: l.name,
    psLayerId: l.id,
    visible: l.visible,
    opacity: round(l.opacity, 4),
    blendMode: blend(l, ctx, false),
    effects: [],
    rasterKey: l.id,
    estimatedBox: rectToBox(l.boundsWithEffects),
  };
}

function skip(ctx: Ctx, l: LayerIR, why: string) {
  ctx.plan.report.skipped.push({ layerId: l.id, name: l.name, detail: why });
}

function approx(ctx: Ctx, l: LayerIR, why: string) {
  const list = ctx.plan.report.approximated;
  if (!list.some((i) => i.layerId === l.id && i.detail === why)) list.push({ layerId: l.id, name: l.name, detail: why });
}

function blend(l: LayerIR, ctx: Ctx, container: boolean): FBlend {
  const b = mapBlend(l.blendMode, ctx.rules, container);
  if (!b.exact) approx(ctx, l, `混合模式「${PS_BLEND_NAMES[l.blendMode] || l.blendMode}」Figma 没有，换成了 ${b.mode}`);
  return b.mode;
}

function common(l: LayerIR, ctx: Ctx, container = false) {
  return {
    name: l.name,
    psLayerId: l.id,
    visible: l.visible,
    opacity: round(l.opacity, 4),
    blendMode: blend(l, ctx, container),
    effects: convertShadows(l, ctx),
  };
}

// ---------------- 组 ----------------

function convertGroup(l: LayerIR, ctx: Ctx): NodeSpec | null {
  const children = convertList(l.children || [], ctx);
  if (children.length === 0) {
    skip(ctx, l, '组内没有可转换的图层');
    return null;
  }
  dropUnsupported(l, ctx);
  if (l.effects.some((e) => e.kind === 'colorOverlay' || e.kind === 'gradientOverlay' || e.kind === 'stroke')) {
    approx(ctx, l, '组上的颜色叠加/渐变叠加/描边样式按规则丢弃');
  }
  const u = unionRects(collectBounds(l.children || [], ctx.rules)) || l.boundsWithEffects;
  const spec: GroupSpec = {
    ...common(l, ctx, true),
    kind: ctx.rules.groupAs,
    box: rectToBox(u),
    children,
  };
  return spec;
}

function dropUnsupported(l: LayerIR, ctx: Ctx) {
  const names = unsupportedEffects(l, ctx.rules);
  if (names.length && ctx.rules.unsupportedEffect === 'drop') approx(ctx, l, `图层样式「${names.join('、')}」按规则丢弃`);
}

// ---------------- 阴影类效果 ----------------

function convertShadows(l: LayerIR, ctx: Ctx): EffectSpec[] {
  const out: EffectSpec[] = [];
  const keepBlend = ctx.rules.shadow.keepBlendMode;
  for (const e of l.effects) {
    if (e.kind === 'dropShadow' || e.kind === 'innerShadow') {
      const th = (e.angle * Math.PI) / 180;
      const spreadPx = (e.size * e.spread) / 100;
      const eff: EffectSpec = {
        type: e.kind === 'dropShadow' ? 'DROP_SHADOW' : 'INNER_SHADOW',
        color: { r: round(e.color.r, 4), g: round(e.color.g, 4), b: round(e.color.b, 4), a: round(e.color.a, 4) },
        offset: { x: round(-e.distance * Math.cos(th), 3), y: round(e.distance * Math.sin(th), 3) },
        radius: round(Math.max(0, e.size - spreadPx), 3),
        spread: round(spreadPx, 3),
        visible: true,
        blendMode: keepBlend ? mapBlend(e.blendMode, ctx.rules).mode : 'NORMAL',
      };
      if (e.kind === 'dropShadow') eff.showShadowBehindNode = e.knocksOut === false;
      out.push(eff);
    } else if ((e.kind === 'outerGlow' || e.kind === 'innerGlow') && ctx.rules.glow === 'shadow' && !e.usesGradient) {
      const spreadPx = (e.size * e.spread) / 100;
      out.push({
        type: e.kind === 'outerGlow' ? 'DROP_SHADOW' : 'INNER_SHADOW',
        color: { r: round(e.color.r, 4), g: round(e.color.g, 4), b: round(e.color.b, 4), a: round(e.color.a, 4) },
        offset: { x: 0, y: 0 },
        radius: round(Math.max(0, e.size - spreadPx), 3),
        spread: round(spreadPx, 3),
        visible: true,
        blendMode: keepBlend ? mapBlend(e.blendMode, ctx.rules).mode : 'NORMAL',
      });
      approx(ctx, l, `${EFFECT_NAMES[e.kind]}近似成了${e.kind === 'outerGlow' ? '投影' : '内阴影'}（偏移 0）`);
    }
  }
  // Figma 的效果列表：内阴影画在投影上面，顺序不影响结果
  return out;
}

// ---------------- 填充 / 描边 ----------------

/** 内容填充 + 渐变叠加 + 颜色叠加（Figma fills 数组底层在前）。返回 null 表示有 Figma 不支持的填充。 */
function buildFills(content: FillIR | null, l: LayerIR, box: Box, ctx: Ctx): PaintSpec[] {
  const fills: PaintSpec[] = [];
  if (content) {
    const p = fillToPaint(content, box.width, box.height, l.fillOpacity);
    if (p) fills.push(p);
  }
  const go = l.effects.filter((e): e is GradientOverlayEffect => e.kind === 'gradientOverlay');
  for (const g of go.reverse()) {
    const b = mapBlend(g.blendMode, ctx.rules);
    if (!b.exact) approx(ctx, l, '渐变叠加的混合模式 Figma 没有');
    fills.push(fillToPaint({ kind: 'gradient', gradient: g.gradient }, box.width, box.height, g.opacity, b.mode)!);
  }
  const co = l.effects.filter((e): e is ColorOverlayEffect => e.kind === 'colorOverlay');
  for (const c of co.reverse()) {
    const b = mapBlend(c.blendMode, ctx.rules);
    if (!b.exact) approx(ctx, l, '颜色叠加的混合模式 Figma 没有');
    fills.push(solid(c.color, 1, b.mode));
  }
  return fills;
}

const ALIGN_MAP = { inside: 'INSIDE', center: 'CENTER', outside: 'OUTSIDE' } as const;

function shapeStroke(s: StrokeIR, l: LayerIR, box: Box): StrokeSpec | undefined {
  const p = fillToPaint(s.fill, box.width, box.height, s.opacity * l.fillOpacity);
  if (!p) return undefined;
  const spec: StrokeSpec = {
    paints: [p],
    weight: round(s.width, 3),
    align: ALIGN_MAP[s.align],
    cap: s.cap === 'round' ? 'ROUND' : s.cap === 'square' ? 'SQUARE' : 'NONE',
    join: s.join === 'round' ? 'ROUND' : s.join === 'bevel' ? 'BEVEL' : 'MITER',
  };
  if (s.dash.length) spec.dashPattern = s.dash.map((d) => round(d, 3));
  return spec;
}

function styleStroke(e: StrokeEffect, box: Box, ctx: Ctx, l: LayerIR): StrokeSpec | undefined {
  const b = mapBlend(e.blendMode, ctx.rules);
  if (!b.exact) approx(ctx, l, '描边样式的混合模式 Figma 没有');
  const p = fillToPaint(e.fill, box.width, box.height, e.opacity, b.mode);
  if (!p) return undefined;
  return { paints: [p], weight: round(e.size, 3), align: ALIGN_MAP[e.position] };
}

function pickStroke(l: LayerIR, own: StrokeSpec | undefined, box: Box, ctx: Ctx): StrokeSpec | undefined {
  const fxs = l.effects.filter((e): e is StrokeEffect => e.kind === 'stroke');
  if (fxs.length > 1) approx(ctx, l, '多个描边样式只保留了一个');
  const fx = fxs[0] ? styleStroke(fxs[0], box, ctx, l) : undefined;
  if (own && fx) {
    approx(ctx, l, ctx.rules.styleStrokeConflict === 'keepShapeStroke' ? '形状描边和描边样式同时存在，只保留了形状描边' : '形状描边和描边样式同时存在，只保留了描边样式');
    return ctx.rules.styleStrokeConflict === 'keepShapeStroke' ? own : fx;
  }
  return own || fx;
}

// ---------------- 形状 ----------------

function convertShape(l: LayerIR, ctx: Ctx): NodeSpec | null {
  const shape = l.shape!;
  dropUnsupported(l, ctx);
  const comps = shape.components.filter((c) => c.subpaths.some((s) => s.points.length > 0));
  if (comps.length === 0) {
    skip(ctx, l, '形状没有路径');
    return null;
  }
  const base = common(l, ctx);

  if (comps.length === 1) {
    const prim = detectPrimitive(comps[0], ctx.rules.detectPrimitivesFromPath);
    if (prim) {
      const fills = buildFills(shape.fill, l, prim.box, ctx);
      const stroke = pickStroke(l, shape.stroke ? shapeStroke(shape.stroke, l, prim.box) : undefined, prim.box, ctx);
      if (prim.type === 'rect') {
        return { ...base, kind: 'rect', box: prim.box, cornerRadii: prim.radii, fills, ...(stroke ? { stroke } : {}) };
      }
      return { ...base, kind: 'ellipse', box: prim.box, fills, ...(stroke ? { stroke } : {}) };
    }
    if (comps[0].origin && comps[0].origin.transformed) approx(ctx, l, '实时形状被旋转/斜切，转成了矢量路径');
  }

  const cb = controlBounds(comps);
  const box = rectToBox(cb);
  // 让渐变按图层边界铺（和 PS「与图层对齐」一致）
  const paintBox = rectToBox(l.bounds);
  const fills = buildFills(shape.fill, l, paintBox, ctx);
  const stroke = pickStroke(l, shape.stroke ? shapeStroke(shape.stroke, l, paintBox) : undefined, paintBox, ctx);

  if (comps.length === 1 || comps.every((c, i) => i === 0 || c.op === 'add')) {
    // 都是「合并」：一个矢量节点放多条路径
    const v = vectorOf(comps, l.name, l.id, cb.left, cb.top, box);
    return { ...base, ...v, fills, ...(stroke ? { stroke } : {}) };
  }

  // 有减去/相交/排除：按 PS 的顺序折叠成布尔运算
  let acc: NodeSpec = { ...vectorOf([comps[0]], `${l.name} 路径1`, l.id, cb.left, cb.top, box), ...emptyStyle(l) };
  for (let i = 1; i < comps.length; i++) {
    const c = comps[i];
    const v: NodeSpec = { ...vectorOf([c], `${l.name} 路径${i + 1}`, l.id, cb.left, cb.top, box), ...emptyStyle(l) };
    const op = c.op === 'subtract' ? 'SUBTRACT' : c.op === 'intersect' ? 'INTERSECT' : c.op === 'xor' ? 'EXCLUDE' : 'UNION';
    if (acc.kind === 'boolean' && acc.operation === op && op !== 'SUBTRACT') {
      acc.children.push(v);
    } else {
      acc = { ...emptyStyle(l), kind: 'boolean', name: `${l.name} ${op}`, operation: op, children: [acc, v], fills: [] } as BooleanSpec;
    }
  }
  const result = acc as BooleanSpec;
  return { ...result, ...base, kind: 'boolean', fills, ...(stroke ? { stroke } : {}) };
}

/** 布尔运算的子路径：要有填充（Figma 用子节点的填充几何做布尔，没填充会退化成描边线），外观由布尔节点自己的填充决定 */
function emptyStyle(l: LayerIR) {
  return { psLayerId: l.id, visible: true, opacity: 1, blendMode: 'NORMAL' as FBlend, effects: [], fills: [solid({ r: 0, g: 0, b: 0, a: 1 })] };
}

function vectorOf(comps: PathComponent[], name: string, id: number, ox: number, oy: number, box: Box) {
  return {
    kind: 'vector' as const,
    name,
    psLayerId: id,
    origin: { x: round(ox, 3), y: round(oy, 3) },
    paths: comps.flatMap((c) =>
      c.subpaths.filter((s) => s.points.length > 0).map((s) => ({ windingRule: 'NONZERO' as const, data: subpathToSvg(s, ox, oy) })),
    ),
    box,
  } satisfies Partial<VectorSpec>;
}

// ---------------- 填充图层 ----------------

function convertFillLayer(l: LayerIR, ctx: Ctx): NodeSpec | null {
  dropUnsupported(l, ctx);
  const box = rectToBox(l.bounds);
  const fills = buildFills(l.fill || null, l, box, ctx);
  const stroke = pickStroke(l, undefined, box, ctx);
  return { ...common(l, ctx), kind: 'rect', box, cornerRadii: [0, 0, 0, 0], fills, ...(stroke ? { stroke } : {}) };
}

// ---------------- 文字 ----------------

const TEXT_ALIGN = { left: 'LEFT', center: 'CENTER', right: 'RIGHT', justify: 'JUSTIFIED' } as const;

function convertText(l: LayerIR, ctx: Ctx): TextSpec | null {
  const t = l.text as TextIR;
  const r = ctx.rules;
  dropUnsupported(l, ctx);
  if (t.content.length === 0) {
    skip(ctx, l, '空文字');
    return null;
  }
  if (t.rotatedOrSkewed || t.warped || t.orientation === 'vertical') {
    approx(ctx, l, '文字的旋转/变形/竖排按规则忽略，按横排文字转换');
  }
  const align = t.paragraphs[0]?.align ?? 'left';
  if (t.paragraphs.some((p) => p.align !== align)) approx(ctx, l, '各段对齐方式不同，Figma 只能用一种，取第一段的');

  const nodeBox = rectToBox(t.box || l.bounds);
  const overlays = buildFills(null, l, nodeBox, ctx);

  const runs: TextRunSpec[] = t.runs.map((run) => {
    if (run.fauxBold || run.fauxItalic) approx(ctx, l, '仿粗体/仿斜体 Figma 没有');
    if (Math.abs(run.horizontalScale - 1) > 0.001 || Math.abs(run.verticalScale - 1) > 0.001) approx(ctx, l, '文字水平/垂直缩放 Figma 没有');
    if (Math.abs(run.baselineShiftPx) > 0.01) approx(ctx, l, '基线偏移 Figma 没有');
    if (run.underline && run.strikethrough) approx(ctx, l, '下划线和删除线同时存在，只保留下划线');
    let lineHeight: TextRunSpec['lineHeight'];
    if (run.leadingPx !== null) lineHeight = { unit: 'PIXELS', value: round(run.leadingPx, 3) };
    else if (r.text.autoLeading === 'percent') lineHeight = { unit: 'PERCENT', value: round(run.autoLeadingPct * 100, 3) };
    else lineHeight = { unit: 'AUTO' };
    return {
      start: run.start,
      end: run.end,
      font: { family: run.fontFamily, style: run.fontStyle, postScriptName: run.fontPostScriptName },
      fontSize: round(run.sizePx, 3),
      fills: [solid(run.color, l.fillOpacity), ...overlays],
      letterSpacing: { unit: 'PERCENT', value: round(run.tracking / 10, 3) },
      lineHeight,
      textDecoration: run.underline ? 'UNDERLINE' : run.strikethrough ? 'STRIKETHROUGH' : 'NONE',
      textCase: run.caps === 'all' ? 'UPPER' : run.caps === 'small' ? 'SMALL_CAPS' : 'ORIGINAL',
    };
  });

  const first = t.runs[0];
  const firstLineHeight =
    first.leadingPx !== null ? first.leadingPx : first.sizePx * (r.text.autoLeading === 'percent' ? first.autoLeadingPct : 1.2);
  const ratio = r.text.baselineRatioByFamily[first.fontFamily] ?? r.text.baselineRatio;

  const spec: TextSpec = {
    ...common(l, ctx),
    kind: 'text',
    characters: t.content,
    runs,
    align: TEXT_ALIGN[align],
    layout:
      t.mode === 'box' && t.box
        ? { mode: 'box', box: rectToBox(t.box), resize: r.text.boxResize === 'fixed' ? 'NONE' : 'HEIGHT' }
        : {
            mode: 'point',
            anchorX: round(t.anchor.x, 3),
            baselineY: round(t.anchor.y, 3),
            anchorFrac: align === 'center' ? 0.5 : align === 'right' ? 1 : 0,
            firstFontSize: round(first.sizePx, 3),
            firstLineHeight: round(firstLineHeight, 3),
            baselineRatio: ratio,
          },
  };
  const stroke = pickStroke(l, undefined, nodeBox, ctx);
  if (stroke) spec.stroke = stroke;
  return spec;
}

export type { EffectIR };
