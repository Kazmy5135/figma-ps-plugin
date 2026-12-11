import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byId, close, planFor } from './helpers.ts';
import type { EllipseSpec, GroupSpec, ImageSpec, RectSpec, TextSpec, VectorSpec, BooleanSpec } from '../src/convert/plan.ts';

// ---------- 验收按钮：圆角矩形 + 文字 + 投影 + 像素图层 ----------

test('按钮：组 → group，保持层级和顺序', () => {
  const plan = planFor('button.json');
  assert.equal(plan.nodes.length, 1);
  const g = plan.nodes[0] as GroupSpec;
  assert.equal(g.kind, 'group');
  assert.equal(g.name, '按钮');
  assert.equal(g.blendMode, 'PASS_THROUGH');
  assert.deepEqual(
    g.children.map((c) => [c.kind, c.name]),
    [
      ['text', '确定'],
      ['image', '图标'],
      ['rect', '底板'],
    ],
  );
  // 最外层 Frame 包住含投影的范围
  assert.deepEqual(plan.root.box, { x: 8, y: 34, width: 224, height: 70 });
});

test('按钮：实时圆角矩形 → Rectangle，四角圆角是数值', () => {
  const r = byId(planFor('button.json').nodes, 11) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(r.box, { x: 20, y: 40, width: 200, height: 48 });
  assert.deepEqual(r.cornerRadii, [12, 12, 12, 12]);
  assert.deepEqual(r.fills[0], {
    type: 'SOLID',
    color: { r: 0.2314, g: 0.5098, b: 0.9647 },
    opacity: 1,
    blendMode: 'NORMAL',
  });
});

test('按钮：投影 → DROP_SHADOW（角度/距离/大小换算）', () => {
  const r = byId(planFor('button.json').nodes, 11) as RectSpec;
  assert.deepEqual(r.effects, [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.25 },
      offset: { x: 0, y: 4 },
      radius: 12,
      spread: 0,
      visible: true,
      blendMode: 'MULTIPLY',
      showShadowBehindNode: false,
    },
  ]);
});

test('按钮：文字 → Text（字体、字号、颜色、字距、行距、居中锚点）', () => {
  const t = byId(planFor('button.json').nodes, 13) as TextSpec;
  assert.equal(t.kind, 'text');
  assert.equal(t.characters, '确定');
  assert.equal(t.align, 'CENTER');
  const run = t.runs[0];
  assert.deepEqual(run.font, { family: 'Source Han Sans CN', style: 'Medium', postScriptName: 'SourceHanSansCN-Medium' });
  assert.equal(run.fontSize, 16);
  assert.deepEqual(run.letterSpacing, { unit: 'PERCENT', value: 5 });
  assert.deepEqual(run.lineHeight, { unit: 'PERCENT', value: 120 });
  assert.deepEqual((run.fills[0] as any).color, { r: 1, g: 1, b: 1 });
  assert.equal(t.layout.mode, 'point');
  if (t.layout.mode === 'point') {
    assert.equal(t.layout.anchorX, 120);
    assert.equal(t.layout.baselineY, 71);
    assert.equal(t.layout.anchorFrac, 0.5);
    assert.equal(t.layout.firstLineHeight, 19.2);
    assert.equal(t.layout.baselineRatio, 0.436);
  }
});

test('按钮：像素图层 → 栅格图，并列在栅格化清单里', () => {
  const plan = planFor('button.json');
  const img = byId(plan.nodes, 12) as ImageSpec;
  assert.equal(img.kind, 'image');
  assert.equal(img.rasterKey, 12);
  assert.ok(close(img.opacity, 230 / 255, 0.001));
  assert.deepEqual(plan.rasterRequests, [{ layerId: 12, name: '图标', reason: '像素图层' }]);
  assert.deepEqual(plan.report.rasterized.map((r) => r.name), ['图标']);
});

// ---------- 形状 ----------

test('形状：实时椭圆 → Ellipse；渐变填充和虚线外描边', () => {
  const e = byId(planFor('shapes.json').nodes, 21) as EllipseSpec;
  assert.equal(e.kind, 'ellipse');
  assert.deepEqual(e.box, { x: 60, y: 60, width: 80, height: 80 });
  const f = e.fills[0];
  assert.equal(f.type, 'GRADIENT_LINEAR');
  if (f.type === 'GRADIENT_LINEAR') {
    // 角度 90：从下（黑）到上（白）
    assert.deepEqual(f.gradientTransform, [
      [0, -1, 1],
      [1, 0, 0],
    ]);
    assert.deepEqual(
      f.gradientStops.map((s) => [s.position, s.color.r]),
      [
        [0, 0],
        [1, 1],
      ],
    );
  }
  assert.deepEqual(e.stroke, {
    paints: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 1, blendMode: 'NORMAL' }],
    weight: 2,
    align: 'OUTSIDE',
    cap: 'ROUND',
    join: 'ROUND',
    dashPattern: [4, 2],
  });
});

test('形状：任意路径 → Vector，锚点对应', () => {
  const v = byId(planFor('shapes.json').nodes, 22) as VectorSpec;
  assert.equal(v.kind, 'vector');
  assert.deepEqual(v.origin, { x: 160, y: 60 });
  assert.equal(v.paths[0].data, 'M 40 0 L 80 80 L 0 80 L 40 0 Z');
});

test('形状：非实时的矩形路径也识别成 Rectangle；填充不透明度进 paint', () => {
  const r = byId(planFor('shapes.json').nodes, 23) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(r.cornerRadii, [0, 0, 0, 0]);
  assert.ok(close(r.fills[0].opacity, 128 / 255, 0.001));
  assert.equal(r.opacity, 1);
});

test('形状：减去顶层形状 → 布尔运算 SUBTRACT', () => {
  const b = byId(planFor('shapes.json').nodes, 24) as BooleanSpec;
  assert.equal(b.kind, 'boolean');
  assert.equal(b.operation, 'SUBTRACT');
  assert.equal(b.children.length, 2);
  assert.equal(b.fills.length, 1);
});

test('形状：旋转过的实时矩形 → Vector，并记为近似', () => {
  const plan = planFor('shapes.json');
  const v = byId(plan.nodes, 25) as VectorSpec;
  assert.equal(v.kind, 'vector');
  assert.ok(plan.report.approximated.some((a) => a.layerId === 25));
});

test('形状：关掉 detectPrimitivesFromPath 后非实时矩形走 Vector', () => {
  const plan = planFor('shapes.json', { detectPrimitivesFromPath: false });
  assert.equal(byId(plan.nodes, 23)!.kind, 'vector');
  assert.equal(byId(plan.nodes, 21)!.kind, 'ellipse'); // 实时形状不受影响
});

// ---------- 文字（144 ppi，pt → px 要乘 2） ----------

test('文字：多段样式、pt→px 换算、行距、全大写', () => {
  const t = byId(planFor('text.json').nodes, 31) as TextSpec;
  assert.equal(t.characters, 'Hello\nWorld');
  assert.equal(t.runs.length, 2);
  assert.equal(t.runs[0].fontSize, 24);
  assert.deepEqual(t.runs[0].lineHeight, { unit: 'PIXELS', value: 36 });
  assert.deepEqual(t.runs[0].letterSpacing, { unit: 'PERCENT', value: 10 });
  assert.equal(t.runs[0].font.style, 'Bold');
  assert.equal(t.runs[1].textCase, 'UPPER');
  assert.deepEqual([t.runs[1].start, t.runs[1].end], [6, 11]);
  if (t.layout.mode === 'point') {
    assert.equal(t.layout.anchorX, 100);
    assert.equal(t.layout.baselineY, 100);
  } else assert.fail('应为点文字');
});

test('文字：段落文字 → 固定宽度文本框，右对齐，下划线', () => {
  const t = byId(planFor('text.json').nodes, 32) as TextSpec;
  assert.equal(t.align, 'RIGHT');
  assert.ok(close(t.opacity, 0.8, 0.001));
  assert.deepEqual(t.layout, { mode: 'box', box: { x: 300, y: 200, width: 200, height: 100 }, resize: 'HEIGHT' });
  assert.equal(t.runs[0].textDecoration, 'UNDERLINE');
  assert.deepEqual(t.runs[0].lineHeight, { unit: 'PERCENT', value: 150 });
});

test('文字：旋转文字默认栅格化；规则改成 ignoreTransform 后转成文字', () => {
  const p1 = planFor('text.json');
  assert.equal(byId(p1.nodes, 33)!.kind, 'image');
  assert.ok(p1.report.rasterized.some((r) => r.layerId === 33 && r.detail === '文字旋转/斜切'));
  const p2 = planFor('text.json', { text: { transformed: 'ignoreTransform' } });
  assert.equal(byId(p2.nodes, 33)!.kind, 'text');
});

test('文字：自动行距规则 auto → Figma AUTO', () => {
  const t = byId(planFor('button.json', { text: { autoLeading: 'auto' } }).nodes, 13) as TextSpec;
  assert.deepEqual(t.runs[0].lineHeight, { unit: 'AUTO' });
});

// ---------- 图层样式 ----------

test('样式：内阴影/颜色叠加/渐变叠加/描边 → effects/fills/strokes', () => {
  const r = byId(planFor('effects.json').nodes, 41) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(
    r.fills.map((f) => [f.type, f.opacity]),
    [
      ['SOLID', 1],
      ['GRADIENT_RADIAL', 0.6],
      ['SOLID', 0.8],
    ],
  );
  const grad = r.fills[1];
  if (grad.type !== 'SOLID') {
    // 不透明度中点 25% → 多一个色标
    assert.deepEqual(
      grad.gradientStops.map((s) => [s.position, s.color.a]),
      [
        [0, 1],
        [0.25, 0.5],
        [1, 0],
      ],
    );
  }
  assert.equal(r.stroke!.weight, 3);
  assert.equal(r.stroke!.align, 'OUTSIDE');
  assert.deepEqual(r.stroke!.paints[0], { type: 'SOLID', color: { r: 0, g: 1, b: 0 }, opacity: 1, blendMode: 'NORMAL' });
  assert.equal(r.effects.length, 1);
  const s = r.effects[0];
  assert.equal(s.type, 'INNER_SHADOW');
  assert.deepEqual(s.offset, { x: 2.5, y: 4.33 }); // 全局光 120°
  assert.equal(s.radius, 8);
  assert.equal(s.spread, 2);
  assert.equal(s.color.a, 0.5);
});

test('样式：斜面浮雕 → 栅格化并说明原因；规则 drop 时丢掉样式', () => {
  const p1 = planFor('effects.json');
  assert.equal(byId(p1.nodes, 42)!.kind, 'image');
  assert.ok(p1.report.rasterized.some((r) => r.layerId === 42 && r.detail.includes('斜面和浮雕')));
  const p2 = planFor('effects.json', { unsupportedEffect: 'drop' });
  assert.equal(byId(p2.nodes, 42)!.kind, 'rect');
  assert.ok(p2.report.approximated.some((r) => r.layerId === 42));
});

test('样式：外发光近似成偏移 0 的投影（未启用的斜面浮雕不影响）', () => {
  const plan = planFor('effects.json');
  const r = byId(plan.nodes, 43) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(r.effects[0].offset, { x: 0, y: 0 });
  assert.equal(r.effects[0].radius, 10);
  assert.equal(r.effects[0].blendMode, 'SCREEN');
  assert.ok(plan.report.approximated.some((a) => a.layerId === 43 && a.detail.includes('外发光')));
});

test('样式：文字描边样式 + 多个投影', () => {
  const t = byId(planFor('effects.json').nodes, 44) as TextSpec;
  assert.equal(t.kind, 'text');
  assert.equal(t.stroke!.weight, 2);
  assert.equal(t.stroke!.align, 'CENTER');
  assert.equal(t.effects.length, 2); // 第三个未启用
  assert.deepEqual(t.effects[1].offset, { x: 0, y: 8 });
  assert.equal(t.effects[1].spread, 8);
  assert.equal(t.effects[1].radius, 8);
});

test('样式：形状描边和描边样式冲突，按规则取舍', () => {
  const p1 = planFor('effects.json');
  const r1 = byId(p1.nodes, 45) as RectSpec;
  assert.equal(r1.stroke!.align, 'INSIDE');
  assert.equal(r1.stroke!.weight, 1);
  const r2 = byId(planFor('effects.json', { styleStrokeConflict: 'useStyleStroke' }).nodes, 45) as RectSpec;
  assert.equal(r2.stroke!.align, 'OUTSIDE');
  assert.equal(r2.stroke!.weight, 4);
});

// ---------- 组 ----------

test('组：不透明度、混合模式、隐藏图层、组上的投影', () => {
  const plan = planFor('groups.json');
  const card = byId(plan.nodes, 50) as GroupSpec;
  assert.equal(card.kind, 'group');
  assert.equal(card.blendMode, 'MULTIPLY');
  assert.ok(close(card.opacity, 128 / 255, 0.001));
  assert.equal(card.children.length, 3);
  const hidden = byId(plan.nodes, 51)!;
  assert.equal(hidden.visible, false);
  const inner = byId(plan.nodes, 52) as GroupSpec;
  assert.equal(inner.blendMode, 'PASS_THROUGH');
  assert.deepEqual(inner.effects[0].offset, { x: 3, y: 5.196 });
});

test('组：剪贴蒙版 → 蒙版组（底层保留，复制一份当蒙版）', () => {
  const inner = byId(planFor('groups.json').nodes, 52) as GroupSpec;
  const clip = inner.children[0] as GroupSpec;
  assert.equal(clip.name, '头像框（剪贴组）');
  const [masked, base] = clip.children as [GroupSpec, RectSpec];
  assert.equal(base.kind, 'rect');
  assert.equal(base.name, '头像框');
  assert.equal(masked.children.length, 2);
  assert.equal(masked.children[0].kind, 'image');
  assert.equal(masked.children[1].isMask, true);
  assert.equal(masked.children[1].kind, 'rect');
});

test('组：Figma 没有的混合模式换成最接近的并记录', () => {
  const plan = planFor('groups.json');
  assert.equal(byId(plan.nodes, 55)!.blendMode, 'HARD_LIGHT');
  assert.ok(plan.report.approximated.some((a) => a.layerId === 55 && a.detail.includes('亮光')));
  const p2 = planFor('groups.json', { unsupportedBlendMode: 'normal' });
  assert.equal(byId(p2.nodes, 55)!.blendMode, 'NORMAL');
});

test('组：含调整图层的组、带蒙版的组 → 整组栅格化', () => {
  const plan = planFor('groups.json');
  assert.equal(byId(plan.nodes, 56)!.kind, 'image');
  assert.equal(byId(plan.nodes, 59)!.kind, 'image');
  assert.deepEqual(
    plan.rasterRequests.map((r) => r.layerId).sort((a, b) => a - b),
    [53, 56, 59],
  );
  assert.ok(plan.report.rasterized.some((r) => r.layerId === 56 && r.detail.includes('色相/饱和度 1')));
});

test('组：规则 groupAs=frame、hiddenLayers=skip', () => {
  const plan = planFor('groups.json', { groupAs: 'frame', hiddenLayers: 'skip' });
  const card = byId(plan.nodes, 50) as GroupSpec;
  assert.equal(card.kind, 'frame');
  assert.equal(card.children.length, 2);
  assert.equal(byId(plan.nodes, 51), undefined);
});

// ---------- 栅格化与跳过 ----------

test('栅格：智能对象、带蒙版像素层、图案填充、带蒙版文字 → 图片；纯色填充图层 → 矩形', () => {
  const plan = planFor('raster.json');
  const kinds = Object.fromEntries([71, 72, 73, 74, 77].map((id) => [id, byId(plan.nodes, id)!.kind]));
  assert.deepEqual(kinds, { 71: 'image', 72: 'image', 73: 'rect', 74: 'image', 77: 'image' });
  assert.equal(byId(plan.nodes, 71)!.blendMode, 'SCREEN');
  const fill = byId(plan.nodes, 73) as RectSpec;
  assert.deepEqual(fill.box, { x: 0, y: 0, width: 400, height: 300 });
  assert.deepEqual((fill.fills[0] as any).color, { r: 0.75, g: 0.75, b: 0.75 });
  assert.ok(close(fill.opacity, 0.4, 0.001));
  const reasons = Object.fromEntries(plan.report.rasterized.map((r) => [r.layerId, r.detail]));
  assert.deepEqual(reasons, { 71: '智能对象', 72: '像素图层', 74: '图案填充图层', 77: '带像素蒙版' });
});

test('栅格：顶层调整图层、空图层跳过并记录；非 sRGB 文档给提示', () => {
  const plan = planFor('raster.json');
  assert.deepEqual(
    plan.report.skipped.map((s) => s.layerId),
    [75, 76],
  );
  assert.ok(plan.report.warnings.some((w) => w.includes('Display P3')));
});
