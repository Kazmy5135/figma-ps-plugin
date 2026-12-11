import { test } from 'node:test';
import assert from 'node:assert/strict';
import { px, layerOpacity, color } from '../src/ps/descriptor.ts';
import { detectPrimitive, subpathToSvg } from '../src/convert/geometry.ts';
import { matchFont } from '../src/convert/fonts.ts';
import { DEFAULT_RULES, mergeRules } from '../src/convert/rules.ts';
import { gradientPaint } from '../src/convert/paint.ts';
import { normalizeEnvelope } from '../src/ps/normalize.ts';
import { loadFixture } from './helpers.ts';

test('单位：pt/distance 按分辨率换算成 px', () => {
  assert.equal(px({ _unit: 'pointsUnit', _value: 12 }, 72), 12);
  assert.equal(px({ _unit: 'pointsUnit', _value: 12 }, 144), 24);
  assert.equal(px({ _unit: 'distanceUnit', _value: 36 }, 300), 150);
  assert.equal(px({ _unit: 'pixelsUnit', _value: 7 }, 300), 7);
  assert.equal(px(7, 300), 7);
  assert.ok(Math.abs(px({ _unit: 'millimetersUnit', _value: 25.4 }, 96) - 96) < 1e-9);
});

test('图层不透明度：0..255 和百分比两种写法', () => {
  assert.equal(layerOpacity(255), 1);
  assert.equal(layerOpacity({ _unit: 'percentUnit', _value: 50 }), 0.5);
  assert.equal(layerOpacity(undefined), 1);
});

test('颜色：RGB / 灰度 / HSB', () => {
  assert.deepEqual(color({ _obj: 'RGBColor', red: 255, grain: 0, blue: 51 }), { r: 1, g: 0, b: 0.2, a: 1 });
  assert.deepEqual(color({ _obj: 'grayscale', gray: 100 }), { r: 0, g: 0, b: 0, a: 1 });
  const hsb = color({ _obj: 'HSBColorClass', hue: { _unit: 'angleUnit', _value: 120 }, saturation: 100, brightness: 100 });
  assert.deepEqual([hsb.r, hsb.g, hsb.b], [0, 1, 0]);
});

test('几何：没有实时形状信息时，从路径识别圆角矩形的四角半径', () => {
  const env = loadFixture('button.json');
  delete env.layers['11'].path!.pathContents.pathComponents[0].origin;
  const doc = normalizeEnvelope(env);
  const comp = doc.layers[0].children![2].shape!.components[0];
  assert.equal(comp.origin, undefined);
  const prim = detectPrimitive(comp, true);
  assert.deepEqual(prim, { type: 'rect', box: { x: 20, y: 40, width: 200, height: 48 }, radii: [12, 12, 12, 12] });
});

test('几何：曲线段输出 C 命令', () => {
  const d = subpathToSvg(
    {
      closed: false,
      points: [
        { anchor: [0, 0], fwd: [10, 0], bwd: [0, 0] },
        { anchor: [20, 20], fwd: [20, 20], bwd: [20, 10] },
      ],
    },
    0,
    0,
  );
  assert.equal(d, 'M 0 0 C 10 0 20 10 20 20');
});

test('渐变：0° 线性渐变是从左到右的单位变换', () => {
  const p = gradientPaint(
    { type: 'linear', angle: 0, scale: 1, reverse: false, alignWithLayer: true, offset: { x: 0, y: 0 }, stops: [] },
    100,
    50,
  );
  if (p.type === 'SOLID') assert.fail();
  assert.deepEqual(p.gradientTransform, [
    [1, 0, 0],
    [0, 0.5, 0.25],
  ]);
});

test('渐变：对称渐变展开成两边对称的色标', () => {
  const p = gradientPaint(
    {
      type: 'reflected',
      angle: 0,
      scale: 1,
      reverse: false,
      alignWithLayer: true,
      offset: { x: 0, y: 0 },
      stops: [
        { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
      ],
    },
    100,
    100,
  );
  if (p.type === 'SOLID') assert.fail();
  assert.deepEqual(
    p.gradientStops.map((s) => [s.position, s.color.r]),
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
  );
});

const FONTS = [
  { family: 'Inter', style: 'Regular' },
  { family: 'Inter', style: 'Bold' },
  { family: 'Source Han Sans CN', style: 'Medium' },
  { family: 'Source Han Sans CN', style: 'Bold' },
  { family: 'Roboto', style: 'Semi Bold' },
  { family: 'Roboto', style: 'Regular' },
];

test('字体：族名+样式精确匹配', () => {
  const m = matchFont({ family: 'Source Han Sans CN', style: 'Medium', postScriptName: 'SourceHanSansCN-Medium' }, FONTS, DEFAULT_RULES);
  assert.deepEqual(m.font, { family: 'Source Han Sans CN', style: 'Medium' });
  assert.equal(m.exact, true);
});

test('字体：PS 给的是本地化族名时，用 PostScript 名找到', () => {
  const m = matchFont({ family: '思源黑体 CN', style: 'Bold', postScriptName: 'SourceHanSansCN-Bold' }, FONTS, DEFAULT_RULES);
  assert.deepEqual(m.font, { family: 'Source Han Sans CN', style: 'Bold' });
  assert.equal(m.exact, true);
});

test('字体：样式写法不同（SemiBold / Semi Bold）也能对上', () => {
  const m = matchFont({ family: 'Roboto', style: 'SemiBold', postScriptName: 'Roboto-SemiBold' }, FONTS, DEFAULT_RULES);
  assert.deepEqual(m.font, { family: 'Roboto', style: 'Semi Bold' });
});

test('字体：缺字体时回退，并按字重找最接近的样式', () => {
  const m = matchFont({ family: 'Fancy Font', style: 'Bold', postScriptName: 'FancyFont-Bold' }, FONTS, DEFAULT_RULES);
  assert.deepEqual(m.font, { family: 'Inter', style: 'Bold' });
  assert.equal(m.exact, false);
});

test('字体：fontMap 规则优先', () => {
  const rules = mergeRules({ text: { fontMap: { 'FancyFont-Bold': { family: 'Roboto', style: 'Regular' } } } });
  const m = matchFont({ family: 'Fancy Font', style: 'Bold', postScriptName: 'FancyFont-Bold' }, FONTS, rules);
  assert.deepEqual(m.font, { family: 'Roboto', style: 'Regular' });
});

test('规则：部分覆盖时其余保持默认', () => {
  const r = mergeRules({ groupAs: 'frame', text: { baselineRatio: 0.4 } });
  assert.equal(r.groupAs, 'frame');
  assert.equal(r.text.baselineRatio, 0.4);
  assert.equal(r.text.autoLeading, 'percent');
  assert.equal(r.clippingMask, 'mask');
  assert.equal(DEFAULT_RULES.groupAs, 'group'); // 默认值没被改
});
