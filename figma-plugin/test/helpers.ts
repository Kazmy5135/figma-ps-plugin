import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeEnvelope } from '../src/ps/normalize.ts';
import { convertDocument } from '../src/convert/convert.ts';
import { mergeRules } from '../src/convert/rules.ts';
import type { NodeSpec, Plan } from '../src/convert/plan.ts';
import type { RawEnvelope } from '../src/ps/types.ts';

const here = dirname(fileURLToPath(import.meta.url));

export function loadFixture(name: string): RawEnvelope {
  return JSON.parse(readFileSync(join(here, 'fixtures', name), 'utf8'));
}

export function planFor(name: string, rules: unknown = {}): Plan {
  return convertDocument(normalizeEnvelope(loadFixture(name)), mergeRules(rules));
}

/** 按 PS 图层 id 找节点（深度优先，跳过蒙版副本） */
export function byId(nodes: NodeSpec[], id: number): NodeSpec | undefined {
  for (const n of nodes) {
    if (n.psLayerId === id && !n.isMask && !(n.kind === 'group' && n.name === '剪贴内容')) {
      if (!(n.kind === 'group' && n.name.endsWith('（剪贴组）'))) return n;
    }
    if ('children' in n) {
      const r = byId(n.children, id);
      if (r) return r;
    }
  }
  return undefined;
}

export function close(actual: number, expected: number, eps = 0.01): boolean {
  return Math.abs(actual - expected) <= eps;
}
