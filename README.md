# PS → Figma 同步

在 Photoshop 里选中图层/组，一键同步到 Figma，按图层翻译成可编辑的 Figma 原生元素（Rectangle 圆角、Text、Drop shadow……），Figma 没有对应物的按原分辨率栅格化并列出清单。

- `ps-plugin/` — Photoshop 2021+ 的 CEP 面板（读图层、本地 WebSocket 服务）
- `figma-plugin/` — Figma 插件（转换规则、建节点）
- `scripts/` — PS 面板安装脚本
- `docs/使用说明.md` — 架构、安装、使用、支持清单、已知差异、验收步骤
- `docs/protocol.md` — 两端通信协议和数据格式

快速开始：双击 `scripts/install-ps-panel.cmd` → 重启 PS → 窗口 › 扩展（旧版）› PS → Figma 同步；Figma 桌面版 › Plugins › Development › Import plugin from manifest… 选 `figma-plugin/manifest.json`。
