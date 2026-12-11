// 转换结果：一棵「要在 Figma 里建什么」的节点描述树，加上要向 PS 要的栅格图和报告。
// 纯数据，不碰 figma API，方便单元测试；apply.ts 负责照着它建节点。
// 坐标全部是 PS 文档坐标（px），apply 时再换成相对父容器的坐标。

export type FRGB = { r: number; g: number; b: number };
export type FRGBA = FRGB & { a: number };
export type Transform2x3 = [[number, number, number], [number, number, number]];

export type FBlend =
  | 'PASS_THROUGH'
  | 'NORMAL'
  | 'DARKEN'
  | 'MULTIPLY'
  | 'LINEAR_BURN'
  | 'COLOR_BURN'
  | 'LIGHTEN'
  | 'SCREEN'
  | 'LINEAR_DODGE'
  | 'COLOR_DODGE'
  | 'OVERLAY'
  | 'SOFT_LIGHT'
  | 'HARD_LIGHT'
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | 'HUE'
  | 'SATURATION'
  | 'COLOR'
  | 'LUMINOSITY';

export type PaintSpec =
  | { type: 'SOLID'; color: FRGB; opacity: number; blendMode: FBlend }
  | {
      type: 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL' | 'GRADIENT_ANGULAR' | 'GRADIENT_DIAMOND';
      gradientStops: { position: number; color: FRGBA }[];
      gradientTransform: Transform2x3;
      opacity: number;
      blendMode: FBlend;
    };

export type EffectSpec = {
  type: 'DROP_SHADOW' | 'INNER_SHADOW';
  color: FRGBA;
  offset: { x: number; y: number };
  radius: number;
  spread: number;
  visible: true;
  blendMode: FBlend;
  showShadowBehindNode?: boolean;
};

export type StrokeSpec = {
  paints: PaintSpec[];
  weight: number;
  align: 'INSIDE' | 'CENTER' | 'OUTSIDE';
  cap?: 'NONE' | 'ROUND' | 'SQUARE';
  join?: 'MITER' | 'ROUND' | 'BEVEL';
  dashPattern?: number[];
};

export type Box = { x: number; y: number; width: number; height: number };

type Common = {
  name: string;
  psLayerId: number;
  visible: boolean;
  opacity: number;
  blendMode: FBlend;
  effects: EffectSpec[];
  isMask?: boolean;
};

export type RectSpec = Common & {
  kind: 'rect';
  box: Box;
  cornerRadii: [number, number, number, number]; // 左上 右上 右下 左下
  fills: PaintSpec[];
  stroke?: StrokeSpec;
};
export type EllipseSpec = Common & { kind: 'ellipse'; box: Box; fills: PaintSpec[]; stroke?: StrokeSpec };
export type VectorSpec = Common & {
  kind: 'vector';
  /** 路径坐标相对于 origin（文档坐标） */
  origin: { x: number; y: number };
  paths: { windingRule: 'NONZERO' | 'EVENODD'; data: string }[];
  box: Box; // 控制点包围盒，仅用于参考
  fills: PaintSpec[];
  stroke?: StrokeSpec;
};
export type BooleanSpec = Common & {
  kind: 'boolean';
  operation: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE';
  children: NodeSpec[]; // 底层在前（和 Figma 布尔运算的顺序一致）
  fills: PaintSpec[];
  stroke?: StrokeSpec;
};

export type TextRunSpec = {
  start: number;
  end: number;
  font: { family: string; style: string; postScriptName: string };
  fontSize: number;
  fills: PaintSpec[];
  letterSpacing: { unit: 'PERCENT'; value: number };
  lineHeight: { unit: 'PIXELS'; value: number } | { unit: 'PERCENT'; value: number } | { unit: 'AUTO' };
  textDecoration: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH';
  textCase: 'ORIGINAL' | 'UPPER' | 'SMALL_CAPS';
};
export type TextSpec = Common & {
  kind: 'text';
  characters: string;
  runs: TextRunSpec[];
  align: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED';
  stroke?: StrokeSpec;
  layout:
    | {
        mode: 'point';
        /** 第一行基线锚点 */
        anchorX: number;
        baselineY: number;
        /** 锚点在文字宽度上的位置：0 左、0.5 中、1 右 */
        anchorFrac: number;
        /** 第一行的字号和行高（px），用于估算基线 */
        firstFontSize: number;
        firstLineHeight: number;
        baselineRatio: number;
      }
    | { mode: 'box'; box: Box; resize: 'HEIGHT' | 'NONE' };
};
export type ImageSpec = Common & {
  kind: 'image';
  /** 向 PS 要的栅格图的 key（= PS 图层 id） */
  rasterKey: number;
  /** PS 给的图片边界没回来之前的估计边界 */
  estimatedBox: Box;
};
export type GroupSpec = Common & {
  kind: 'group' | 'frame';
  box: Box; // frame 用；group 由子节点决定
  children: NodeSpec[]; // 顶层在前
};

export type NodeSpec = RectSpec | EllipseSpec | VectorSpec | BooleanSpec | TextSpec | ImageSpec | GroupSpec;

export type RasterRequest = { layerId: number; name: string; reason: string };

export type ReportItem = { layerId: number; name: string; detail: string };

export type Report = {
  /** 被栅格化的图层及原因 */
  rasterized: ReportItem[];
  /** 转换了但有近似、外观可能不同 */
  approximated: ReportItem[];
  /** 没转换 */
  skipped: ReportItem[];
  /** 文档级提示 */
  warnings: string[];
  /** apply 阶段补：找不到、被替换的字体 */
  missingFonts: { wanted: string; used: string }[];
};

export type Plan = {
  docName: string;
  root: { name: string; box: Box };
  nodes: NodeSpec[]; // 顶层在前
  rasterRequests: RasterRequest[];
  report: Report;
};
