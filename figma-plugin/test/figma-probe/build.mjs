// 生成能直接贴进 Figma MCP use_figma 的验证脚本：
//   node test/figma-probe/build.mjs button.json shapes.json ...
// 转换在本地算好，脚本里只有 apply.ts + Plan。输出 ../out/figma-probe/probe.js（仓库忽略 out/）
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeEnvelope } from '../../src/ps/normalize.ts';
import { convertDocument } from '../../src/convert/convert.ts';
import { mergeRules } from '../../src/convert/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = process.argv.slice(2);
if (fixtures.length === 0) fixtures.push('button.json');

/** 生成一张 24x24 的橙色圆点 PNG */
function makePng(size = 24) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let yy = 0; yy < size; yy++) {
    for (let xx = 0; xx < size; xx++) {
      const o = yy * (size * 4 + 1) + 1 + xx * 4;
      const inside = (xx - size / 2 + 0.5) ** 2 + (yy - size / 2 + 0.5) ** 2 < (size / 2) ** 2;
      raw[o] = 255;
      raw[o + 1] = 140;
      raw[o + 2] = 0;
      raw[o + 3] = inside ? 255 : 0;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function findImage(nodes) {
  for (const n of nodes) {
    if (n.kind === 'image') return { id: n.rasterKey, box: n.estimatedBox };
    if (n.children) {
      const r = findImage(n.children);
      if (r) return r;
    }
  }
  return null;
}

let x = 0;
const plans = fixtures.map((f) => {
  const env = JSON.parse(readFileSync(join(here, '..', 'fixtures', f), 'utf8'));
  const plan = convertDocument(normalizeEnvelope(env), mergeRules({}));
  const item = { plan, at: { x, y: 0 } };
  x += Math.ceil(plan.root.box.width) + 100;
  // 第一张栅格图给真 PNG，其余走「缺图占位」分支
  const img = findImage(plan.nodes);
  if (img) item.raster = img;
  return item;
});

const r = await esbuild.build({
  entryPoints: [join(here, 'entry.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: '__probe',
  target: 'es2017',
  minify: true,
  charset: 'utf8',
  define: { __PLANS__: JSON.stringify(plans), __PNG__: JSON.stringify([...makePng()]) },
});
const code = r.outputFiles[0].text + 'return await __probe.run();\n';
const outDir = join(here, '..', '..', '..', 'out', 'figma-probe');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'probe.js');
writeFileSync(out, code);
console.log(out, code.length, 'chars');
