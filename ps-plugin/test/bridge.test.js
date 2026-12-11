// 不开 PS，用假的 evalJsx 跑一遍完整协议：hello → requestSync → sync → rasterRequest → rasterResult → syncDone
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WS = require('ws');
const { createBridge, allowedOrigin } = require('../js/bridge.js');

const envelope = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'figma-plugin', 'test', 'fixtures', 'button.json'), 'utf8'),
);
// 1x1 透明 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function nextMessage(sock) {
  return new Promise((resolve) => sock.once('message', (d) => resolve(JSON.parse(String(d)))));
}

test('协议走通一遍', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps2figma-test-'));
  const calls = [];
  const events = [];
  const bridge = createBridge({
    ws: WS,
    psVersion: '22.5.0',
    tmpDir,
    onEvent: (e) => events.push(e),
    evalJsx: async (code) => {
      calls.push(code);
      if (code === 'PS2F.extract()') return JSON.stringify(envelope);
      const m = /^PS2F\.rasterize\((.*)\)$/.exec(code);
      if (m) {
        const req = JSON.parse(JSON.parse(m[1]));
        const images = req.items.map((it) => {
          const p = path.join(req.folder, `l${it.layerId}.png`);
          fs.writeFileSync(p, PNG);
          return { layerId: it.layerId, path: p, bounds: { left: 36, top: 52, right: 60, bottom: 76 } };
        });
        return JSON.stringify({ images, errors: [] });
      }
      return 'EvalScript error.';
    },
  });
  const port = 17820 + Math.floor(Math.random() * 1000);
  await bridge.listen(port);
  const sock = new WS(`ws://127.0.0.1:${port}`, { origin: 'null' });
  try {
    const hello = await nextMessage(sock);
    assert.equal(hello.type, 'hello');
    assert.equal(hello.psVersion, '22.5.0');

    sock.send(JSON.stringify({ type: 'hello', client: 'figma', version: 1 }));
    sock.send(JSON.stringify({ type: 'requestSync' }));
    const sync = await nextMessage(sock);
    assert.equal(sync.type, 'sync');
    assert.equal(sync.envelope.document.name, '验收按钮.psd');

    sock.send(JSON.stringify({ type: 'rasterRequest', syncId: sync.syncId, items: [{ layerId: 12, name: '图标', reason: '像素图层' }] }));
    const ras = await nextMessage(sock);
    assert.equal(ras.type, 'rasterResult');
    assert.equal(ras.images.length, 1);
    assert.equal(ras.images[0].layerId, 12);
    assert.deepEqual(Buffer.from(ras.images[0].png, 'base64'), PNG);
    assert.deepEqual(fs.readdirSync(tmpDir), []); // 临时 PNG 已删除

    const req = JSON.parse(JSON.parse(/^PS2F\.rasterize\((.*)\)$/.exec(calls[1])[1]));
    assert.equal(req.docId, 1);
    assert.equal(req.docName, '验收按钮.psd');

    sock.send(JSON.stringify({ type: 'syncDone', syncId: sync.syncId, summary: { created: 4 } }));
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(events.some((e) => e.type === 'done' && e.summary.created === 4));

    // 过期的 syncId
    sock.send(JSON.stringify({ type: 'rasterRequest', syncId: 'nope', items: [] }));
    const err = await nextMessage(sock);
    assert.equal(err.type, 'error');
  } finally {
    sock.close();
    bridge.close();
  }
});

test('PS 脚本报错会原样转给 Figma', async () => {
  const bridge = createBridge({ ws: WS, evalJsx: async () => JSON.stringify({ error: '请先在图层面板里选中要同步的图层或组' }) });
  const port = 18820 + Math.floor(Math.random() * 1000);
  await bridge.listen(port);
  const sock = new WS(`ws://127.0.0.1:${port}`);
  try {
    await nextMessage(sock);
    sock.send(JSON.stringify({ type: 'requestSync' }));
    const err = await nextMessage(sock);
    assert.equal(err.type, 'error');
    assert.match(err.message, /选中/);
  } finally {
    sock.close();
    bridge.close();
  }
});

test('只接受 Figma 插件（Origin 为 null）和 figma.com 的连接', () => {
  assert.equal(allowedOrigin('null'), true);
  assert.equal(allowedOrigin(undefined), true);
  assert.equal(allowedOrigin('https://www.figma.com'), true);
  assert.equal(allowedOrigin('https://evil.example.com'), false);
  assert.equal(allowedOrigin('https://figma.com.evil.com'), false);
});
