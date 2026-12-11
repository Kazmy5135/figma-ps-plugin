// Figma 插件主线程：收 UI 转来的 PS 数据 → 归一化 → 按规则转换 → 等栅格图 → 建节点。
import { normalizeEnvelope } from './ps/normalize.ts';
import { convertDocument } from './convert/convert.ts';
import { DEFAULT_RULES, mergeRules, type Rules } from './convert/rules.ts';
import type { Plan } from './convert/plan.ts';
import type { RawEnvelope } from './ps/types.ts';
import { applyPlan, type RasterImage } from './apply.ts';

const RULES_KEY = 'ps2figma.rules';
const PORT_KEY = 'ps2figma.port';
const DEFAULT_PORT = 7820;

figma.showUI(__html__, { width: 380, height: 560, themeColors: true });

const pending = new Map<string, { plan: Plan; rules: Rules }>();

async function loadRules(): Promise<{ partial: unknown; rules: Rules }> {
  const partial = (await figma.clientStorage.getAsync(RULES_KEY)) || {};
  return { partial, rules: mergeRules(partial) };
}

function post(msg: unknown) {
  figma.ui.postMessage(msg);
}

figma.ui.onmessage = async (msg: any) => {
  try {
    switch (msg.type) {
      case 'init': {
        const { partial } = await loadRules();
        const port = (await figma.clientStorage.getAsync(PORT_KEY)) || DEFAULT_PORT;
        post({ type: 'settings', partialRules: partial, defaultRules: DEFAULT_RULES, port });
        break;
      }
      case 'saveRules': {
        let parsed: unknown;
        try {
          parsed = msg.text.trim() ? JSON.parse(msg.text) : {};
        } catch (e) {
          post({ type: 'rulesSaved', ok: false, error: 'JSON 格式不对：' + (e as Error).message });
          return;
        }
        await figma.clientStorage.setAsync(RULES_KEY, parsed);
        post({ type: 'rulesSaved', ok: true });
        break;
      }
      case 'savePort': {
        await figma.clientStorage.setAsync(PORT_KEY, Number(msg.port) || DEFAULT_PORT);
        break;
      }
      case 'convert': {
        const env = msg.envelope as RawEnvelope;
        const { rules } = await loadRules();
        const doc = normalizeEnvelope(env);
        const plan = convertDocument(doc, rules);
        pending.set(msg.syncId, { plan, rules });
        post({
          type: 'plan',
          syncId: msg.syncId,
          docName: plan.docName,
          rasterRequests: plan.rasterRequests,
        });
        break;
      }
      case 'rasters': {
        const p = pending.get(msg.syncId);
        if (!p) throw new Error('找不到这次同步的转换结果（可能插件被重开过），请在 PS 里重新同步');
        pending.delete(msg.syncId);
        const rasters = new Map<number, RasterImage>();
        for (const img of msg.images || []) rasters.set(Number(img.layerId), { bytes: img.bytes, bounds: img.bounds });
        const { root, created, report } = await applyPlan(p.plan, rasters, p.rules);
        for (const e of msg.errors || []) {
          report.warnings.push(`PS 导出图层 ${e.layerId} 失败：${e.message}`);
        }
        post({ type: 'done', syncId: msg.syncId, report, created, rootName: root.name });
        figma.notify(`已从 PS 同步 ${created} 个节点` + (report.rasterized.length ? `，其中 ${report.rasterized.length} 个栅格化` : ''));
        break;
      }
      case 'notify':
        figma.notify(String(msg.text));
        break;
    }
  } catch (e) {
    const message = (e as Error).message || String(e);
    post({ type: 'error', syncId: msg && msg.syncId, message });
    figma.notify('PS 同步出错：' + message, { error: true });
  }
};
