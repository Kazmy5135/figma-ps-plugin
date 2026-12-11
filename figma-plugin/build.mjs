// 打包：src/code.ts → dist/code.js；src/ui.ts 内联进 src/ui.html → dist/ui.html
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');
mkdirSync('dist', { recursive: true });

const common = { bundle: true, target: 'es2017', format: 'iife', logLevel: 'info', charset: 'utf8' };

async function buildUi() {
  const r = await esbuild.build({ ...common, entryPoints: ['src/ui.ts'], write: false });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = readFileSync('src/ui.html', 'utf8').replace('/*__UI_SCRIPT__*/', () => js);
  writeFileSync('dist/ui.html', html);
  console.log('dist/ui.html');
}

const codeOpts = { ...common, entryPoints: ['src/code.ts'], outfile: 'dist/code.js' };

if (watch) {
  const ctx = await esbuild.context(codeOpts);
  await ctx.watch();
  await buildUi();
  console.log('监听 src/code.ts 中；改了 UI 请重新运行 npm run build');
} else {
  await esbuild.build(codeOpts);
  await buildUi();
}
