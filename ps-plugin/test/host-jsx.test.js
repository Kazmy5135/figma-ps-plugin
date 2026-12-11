// host.jsx 是 ExtendScript（ES3），这里只在 Node 里检查语法和 JSON 序列化（不调 PS API）。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'jsx', 'host.jsx'), 'utf8').replace(/^﻿/, '');

test('host.jsx 能解析，并暴露 PS2F', () => {
  const ctx = {};
  vm.runInNewContext(src + '\n;this.PS2F = PS2F;', ctx);
  assert.equal(typeof ctx.PS2F.extract, 'function');
  assert.equal(typeof ctx.PS2F.rasterize, 'function');
});

test('host.jsx 的 toJSON 输出能被 JSON.parse 还原（含中文、换行、控制字符）', () => {
  const ctx = {};
  vm.runInNewContext(src + '\n;this.PS2F = PS2F;', ctx);
  const v = { a: '确定\r\n"引号"\\\u0003', b: [1, 2.5, true, null, { c: -0.25 }], d: undefined, e: Infinity };
  // 值要在同一个 realm 里构造，instanceof Array 才成立（PS 里本来就是同一个引擎）
  ctx.input = JSON.stringify(v);
  const out = JSON.parse(vm.runInContext('var o = JSON.parse(input); o.d = undefined; o.e = Infinity; PS2F._toJSON(o)', vm.createContext(ctx)));
  assert.deepEqual(out, { a: v.a, b: [1, 2.5, true, null, { c: -0.25 }], e: null });
});

test('host.jsx 不用 ES5+ 语法（ExtendScript 只支持 ES3）', () => {
  const code = src.replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  for (const bad of [/=>/, /\blet\s/, /\bconst\s/, /`/, /\.forEach\(/, /\.map\(/, /\.filter\(/, /JSON\.(parse|stringify)/, /\.indexOf\(/]) {
    assert.ok(!bad.test(code), '发现不支持的写法：' + bad);
  }
});
