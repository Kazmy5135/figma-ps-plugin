// CEP 面板入口：起本地 WebSocket 服务，按钮触发同步。
// CEP 10（PS 2021）的 Chromium 较老，这里不要用可选链 ?. 和 ??。
(function () {
  'use strict';
  var cep = window.__adobe_cep__;
  var dot = document.getElementById('dot');
  var statusEl = document.getElementById('status');
  var btn = document.getElementById('sync');
  var logEl = document.getElementById('log');
  var portEl = document.getElementById('port');
  var portHint = document.getElementById('portHint');

  function log(text, cls) {
    var line = document.createElement('div');
    if (cls) line.className = cls;
    var t = new Date();
    var hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2);
    line.textContent = '[' + hh + '] ' + text;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  if (!cep || typeof require !== 'function') {
    statusEl.textContent = '没有 Node 环境：请确认 manifest 里开了 --enable-nodejs';
    return;
  }

  var path = require('path');

  function extensionPath() {
    var p = decodeURI(cep.getSystemPath('extension'));
    if (/^file:\/\/\/[A-Za-z]:/.test(p)) return p.replace(/^file:\/\/\//, '');
    return p.replace(/^file:\/\//, '');
  }

  var extPath = extensionPath();
  var WS = require(path.join(extPath, 'node_modules', 'ws'));
  var createBridge = require(path.join(extPath, 'js', 'bridge.js')).createBridge;

  function evalJsx(code) {
    return new Promise(function (resolve) {
      cep.evalScript(code, resolve);
    });
  }

  var hostInfo = {};
  try {
    hostInfo = JSON.parse(cep.getHostEnvironment());
  } catch (e) {}
  var psVersion = hostInfo.appVersion || '';

  var port = Number(localStorage.getItem('ps2figma.port')) || 7820;
  portEl.value = port;
  var bridge = null;
  var figmaCount = 0;

  function refresh() {
    var on = !!bridge && figmaCount > 0;
    dot.classList.toggle('on', on);
    btn.disabled = !on;
    if (!bridge) return;
    statusEl.textContent = figmaCount > 0 ? '已连接 Figma（' + figmaCount + ' 个插件窗口）' : '等待 Figma 插件连接（端口 ' + port + '）';
  }

  function onEvent(ev) {
    switch (ev.type) {
      case 'clients':
        if (ev.count > figmaCount) log('Figma 插件已连接', 'ok');
        else if (ev.count < figmaCount) log('Figma 插件断开了', 'muted');
        figmaCount = ev.count;
        refresh();
        break;
      case 'progress':
        log(ev.message, 'muted');
        break;
      case 'error':
        log(ev.message, 'err');
        break;
      case 'done': {
        var s = ev.summary || {};
        log('完成：Figma 里建了 ' + (s.created || 0) + ' 个节点', 'ok');
        if (s.rasterized && s.rasterized.length) log('栅格化：' + s.rasterized.join('；'));
        if (s.missingFonts && s.missingFonts.length) log('缺字体（已替换）：' + s.missingFonts.join('、'), 'err');
        if (s.approximated) log('近似转换 ' + s.approximated + ' 处，详情看 Figma 插件窗口', 'muted');
        break;
      }
    }
  }

  function start() {
    if (bridge) bridge.close();
    bridge = createBridge({ ws: WS, evalJsx: evalJsx, psVersion: psVersion, onEvent: onEvent });
    bridge
      .listen(port)
      .then(function () {
        portHint.textContent = '';
        log('本地服务已启动：ws://localhost:' + port);
        refresh();
      })
      .catch(function (e) {
        bridge.close();
        bridge = null;
        statusEl.textContent = '端口 ' + port + ' 启动失败';
        log('端口 ' + port + ' 启动失败：' + e.message + '（可能被别的程序占用，换个端口，Figma 插件里也要改成一样的）', 'err');
        refresh();
      });
  }

  btn.onclick = function () {
    if (!bridge) return;
    btn.disabled = true;
    bridge
      .sync()
      .catch(function (e) {
        log(e.message, 'err');
      })
      .then(function () {
        refresh();
      });
  };

  portEl.onchange = function () {
    var p = Number(portEl.value);
    if (!(p >= 1024 && p <= 65535)) return;
    port = p;
    localStorage.setItem('ps2figma.port', String(p));
    portHint.textContent = '已改，Figma 插件里也要改成 ' + p;
    start();
  };

  // 保险：再加载一次 ExtendScript（manifest 的 ScriptPath 偶尔没加载上）
  evalJsx('$.evalFile(' + JSON.stringify(extPath + '/jsx/host.jsx') + '); typeof PS2F').then(function (r) {
    if (r !== 'object') log('PS 端脚本没加载成功：' + r, 'err');
  });

  start();
})();
