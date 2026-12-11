export {};
// 插件 UI（iframe）：连 PS 面板的 WebSocket 服务，在 PS 和插件主线程之间转消息。
// 协议见 docs/protocol.md。

type UiReport = {
  rasterized: { layerId: number; name: string; detail: string }[];
  approximated: { layerId: number; name: string; detail: string }[];
  skipped: { layerId: number; name: string; detail: string }[];
  warnings: string[];
  missingFonts: { wanted: string; used: string }[];
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dot = $('dot');
const statusEl = $('status');
const portEl = $<HTMLInputElement>('port');
const pullBtn = $<HTMLButtonElement>('pull');
const progress = $('progress');
const result = $('result');

let ws: WebSocket | null = null;
let port = 7820;
let retryTimer: number | undefined;
let psInfo = '';

function toMain(msg: unknown) {
  parent.postMessage({ pluginMessage: msg }, '*');
}

function send(msg: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function setStatus(on: boolean, text: string) {
  dot.classList.toggle('on', on);
  statusEl.textContent = text;
  pullBtn.disabled = !on;
}

function connect() {
  clearTimeout(retryTimer);
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  setStatus(false, `正在连接 Photoshop（localhost:${port}）…`);
  let sock: WebSocket;
  try {
    sock = new WebSocket(`ws://localhost:${port}`);
  } catch (e) {
    scheduleRetry();
    return;
  }
  ws = sock;
  sock.onopen = () => send({ type: 'hello', client: 'figma', version: 1 });
  sock.onmessage = (ev) => {
    let msg: any;
    try {
      msg = JSON.parse(String(ev.data));
    } catch (e) {
      return;
    }
    onPsMessage(msg);
  };
  sock.onclose = () => {
    setStatus(false, `未连接 Photoshop（localhost:${port}），2 秒后重试。PS 里要打开「PS → Figma 同步」面板。`);
    scheduleRetry();
  };
  sock.onerror = () => {
    /* onclose 会接着来 */
  };
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = window.setTimeout(connect, 2000);
}

function onPsMessage(msg: any) {
  switch (msg.type) {
    case 'hello':
      psInfo = msg.psVersion ? `Photoshop ${msg.psVersion}` : 'Photoshop';
      setStatus(true, `已连接 ${psInfo}`);
      break;
    case 'sync':
      progress.textContent = `收到「${msg.envelope?.document?.name ?? ''}」的图层数据，正在转换…`;
      result.innerHTML = '';
      toMain({ type: 'convert', syncId: msg.syncId, envelope: msg.envelope });
      break;
    case 'rasterResult': {
      progress.textContent = `收到 ${msg.images.length} 张栅格图，正在建节点…`;
      const images = (msg.images || []).map((img: any) => ({
        layerId: img.layerId,
        bounds: img.bounds,
        bytes: base64ToBytes(img.png),
      }));
      toMain({ type: 'rasters', syncId: msg.syncId, images, errors: msg.errors || [] });
      break;
    }
    case 'error':
      progress.innerHTML = `<span class="err">${esc(msg.message)}</span>`;
      break;
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function renderReport(r: UiReport, created: number) {
  const list = (title: string, items: string[], cls = '') =>
    items.length ? `<h3>${title}（${items.length}）</h3><ul class="${cls}">${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '';
  result.innerHTML =
    `<div>建了 ${created} 个节点。</div>` +
    list('被栅格化的图层', r.rasterized.map((i) => `<b>${esc(i.name)}</b> <span class="muted">— ${esc(i.detail)}</span>`)) +
    list('近似转换（外观可能和 PS 不同）', r.approximated.map((i) => `<b>${esc(i.name)}</b> <span class="muted">— ${esc(i.detail)}</span>`)) +
    list('缺少的字体（已替换）', r.missingFonts.map((f) => `${esc(f.wanted)} → ${esc(f.used)}`), 'err') +
    list('跳过的图层', r.skipped.map((i) => `<b>${esc(i.name)}</b> <span class="muted">— ${esc(i.detail)}</span>`)) +
    list('提示', r.warnings.map(esc));
}

window.onmessage = (ev: MessageEvent) => {
  const msg = ev.data && ev.data.pluginMessage;
  if (!msg) return;
  switch (msg.type) {
    case 'settings':
      port = Number(msg.port) || 7820;
      portEl.value = String(port);
      ($<HTMLTextAreaElement>('rules')).value = JSON.stringify(msg.partialRules || {}, null, 2);
      $('defaults').textContent = JSON.stringify(msg.defaultRules, null, 2);
      connect();
      break;
    case 'plan':
      if (msg.rasterRequests.length === 0) {
        progress.textContent = '正在建节点…';
        toMain({ type: 'rasters', syncId: msg.syncId, images: [], errors: [] });
      } else {
        progress.textContent = `有 ${msg.rasterRequests.length} 个图层需要栅格化，正在向 PS 要图…`;
        send({ type: 'rasterRequest', syncId: msg.syncId, items: msg.rasterRequests });
      }
      break;
    case 'done': {
      const r = msg.UiReport as UiReport;
      progress.textContent = `完成：${msg.rootName}`;
      renderReport(r, msg.created);
      send({
        type: 'syncDone',
        syncId: msg.syncId,
        summary: {
          created: msg.created,
          rasterized: r.rasterized.map((i) => `${i.name}（${i.detail}）`),
          approximated: r.approximated.length,
          skipped: r.skipped.length,
          missingFonts: r.missingFonts.map((f) => f.wanted),
        },
      });
      break;
    }
    case 'error':
      progress.innerHTML = `<span class="err">出错：${esc(msg.message)}</span>`;
      if (msg.syncId) send({ type: 'syncError', syncId: msg.syncId, message: msg.message });
      break;
    case 'rulesSaved':
      $('rulesMsg').innerHTML = msg.ok ? '<span class="muted">已保存。</span>' : `<span class="err">${esc(msg.error)}</span>`;
      break;
  }
};

pullBtn.onclick = () => {
  progress.textContent = '已请求 PS 导出当前选中的图层…';
  result.innerHTML = '';
  send({ type: 'requestSync' });
};

portEl.onchange = () => {
  port = Number(portEl.value) || 7820;
  toMain({ type: 'savePort', port });
  connect();
};

document.querySelectorAll<HTMLButtonElement>('nav button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('section').forEach((s) => s.classList.toggle('active', s.id === `tab-${b.dataset.tab}`));
  };
});

$('saveRules').onclick = () => toMain({ type: 'saveRules', text: ($<HTMLTextAreaElement>('rules')).value });
$('showDefaults').onclick = () => {
  const d = $('defaults');
  d.style.display = d.style.display === 'none' ? 'block' : 'none';
};

toMain({ type: 'init' });
