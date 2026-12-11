// 在真实 Figma 环境（Figma MCP 的 use_figma）里验证 apply.ts：
// 转换（normalize + convert）在本地 Node 里先算好，这里只照 Plan 建节点。
// 由 test/figma-probe/build.mjs 打包，把 Plan 和一张小 PNG 内联进去。
import { applyPlan, type RasterImage } from '../../src/apply.ts';
import { mergeRules } from '../../src/convert/rules.ts';
import type { Plan } from '../../src/convert/plan.ts';

declare const __PLANS__: { plan: Plan; at: { x: number; y: number }; raster?: { id: number; box: any } }[];
declare const __PNG__: number[];

const r3 = (n: number) => Math.round(n * 100) / 100;

function dump(n: SceneNode): any {
  const o: any = [n.type, n.name, r3(n.x), r3(n.y), r3(n.width), r3(n.height)];
  const x: any = {};
  if ('opacity' in n && n.opacity !== 1) x.op = r3(n.opacity);
  if ('blendMode' in n && n.blendMode !== 'PASS_THROUGH' && n.blendMode !== 'NORMAL') x.bl = n.blendMode;
  if (n.type === 'RECTANGLE' && n.topLeftRadius) x.rad = [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius];
  if ('isMask' in n && n.isMask) x.mask = 1;
  if (!n.visible) x.hidden = 1;
  if ('fills' in n && Array.isArray(n.fills)) x.f = (n.fills as Paint[]).map((p) => p.type.replace('GRADIENT_', 'G_'));
  if ('strokes' in n && n.strokes.length) x.s = `${String((n as any).strokeWeight)} ${(n as any).strokeAlign}`;
  if ('effects' in n && n.effects.length) x.e = n.effects.map((e: any) => `${e.type} ${e.offset ? e.offset.x + ',' + e.offset.y : ''} r${e.radius}`);
  if (n.type === 'TEXT') {
    x.t = n.characters;
    x.font = n.fontName === figma.mixed ? 'mixed' : `${(n.fontName as FontName).family} ${(n.fontName as FontName).style}`;
    x.size = n.fontSize === figma.mixed ? 'mixed' : n.fontSize;
  }
  if (n.type === 'VECTOR') x.d = n.vectorPaths.map((p) => p.data).join('|').slice(0, 60);
  if (n.type === 'BOOLEAN_OPERATION') x.bo = n.booleanOperation;
  if (Object.keys(x).length) o.push(x);
  if ('children' in n && n.type !== 'BOOLEAN_OPERATION') o.push((n.children as SceneNode[]).map(dump));
  return o;
}

export async function run() {
  const rules = mergeRules({});
  const out: any[] = [];
  for (const item of __PLANS__) {
    const rasters = new Map<number, RasterImage>();
    if (item.raster) {
      const b = item.raster.box;
      rasters.set(item.raster.id, {
        bytes: new Uint8Array(__PNG__),
        bounds: { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height },
      });
    }
    try {
      const { root, created, report } = await applyPlan(item.plan, rasters, rules, item.at);
      out.push({ root: root.id, created, tree: dump(root), fonts: report.missingFonts, skipped: report.skipped.map((s) => s.name) });
    } catch (e) {
      out.push({ doc: item.plan.docName, error: String((e as Error).stack || e) });
    }
  }
  return out;
}
