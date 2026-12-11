// PS 端发来的原始数据（信封）与归一化后的中间表示（IR）。
//
// 原始数据里的描述符采用 UXP batchPlay 的 JSON 写法：
//   对象  {"_obj": "类名", 键: 值...}
//   枚举  {"_enum": "类型", "_value": "值"}
//   单位  {"_unit": "pixelsUnit", "_value": 12}
// CEP 面板的 ExtendScript 把 ActionDescriptor 按同样写法序列化，所以以后换成 UXP 插件，
// 这一层（normalize.ts）不用改。

export type Desc = { [key: string]: any };

/** 图层树：组有 children（顶层在前，和 PS 图层面板顺序一致）。 */
export type RawTreeNode = { id: number; children?: RawTreeNode[] };

export type RawLayer = {
  /** executeActionGet(图层) 的结果 */
  desc: Desc;
  /** 矢量蒙版路径（形状图层的形状就在这里）：executeActionGet(path=vectorMask, 图层) 的结果 */
  path?: Desc | null;
};

export type RawEnvelope = {
  format: 'ps2figma/raw-v1';
  app: { name: string; version: string };
  document: {
    id: number;
    name: string;
    width: number; // px
    height: number; // px
    resolution: number; // ppi
    mode: string; // RGBColor / CMYKColor / Grsc ...
    profile?: string;
    bitsPerChannel?: number;
    globalAngle?: number; // 度
  };
  /** 选中的顶层图层（已去掉被选中组的子孙），顶层在前 */
  tree: RawTreeNode[];
  layers: { [id: string]: RawLayer };
};

// ---------------- IR ----------------

export type Rect = { left: number; top: number; right: number; bottom: number };
export type RGBA = { r: number; g: number; b: number; a: number }; // 0..1, sRGB
export type Vec2 = [number, number];

export type GradientStop = { position: number; color: RGBA };
export type GradientType = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';
export type Gradient = {
  type: GradientType;
  angle: number; // 度，PS 习惯：0 = 从左到右，90 = 从下到上
  scale: number; // 1 = 100%
  reverse: boolean;
  alignWithLayer: boolean;
  offset: { x: number; y: number }; // 百分比
  stops: GradientStop[]; // 已合并颜色和不透明度色标、已处理 reverse
};

export type FillIR =
  | { kind: 'solid'; color: RGBA }
  | { kind: 'gradient'; gradient: Gradient }
  | { kind: 'pattern' };

export type StrokeAlign = 'inside' | 'center' | 'outside';
export type StrokeIR = {
  width: number; // px
  align: StrokeAlign;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
  dash: number[]; // px；空数组 = 实线
  opacity: number;
  blendMode: string;
  fill: FillIR;
};

export type PathPoint = { anchor: Vec2; fwd: Vec2; bwd: Vec2 };
export type SubPath = { closed: boolean; points: PathPoint[] };
export type PathOp = 'add' | 'subtract' | 'intersect' | 'xor';
export type ShapeOrigin = {
  type: 'rect' | 'roundedRect' | 'ellipse' | 'line' | 'other';
  radii?: [number, number, number, number]; // 左上 右上 右下 左下
  transformed: boolean; // 实时形状被旋转/斜切过
  box?: Rect; // 实时形状记录的外框（keyOriginShapeBBox）
};
export type PathComponent = { op: PathOp; subpaths: SubPath[]; origin?: ShapeOrigin };

export type ShadowEffect = {
  kind: 'dropShadow' | 'innerShadow';
  blendMode: string;
  color: RGBA; // a = 不透明度
  angle: number; // 光源角度（度）
  distance: number;
  size: number;
  spread: number; // 0..100（投影的「扩展」、内阴影的「阻塞」）
  knocksOut?: boolean;
};
export type GlowEffect = {
  kind: 'outerGlow' | 'innerGlow';
  blendMode: string;
  color: RGBA;
  size: number;
  spread: number;
  usesGradient: boolean;
};
export type ColorOverlayEffect = { kind: 'colorOverlay'; blendMode: string; color: RGBA };
export type GradientOverlayEffect = {
  kind: 'gradientOverlay';
  blendMode: string;
  opacity: number;
  gradient: Gradient;
};
export type StrokeEffect = {
  kind: 'stroke';
  blendMode: string;
  opacity: number;
  size: number;
  position: StrokeAlign;
  fill: FillIR;
};
export type UnsupportedEffect = {
  kind: 'bevel' | 'patternOverlay' | 'satin' | 'unknown';
  psKey: string;
};
export type EffectIR =
  | ShadowEffect
  | GlowEffect
  | ColorOverlayEffect
  | GradientOverlayEffect
  | StrokeEffect
  | UnsupportedEffect;

export type TextRun = {
  start: number;
  end: number; // 不含
  fontPostScriptName: string;
  fontFamily: string;
  fontStyle: string;
  sizePx: number;
  color: RGBA;
  tracking: number; // 1/1000 em
  leadingPx: number | null; // null = 自动行距
  autoLeadingPct: number; // 自动行距百分比，1.2 = 120%
  underline: boolean;
  strikethrough: boolean;
  caps: 'none' | 'all' | 'small';
  baselineShiftPx: number;
  fauxBold: boolean;
  fauxItalic: boolean;
  horizontalScale: number; // 1 = 100%
  verticalScale: number;
};
export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type TextIR = {
  content: string; // 换行已统一为 \n
  runs: TextRun[];
  paragraphs: { start: number; end: number; align: TextAlign }[];
  mode: 'point' | 'box';
  orientation: 'horizontal' | 'vertical';
  /** 点文字：第一行基线的锚点（文档 px）；段落文字：文本框左上角 */
  anchor: { x: number; y: number };
  box?: Rect; // 段落文字的文本框（文档 px）
  /** 文字变换（旋转/斜切/缩放），单位矩阵 = 没变换 */
  transform: { xx: number; xy: number; yx: number; yy: number; tx: number; ty: number };
  rotatedOrSkewed: boolean;
  warped: boolean;
};

export type LayerKind =
  | 'group'
  | 'shape'
  | 'text'
  | 'pixel'
  | 'background'
  | 'smartObject'
  | 'adjustment'
  | 'solidFill'
  | 'gradientFill'
  | 'patternFill'
  | 'video'
  | '3d'
  | 'unknown';

export type LayerIR = {
  id: number;
  name: string;
  kind: LayerKind;
  visible: boolean;
  opacity: number; // 0..1
  fillOpacity: number; // 0..1
  blendMode: string; // PS 枚举值，比如 normal / multiply / passThrough
  clipped: boolean; // 剪贴到下方图层
  bounds: Rect; // 不含图层样式
  boundsWithEffects: Rect;
  hasUserMask: boolean; // 像素蒙版（且已启用）
  hasVectorMask: boolean; // 矢量蒙版（形状图层的形状本身不算）
  hasFilterMask: boolean; // 智能滤镜
  effects: EffectIR[]; // 只含启用的；图层样式整体被隐藏时为空
  children?: LayerIR[]; // 顶层在前
  shape?: { components: PathComponent[]; fill: FillIR | null; stroke: StrokeIR | null };
  fill?: FillIR; // 填充图层
  text?: TextIR;
  adjustmentType?: string;
};

export type DocIR = {
  name: string;
  width: number;
  height: number;
  resolution: number;
  colorMode: string;
  profile?: string;
  appVersion: string;
  layers: LayerIR[];
  warnings: string[];
};
