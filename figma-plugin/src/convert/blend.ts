import type { FBlend } from './plan.ts';
import type { Rules } from './rules.ts';

/** PS 混合模式（AM 枚举值）→ Figma。exact=false 表示 Figma 没有，用的是最接近的。 */
const TABLE: { [ps: string]: [FBlend, boolean] } = {
  normal: ['NORMAL', true],
  passThrough: ['PASS_THROUGH', true],
  dissolve: ['NORMAL', false],
  darken: ['DARKEN', true],
  multiply: ['MULTIPLY', true],
  colorBurn: ['COLOR_BURN', true],
  linearBurn: ['LINEAR_BURN', true],
  darkerColor: ['DARKEN', false],
  lighten: ['LIGHTEN', true],
  screen: ['SCREEN', true],
  colorDodge: ['COLOR_DODGE', true],
  linearDodge: ['LINEAR_DODGE', true],
  lighterColor: ['LIGHTEN', false],
  overlay: ['OVERLAY', true],
  softLight: ['SOFT_LIGHT', true],
  hardLight: ['HARD_LIGHT', true],
  vividLight: ['HARD_LIGHT', false],
  linearLight: ['HARD_LIGHT', false],
  pinLight: ['HARD_LIGHT', false],
  hardMix: ['HARD_LIGHT', false],
  difference: ['DIFFERENCE', true],
  exclusion: ['EXCLUSION', true],
  blendSubtraction: ['DIFFERENCE', false],
  subtract: ['DIFFERENCE', false],
  blendDivide: ['COLOR_DODGE', false],
  divide: ['COLOR_DODGE', false],
  hue: ['HUE', true],
  saturation: ['SATURATION', true],
  color: ['COLOR', true],
  luminosity: ['LUMINOSITY', true],
};

export type BlendResult = { mode: FBlend; exact: boolean };

export function mapBlend(ps: string, rules: Rules, isContainer = false): BlendResult {
  const hit = TABLE[ps];
  if (!hit) return { mode: isContainer ? 'PASS_THROUGH' : 'NORMAL', exact: ps === '' };
  let [mode, exact] = hit;
  if (mode === 'PASS_THROUGH' && !isContainer) mode = 'NORMAL';
  if (!exact && rules.unsupportedBlendMode === 'normal') mode = 'NORMAL';
  return { mode, exact };
}

export const PS_BLEND_NAMES: { [ps: string]: string } = {
  dissolve: '溶解',
  darkerColor: '深色',
  lighterColor: '浅色',
  vividLight: '亮光',
  linearLight: '线性光',
  pinLight: '点光',
  hardMix: '实色混合',
  blendSubtraction: '减去',
  subtract: '减去',
  blendDivide: '划分',
  divide: '划分',
};
