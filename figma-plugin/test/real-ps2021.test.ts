// 回归测试：真实 Photoshop 2021（22.5.0）导出的数据（out/ps-test/build.jsx 生成的验收样例，host.jsx extract 原样输出）。
// 手写样例覆盖不到的 PS 实际格式差异都在这里兜住。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byId, close, planFor } from './helpers.ts';
import { normalizeEnvelope } from '../src/ps/normalize.ts';
import { loadFixture } from './helpers.ts';
import type { EllipseSpec, GroupSpec, ImageSpec, RectSpec, TextSpec } from '../src/convert/plan.ts';

const plan = planFor('real-ps2021.json');

test('真实数据：图层描述符里 keyOriginType 是按路径组件排的列表，能读出实时形状', () => {
  const doc = normalizeEnvelope(loadFixture('real-ps2021.json'));
  const btn = doc.layers.find((l) => l.name === '按钮')!;
  const base = btn.children!.find((l) => l.name === '底板')!;
  const o = base.shape!.components[0].origin!;
  assert.equal(o.type, 'roundedRect');
  assert.deepEqual(o.radii, [12, 12, 12, 12]);
  assert.deepEqual(o.box, { left: 20, top: 40, right: 220, bottom: 88 });
  assert.equal(o.transformed, false);
});

test('真实数据：组的边界不用 PS 给的整张画布，而是子图层并集', () => {
  const g = byId(plan.nodes, 6) as GroupSpec;
  assert.deepEqual(g.box, { x: 8, y: 32, width: 224, height: 72 }); // 含底板投影
  assert.deepEqual(plan.root.box, { x: 8, y: 30, width: 702, height: 270 });
});

test('真实数据：圆角矩形 → Rectangle（r12）+ 投影', () => {
  const r = byId(plan.nodes, 2) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(r.box, { x: 20, y: 40, width: 200, height: 48 });
  assert.deepEqual(r.cornerRadii, [12, 12, 12, 12]);
  assert.equal(r.effects.length, 1);
  const e = r.effects[0];
  assert.equal(e.type, 'DROP_SHADOW');
  assert.deepEqual([e.offset.x, e.offset.y, e.radius], [0, 4, 12]);
});

test('真实数据：半径占满短边的圆角矩形（只有 4 个锚点）仍转成 Rectangle', () => {
  const r = byId(plan.nodes, 11) as RectSpec;
  assert.equal(r.kind, 'rect');
  assert.deepEqual(r.cornerRadii, [50, 50, 50, 50]);
  assert.deepEqual(r.box, { x: 600, y: 40, width: 100, height: 100 });
});

test('真实数据：椭圆、矩形 + 四种样式', () => {
  const el = byId(plan.nodes, 8) as EllipseSpec;
  assert.equal(el.kind, 'ellipse');
  assert.deepEqual(el.box, { x: 260, y: 40, width: 80, height: 80 });
  const s = byId(plan.nodes, 9) as RectSpec;
  assert.equal(s.kind, 'rect');
  assert.equal(s.fills.length, 2); // 形状填充 + 颜色叠加
  assert.equal(s.fills[1].opacity, 0.8);
  assert.equal(s.stroke!.weight, 3);
  assert.equal(s.stroke!.align, 'OUTSIDE');
  assert.equal(s.effects[0].type, 'INNER_SHADOW');
});

test('真实数据：点文字锚点和字号', () => {
  const t = byId(plan.nodes, 5) as TextSpec;
  assert.equal(t.kind, 'text');
  assert.equal(t.characters, '确定');
  assert.equal(t.align, 'CENTER');
  assert.equal(t.runs[0].fontSize, 16);
  assert.equal(t.runs[0].font.family, 'Microsoft YaHei');
  assert.ok(t.layout.mode === 'point');
  if (t.layout.mode === 'point') {
    assert.ok(close(t.layout.anchorX, 120));
    assert.ok(close(t.layout.baselineY, 70));
  }
});

test('真实数据：段落文字的文本框', () => {
  const t = byId(plan.nodes, 14) as TextSpec;
  assert.ok(t.layout.mode === 'box');
  if (t.layout.mode === 'box') assert.deepEqual(t.layout.box, { x: 20, y: 200, width: 160, height: 60 });
  assert.equal(t.align, 'RIGHT');
});

test('真实数据：栅格化清单（像素、斜面浮雕、带调整图层的组）', () => {
  assert.deepEqual(
    plan.rasterRequests.map((r) => r.layerId).sort((a, b) => a - b),
    [3, 10, 12, 17],
  );
  const adj = byId(plan.nodes, 17) as ImageSpec;
  assert.deepEqual(adj.estimatedBox, { x: 260, y: 200, width: 100, height: 100 });
});
