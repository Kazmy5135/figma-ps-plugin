// 转换规则：团队可以在 Figma 插件的「规则」页里改（存在本机 clientStorage），
// 只需写想改的键，其余用这里的默认值。

export type Rules = {
  /** 最外层容器：selection = 按选中图层的范围建 Frame；document = 按整个 PS 画布建 Frame */
  rootContainer: 'selection' | 'document';
  /** PS 图层组变成 Figma 的 group 还是 frame（frame 不裁切内容） */
  groupAs: 'group' | 'frame';
  /** 隐藏图层：keep = 照样转换并设为隐藏；skip = 不转换 */
  hiddenLayers: 'keep' | 'skip';
  /** 非实时形状的路径恰好是（圆角）矩形/椭圆时，也转成 Rectangle / Ellipse */
  detectPrimitivesFromPath: boolean;
  /** 剪贴蒙版：mask = 用 Figma 蒙版组还原（底层复制一份当蒙版）；ignore = 忽略剪贴关系 */
  clippingMask: 'mask' | 'ignore';
  /** 形状/文字上的像素蒙版、矢量蒙版：rasterize = 整层栅格化；ignore = 忽略蒙版 */
  layerMask: 'rasterize' | 'ignore';
  /** 带蒙版的图层组 */
  groupMask: 'rasterize' | 'ignore';
  /** 调整图层：rasterizeParent = 所在的组整体栅格化；skip = 跳过（顶层的调整图层总是跳过） */
  adjustmentLayer: 'rasterizeParent' | 'skip';
  /** Figma 没有对应物的图层样式（斜面浮雕、图案叠加、光泽）：rasterize = 整层栅格化；drop = 丢掉这个样式 */
  unsupportedEffect: 'rasterize' | 'drop';
  /** 外发光/内发光：shadow = 近似成偏移为 0 的投影/内阴影；unsupported = 按上一条处理 */
  glow: 'shadow' | 'unsupported';
  /** 形状本身有描边、又有「描边」图层样式时：keepShapeStroke = 保留形状描边；useStyleStroke = 用样式描边 */
  styleStrokeConflict: 'keepShapeStroke' | 'useStyleStroke';
  /** 组上的颜色叠加/渐变叠加/描边样式（Figma 组没有填充）：rasterize = 组整体栅格化；drop = 丢掉 */
  groupOverlayEffect: 'rasterize' | 'drop';
  /** Figma 不支持的混合模式：nearest = 换成最接近的；normal = 换成正常 */
  unsupportedBlendMode: 'nearest' | 'normal';
  shadow: {
    /** 阴影是否沿用 PS 的混合模式（PS 默认正片叠底） */
    keepBlendMode: boolean;
  };
  text: {
    /** 旋转/斜切/变形/竖排的文字：rasterize = 栅格化；ignoreTransform = 按未变换的横排文字转换 */
    transformed: 'rasterize' | 'ignoreTransform';
    /** PS 自动行距：percent = 按「自动行距百分比」（默认 120%）；auto = Figma 自动行高 */
    autoLeading: 'percent' | 'auto';
    /** 段落文字框：height = 固定宽度、高度自适应；fixed = 宽高都固定 */
    boxResize: 'height' | 'fixed';
    /** 点文字基线位置估算：基线距行框顶 = 行高/2 + 系数×字号。系数约等于 (字体 ascent - descent)/2 */
    baselineRatio: number;
    /** 按字体族单独指定上面的系数 */
    baselineRatioByFamily: { [family: string]: number };
    /** PS 字体 PostScript 名 → Figma 字体，优先级最高 */
    fontMap: { [postScriptName: string]: { family: string; style: string } };
    /** 找不到字体时用的字体 */
    fallbackFont: { family: string; style: string };
  };
};

export const DEFAULT_RULES: Rules = {
  rootContainer: 'selection',
  groupAs: 'group',
  hiddenLayers: 'keep',
  detectPrimitivesFromPath: true,
  clippingMask: 'mask',
  layerMask: 'rasterize',
  groupMask: 'rasterize',
  adjustmentLayer: 'rasterizeParent',
  unsupportedEffect: 'rasterize',
  glow: 'shadow',
  styleStrokeConflict: 'keepShapeStroke',
  groupOverlayEffect: 'rasterize',
  unsupportedBlendMode: 'nearest',
  shadow: { keepBlendMode: true },
  text: {
    transformed: 'rasterize',
    autoLeading: 'percent',
    boxResize: 'height',
    baselineRatio: 0.36,
    baselineRatioByFamily: {
      Inter: 0.363,
      Roboto: 0.342,
      Arial: 0.347,
      'Helvetica Neue': 0.36,
      'PingFang SC': 0.4,
      'Microsoft YaHei': 0.398,
      'Source Han Sans CN': 0.436,
      'Source Han Sans SC': 0.436,
      'Noto Sans SC': 0.436,
      'Noto Sans CJK SC': 0.436,
    },
    fontMap: {},
    fallbackFont: { family: 'Inter', style: 'Regular' },
  },
};

/** 把用户写的部分规则合并到默认规则上（对象深合并，数组/基本值直接覆盖）。 */
export function mergeRules(partial: unknown, base: Rules = DEFAULT_RULES): Rules {
  return deepMerge(base, partial) as Rules;
}

function deepMerge(base: any, over: any): any {
  if (over === undefined || over === null) return clone(base);
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return clone(over);
  if (typeof over !== 'object' || Array.isArray(over)) return clone(base);
  const out: any = {};
  for (const k of Object.keys(base)) out[k] = k in over ? deepMerge(base[k], over[k]) : clone(base[k]);
  for (const k of Object.keys(over)) if (!(k in base)) out[k] = clone(over[k]);
  return out;
}

function clone<T>(v: T): T {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}
