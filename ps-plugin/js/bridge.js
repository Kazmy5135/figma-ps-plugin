// PS 面板里的本地 WebSocket 服务：Figma 插件 UI 连进来，双方按 docs/protocol.md 收发消息。
// 不依赖 CEP，方便在普通 Node 里测试（evalJsx 由调用方传入）。
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROTOCOL_VERSION = 1;

function allowedOrigin(origin) {
  // Figma 插件 UI 是沙箱 iframe，Origin 是 "null"；也放行 figma.com 和没有 Origin 的本机工具。
  if (!origin || origin === 'null') return true;
  return /^https:\/\/([a-z0-9-]+\.)*figma\.com$/i.test(origin);
}

/**
 * @param {object} opts
 * @param {any} opts.ws          require('ws') 的结果
 * @param {(code: string) => Promise<string>} opts.evalJsx  在 PS 里执行 ExtendScript，返回字符串
 * @param {string} [opts.psVersion]
 * @param {string} [opts.tmpDir] 栅格图临时目录
 * @param {(ev: object) => void} [opts.onEvent] 给面板显示用
 */
function createBridge(opts) {
  const WS = opts.ws;
  const onEvent = opts.onEvent || function () {};
  const tmpDir = (opts.tmpDir || path.join(os.tmpdir(), 'ps2figma')).replace(/\\/g, '/');
  const wss = new WS.Server({ noServer: true, maxPayload: 512 * 1024 * 1024 });
  const servers = [];
  const clients = new Set();
  const syncs = new Map();
  let busy = Promise.resolve();

  function send(sock, msg) {
    if (sock.readyState === 1) sock.send(JSON.stringify(msg));
  }

  /** ExtendScript 是单线程的，串行调用，避免交错 */
  function evalSerial(code) {
    const run = busy.then(() => opts.evalJsx(code));
    busy = run.catch(() => {});
    return run;
  }

  function parseJsx(raw) {
    if (typeof raw !== 'string' || raw === '' || raw === 'EvalScript error.') {
      throw new Error('PS 脚本执行失败（' + String(raw) + '）。可以关掉面板重开，或重启 PS。');
    }
    const o = JSON.parse(raw);
    if (o && o.error) throw new Error(o.error);
    return o;
  }

  wss.on('connection', (sock) => {
    clients.add(sock);
    onEvent({ type: 'clients', count: clients.size });
    send(sock, { type: 'hello', server: 'photoshop', version: PROTOCOL_VERSION, psVersion: opts.psVersion || '' });
    sock.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch (e) {
        return;
      }
      handle(sock, msg).catch((e) => {
        send(sock, { type: 'error', syncId: msg.syncId, message: e.message || String(e) });
        onEvent({ type: 'error', message: e.message || String(e) });
      });
    });
    sock.on('close', () => {
      clients.delete(sock);
      onEvent({ type: 'clients', count: clients.size });
    });
    sock.on('error', () => {});
  });

  async function handle(sock, msg) {
    switch (msg.type) {
      case 'hello':
        onEvent({ type: 'figmaHello', version: msg.version });
        return;
      case 'requestSync':
        await sync();
        return;
      case 'rasterRequest':
        await rasters(sock, msg);
        return;
      case 'syncDone':
        onEvent({ type: 'done', syncId: msg.syncId, summary: msg.summary || {} });
        return;
      case 'syncError':
        onEvent({ type: 'error', message: 'Figma 端出错：' + msg.message });
        return;
    }
  }

  async function sync() {
    if (clients.size === 0) throw new Error('Figma 插件没有连上：请在 Figma 里打开「PS → Figma 同步」插件');
    onEvent({ type: 'progress', message: '读取选中图层…' });
    const env = parseJsx(await evalSerial('PS2F.extract()'));
    const syncId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    syncs.set(syncId, { docId: env.document.id, docName: env.document.name, at: Date.now() });
    if (syncs.size > 20) syncs.delete(syncs.keys().next().value);
    const count = Object.keys(env.layers).length;
    onEvent({ type: 'progress', message: `已读取 ${count} 个图层，发给 Figma…` });
    for (const c of clients) send(c, { type: 'sync', syncId, envelope: env });
    return { syncId, layerCount: count };
  }

  async function rasters(sock, msg) {
    const s = syncs.get(msg.syncId);
    if (!s) throw new Error('这次同步已经过期，请重新同步');
    const items = (msg.items || []).map((i) => ({ layerId: Number(i.layerId) }));
    onEvent({ type: 'progress', message: `导出 ${items.length} 个栅格图层…` });
    fs.mkdirSync(tmpDir, { recursive: true });
    const req = { docId: s.docId, docName: s.docName, folder: tmpDir, items };
    const out = parseJsx(await evalSerial('PS2F.rasterize(' + JSON.stringify(JSON.stringify(req)) + ')'));
    const images = [];
    const errors = (out.errors || []).slice();
    for (const img of out.images || []) {
      try {
        const buf = fs.readFileSync(img.path);
        images.push({ layerId: img.layerId, bounds: img.bounds, png: buf.toString('base64') });
      } catch (e) {
        errors.push({ layerId: img.layerId, message: '读不到导出的 PNG：' + e.message });
      } finally {
        try {
          fs.unlinkSync(img.path);
        } catch (e) {
          /* 忽略 */
        }
      }
    }
    send(sock, { type: 'rasterResult', syncId: msg.syncId, images, errors });
    onEvent({ type: 'progress', message: `已发送 ${images.length} 张栅格图` + (errors.length ? `，${errors.length} 个失败` : '') });
  }

  function listen(port) {
    const hosts = ['127.0.0.1', '::1'];
    return Promise.all(
      hosts.map(
        (host) =>
          new Promise((resolve, reject) => {
            const server = http.createServer((req, res) => {
              res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
              res.end('ps2figma bridge ok');
            });
            server.on('upgrade', (req, socket, head) => {
              if (!allowedOrigin(req.headers.origin)) {
                socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
                socket.destroy();
                return;
              }
              wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
            });
            server.once('error', (e) => {
              if (host === '::1') resolve(null); // 没有 IPv6 就算了
              else reject(e);
            });
            server.listen(port, host, () => {
              servers.push(server);
              resolve(server);
            });
          }),
      ),
    );
  }

  function close() {
    for (const c of clients) c.terminate();
    clients.clear();
    for (const s of servers) s.close();
    servers.length = 0;
    wss.close();
  }

  return { listen, sync, close, clientCount: () => clients.size };
}

module.exports = { createBridge, allowedOrigin, PROTOCOL_VERSION };
