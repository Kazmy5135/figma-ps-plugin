// 照着 Plan 在 Figma 里建节点。只在 Figma 插件主线程里跑。
import type {
  BooleanSpec,
  EffectSpec,
  GroupSpec,
  ImageSpec,
  NodeSpec,
  PaintSpec,
  Plan,
  Report,
  StrokeSpec,
  TextSpec,
  VectorSpec,
} from './convert/plan.ts';
import type { Rules } from './convert/rules.ts';
import { matchFont } from './convert/fonts.ts';

export type RasterImage = { bytes: Uint8Array; bounds: { left: number; top: number; right: number; bottom: number } };

type Container = FrameNode;
type Origin = { x: number; y: number };
type Ctx = {
  rules: Rules;
  report: Report;
  rasters: Map<number, RasterImage>;
  imageHashes: Map<number, string>;
  fonts: Map<string, FontName>;
  count: number;
};

function safe(f: () => void) {
  try {
    f();
  } catch (e) {
    /* 不影响结果的可选操作 */
  }
}

const fontKey = (f: { family: string; style: string; postScriptName: string }) => `${f.family}\u0000${f.style}\u0000${f.postScriptName}`;

export async function applyPlan(
  plan: Plan,
  rasters: Map<number, RasterImage>,
  rules: Rules,
  at?: { x: number; y: number },
): Promise<{ root: FrameNode; created: number; report: Report }> {
  const report: Report = JSON.parse(JSON.stringify(plan.report));
  const ctx: Ctx = { rules, report, rasters, imageHashes: new Map(), fonts: new Map(), count: 0 };
  await loadFonts(plan.nodes, ctx);

  const box = plan.root.box;
  const root = figma.createFrame();
  root.name = plan.root.name;
  root.fills = [];
  root.clipsContent = false;
  root.resize(Math.max(1, box.width), Math.max(1, box.height));
  const c = at || { x: figma.viewport.center.x - box.width / 2, y: figma.viewport.center.y - box.height / 2 };
  root.x = Math.round(c.x);
  root.y = Math.round(c.y);
  figma.currentPage.appendChild(root);
  safe(() => root.setPluginData('ps2figma', JSON.stringify({ doc: plan.docName, at: Date.now() })));

  const origin = { x: box.x, y: box.y };
  for (const spec of plan.nodes.slice().reverse()) {
    await build(spec, root, origin, ctx);
  }
  safe(() => {
    figma.currentPage.selection = [root];
    figma.viewport.scrollAndZoomIntoView([root]);
  });
  return { root, created: ctx.count, report };
}

// ---------------- 字体 ----------------

function collectTextSpecs(nodes: NodeSpec[], out: TextSpec[] = []): TextSpec[] {
  for (const n of nodes) {
    if (n.kind === 'text') out.push(n);
    if ('children' in n) collectTextSpecs(n.children, out);
  }
  return out;
}

async function loadFonts(nodes: NodeSpec[], ctx: Ctx) {
  const texts = collectTextSpecs(nodes);
  if (texts.length === 0) return;
  const available = (await figma.listAvailableFontsAsync()).map((f) => f.fontName);
  const seen = new Set<string>();
  for (const t of texts) {
    for (const r of t.runs) {
      const key = fontKey(r.font);
      if (seen.has(key)) continue;
      seen.add(key);
      const m = matchFont(r.font, available, ctx.rules);
      let font: FontName = m.font;
      try {
        await figma.loadFontAsync(font);
      } catch (e) {
        font = { family: 'Inter', style: 'Regular' };
        await figma.loadFontAsync(font);
      }
      ctx.fonts.set(key, font);
      if (!m.exact || font !== m.font) {
        const wanted = `${r.font.family} ${r.font.style}${r.font.postScriptName ? `（${r.font.postScriptName}）` : ''}`;
        if (!ctx.report.missingFonts.some((x) => x.wanted === wanted)) {
          ctx.report.missingFonts.push({ wanted, used: `${font.family} ${font.style}` });
        }
      }
    }
  }
}

// ---------------- 通用属性 ----------------

function toPaint(p: PaintSpec): Paint {
  if (p.type === 'SOLID') return { type: 'SOLID', color: p.color, opacity: p.opacity, blendMode: p.blendMode };
  return {
    type: p.type,
    gradientStops: p.gradientStops,
    gradientTransform: p.gradientTransform,
    opacity: p.opacity,
    blendMode: p.blendMode,
  } as GradientPaint;
}

function toEffect(e: EffectSpec): Effect {
  if (e.type === 'DROP_SHADOW') {
    return {
      type: 'DROP_SHADOW',
      color: e.color,
      offset: e.offset,
      radius: e.radius,
      spread: e.spread,
      visible: true,
      blendMode: e.blendMode as BlendMode,
      showShadowBehindNode: !!e.showShadowBehindNode,
    };
  }
  return {
    type: 'INNER_SHADOW',
    color: e.color,
    offset: e.offset,
    radius: e.radius,
    spread: e.spread,
    visible: true,
    blendMode: e.blendMode as BlendMode,
  };
}

function setCommon(node: SceneNode & BlendMixin, spec: NodeSpec, ctx: Ctx) {
  node.name = spec.name;
  node.visible = spec.visible;
  node.opacity = spec.opacity;
  try {
    node.blendMode = spec.blendMode as BlendMode;
  } catch (e) {
    /* 个别节点不接受 PASS_THROUGH */
  }
  if (spec.effects.length) node.effects = spec.effects.map(toEffect);
  safe(() => node.setPluginData('psLayerId', String(spec.psLayerId)));
  ctx.count++;
}

function setStroke(node: MinimalStrokesMixin, s: StrokeSpec | undefined) {
  if (!s) {
    // figma.createVector() 默认带 1px 黑描边，没有描边时要显式清掉
    if (node.strokes.length) node.strokes = [];
    return;
  }
  node.strokes = s.paints.map(toPaint);
  node.strokeWeight = s.weight;
  node.strokeAlign = s.align;
  const g = node as any;
  try {
    if (s.join) g.strokeJoin = s.join;
    if (s.cap && 'strokeCap' in g) g.strokeCap = s.cap;
    if (s.dashPattern) g.dashPattern = s.dashPattern;
  } catch (e) {
    /* 可选属性，设不上就算了 */
  }
}

function place(node: SceneNode & LayoutMixin, x: number, y: number, w: number, h: number, origin: Origin) {
  node.resize(Math.max(0.01, w), Math.max(0.01, h));
  node.x = x - origin.x;
  node.y = y - origin.y;
}

// ---------------- 建节点 ----------------

async function build(spec: NodeSpec, container: Container, origin: Origin, ctx: Ctx): Promise<SceneNode | null> {
  let node: SceneNode | null = null;
  switch (spec.kind) {
    case 'rect': {
      const r = figma.createRectangle();
      container.appendChild(r);
      place(r, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
      const [tl, tr, br, bl] = spec.cornerRadii;
      if (tl === tr && tr === br && br === bl) r.cornerRadius = tl;
      else {
        r.topLeftRadius = tl;
        r.topRightRadius = tr;
        r.bottomRightRadius = br;
        r.bottomLeftRadius = bl;
      }
      r.fills = spec.fills.map(toPaint);
      setStroke(r, spec.stroke);
      setCommon(r, spec, ctx);
      node = r;
      break;
    }
    case 'ellipse': {
      const e = figma.createEllipse();
      container.appendChild(e);
      place(e, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
      e.fills = spec.fills.map(toPaint);
      setStroke(e, spec.stroke);
      setCommon(e, spec, ctx);
      node = e;
      break;
    }
    case 'vector':
      node = buildVector(spec, container, origin, ctx);
      break;
    case 'boolean':
      node = await buildBoolean(spec, container, origin, ctx);
      break;
    case 'text':
      node = buildText(spec, container, origin, ctx);
      break;
    case 'image':
      node = buildImage(spec, container, origin, ctx);
      break;
    case 'group':
    case 'frame':
      node = await buildGroup(spec, container, origin, ctx);
      break;
  }
  if (node && spec.isMask && 'isMask' in node) {
    (node as any).isMask = true;
  }
  return node;
}

function buildVector(spec: VectorSpec, container: Container, origin: Origin, ctx: Ctx): VectorNode {
  const v = figma.createVector();
  container.appendChild(v);
  v.x = 0;
  v.y = 0;
  v.vectorPaths = spec.paths;
  // Figma 会把路径归一化到包围盒左上角并相应移动节点；读回来的 x/y 就是这段偏移
  const dx = v.x;
  const dy = v.y;
  v.x = spec.origin.x - origin.x + dx;
  v.y = spec.origin.y - origin.y + dy;
  v.fills = spec.fills.map(toPaint);
  setStroke(v, spec.stroke);
  setCommon(v, spec, ctx);
  return v;
}

async function buildBoolean(spec: BooleanSpec, container: Container, origin: Origin, ctx: Ctx): Promise<BooleanOperationNode | null> {
  const kids: SceneNode[] = [];
  for (const c of spec.children) {
    const n = await build(c, container, origin, ctx);
    if (n) kids.push(n);
  }
  if (kids.length === 0) return null;
  const fn = { UNION: figma.union, SUBTRACT: figma.subtract, INTERSECT: figma.intersect, EXCLUDE: figma.exclude }[spec.operation];
  const b = fn.call(figma, kids, container);
  b.fills = spec.fills.map(toPaint);
  setStroke(b, spec.stroke);
  setCommon(b, spec, ctx);
  return b;
}

function buildText(spec: TextSpec, container: Container, origin: Origin, ctx: Ctx): TextNode {
  const t = figma.createText();
  container.appendChild(t);
  const first = ctx.fonts.get(fontKey(spec.runs[0].font)) || { family: 'Inter', style: 'Regular' };
  t.fontName = first;
  t.characters = spec.characters;
  const len = spec.characters.length;
  for (const r of spec.runs) {
    const s = Math.max(0, Math.min(len, r.start));
    const e = Math.max(s, Math.min(len, r.end));
    if (e <= s) continue;
    const font = ctx.fonts.get(fontKey(r.font)) || first;
    const tryDo = (f: () => void) => {
      try {
        f();
      } catch (err) {
        /* 某些字体不支持某些属性（比如小型大写） */
      }
    };
    tryDo(() => t.setRangeFontName(s, e, font));
    tryDo(() => t.setRangeFontSize(s, e, Math.max(1, r.fontSize)));
    tryDo(() => t.setRangeFills(s, e, r.fills.map(toPaint)));
    tryDo(() => t.setRangeLetterSpacing(s, e, r.letterSpacing));
    tryDo(() => t.setRangeLineHeight(s, e, r.lineHeight as LineHeight));
    tryDo(() => t.setRangeTextDecoration(s, e, r.textDecoration));
    tryDo(() => t.setRangeTextCase(s, e, r.textCase));
  }
  t.textAlignHorizontal = spec.align;
  setStroke(t, spec.stroke);
  setCommon(t, spec, ctx);

  const L = spec.layout;
  if (L.mode === 'point') {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
    // PS 点文字的锚点在第一行基线上；Figma 文字框从行框顶部开始。
    // 基线距行框顶 ≈ 行高/2 + 系数×字号（系数见规则 text.baselineRatio）
    const baselineOffset = L.firstLineHeight / 2 + L.baselineRatio * L.firstFontSize;
    t.x = L.anchorX - t.width * L.anchorFrac - origin.x;
    t.y = L.baselineY - baselineOffset - origin.y;
  } else {
    t.textAutoResize = 'NONE';
    t.resize(Math.max(1, L.box.width), Math.max(1, L.box.height));
    if (L.resize === 'HEIGHT') t.textAutoResize = 'HEIGHT';
    t.x = L.box.x - origin.x;
    t.y = L.box.y - origin.y;
  }
  return t;
}

function buildImage(spec: ImageSpec, container: Container, origin: Origin, ctx: Ctx): RectangleNode {
  const r = figma.createRectangle();
  container.appendChild(r);
  const ras = ctx.rasters.get(spec.rasterKey);
  if (ras) {
    let hash = ctx.imageHashes.get(spec.rasterKey);
    if (!hash) {
      hash = figma.createImage(ras.bytes).hash;
      ctx.imageHashes.set(spec.rasterKey, hash);
    }
    const b = ras.bounds;
    place(r, b.left, b.top, b.right - b.left, b.bottom - b.top, origin);
    r.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: hash }];
  } else {
    const b = spec.estimatedBox;
    place(r, b.x, b.y, b.width, b.height, origin);
    r.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 }, opacity: 0.6 }];
    r.strokes = [{ type: 'SOLID', color: { r: 1, g: 0.2, b: 0.2 } }];
    r.dashPattern = [4, 4];
    if (!ctx.report.skipped.some((s) => s.layerId === spec.psLayerId)) {
      ctx.report.skipped.push({ layerId: spec.psLayerId, name: spec.name, detail: 'PS 没有返回这一层的图片，放了占位框' });
    }
  }
  setCommon(r, spec, ctx);
  if (!ras) r.name = `[缺图] ${spec.name}`;
  return r;
}

async function buildGroup(spec: GroupSpec, container: Container, origin: Origin, ctx: Ctx): Promise<SceneNode | null> {
  if (spec.kind === 'frame') {
    const f = figma.createFrame();
    container.appendChild(f);
    place(f, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
    f.fills = [];
    f.clipsContent = false;
    const inner = { x: spec.box.x, y: spec.box.y };
    for (const c of spec.children.slice().reverse()) await build(c, f, inner, ctx);
    setCommon(f, spec, ctx);
    return f;
  }
  const kids: SceneNode[] = [];
  for (const c of spec.children.slice().reverse()) {
    const n = await build(c, container, origin, ctx);
    if (n) kids.push(n);
  }
  if (kids.length === 0) return null;
  const g = figma.group(kids, container);
  setCommon(g, spec, ctx);
  return g;
}
