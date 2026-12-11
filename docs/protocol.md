# 通信协议（v1）

PS 面板（CEP）在本机 `127.0.0.1:7820` 和 `[::1]:7820` 起 WebSocket 服务；Figma 插件 UI 作为客户端连 `ws://localhost:7820`。
服务只接受 Origin 为 `null`（Figma 插件 iframe）、没有 Origin（本机工具）或 `*.figma.com` 的连接。

所有消息都是 JSON 文本帧，带 `type` 字段。

## 消息

| 方向 | type | 字段 | 说明 |
|---|---|---|---|
| PS → Figma | `hello` | `server: "photoshop"`, `version: 1`, `psVersion` | 连上后 PS 先发 |
| Figma → PS | `hello` | `client: "figma"`, `version: 1` | |
| Figma → PS | `requestSync` | — | Figma 插件里点「拉取」 |
| PS → Figma | `sync` | `syncId`, `envelope` | 选中图层的原始数据（见下）；发给所有连着的插件窗口 |
| Figma → PS | `rasterRequest` | `syncId`, `items: [{layerId, name, reason}]` | 需要栅格化的图层 |
| PS → Figma | `rasterResult` | `syncId`, `images: [{layerId, png, bounds}]`, `errors: [{layerId, message}]` | `png` 是 base64；`bounds` 是图片在 PS 文档里的位置（px，`left/top/right/bottom`） |
| Figma → PS | `syncDone` | `syncId`, `summary: {created, rasterized[], approximated, skipped, missingFonts[]}` | 面板显示结果 |
| Figma → PS | `syncError` | `syncId`, `message` | |
| PS → Figma | `error` | `syncId?`, `message` | 比如没选中图层、文档已关闭 |

不需要栅格图时，Figma 不发 `rasterRequest`，直接建节点。

## envelope（`format: "ps2figma/raw-v1"`）

```jsonc
{
  "format": "ps2figma/raw-v1",
  "app": { "name": "Photoshop", "version": "22.5.0" },
  "document": {
    "id": 123, "name": "a.psd",
    "width": 375, "height": 812,      // px
    "resolution": 72,                  // ppi，用于 pt/distance 单位换算
    "mode": "RGB", "profile": "sRGB IEC61966-2.1", "bitsPerChannel": 8,
    "globalAngle": 120                 // 可选
  },
  "tree": [ { "id": 10, "children": [ { "id": 11 } ] } ],   // 选中的顶层图层，顶层在前；组有 children
  "layers": {
    "10": { "desc": { /* executeActionGet(图层) */ } },
    "11": { "desc": { ... }, "path": { /* 矢量蒙版路径，形状图层才有 */ } }
  }
}
```

`desc` / `path` 是 ActionDescriptor 按 **UXP batchPlay 的 JSON 写法**序列化：

- 对象 `{"_obj": "类名", ...}`
- 枚举 `{"_enum": "类型", "_value": "值"}`
- 单位值 `{"_unit": "pixelsUnit" | "pointsUnit" | "distanceUnit" | "percentUnit" | "angleUnit" ..., "_value": 数字}`
- 列表是数组；键名用 stringID（取不到时用 charID）

所以以后换成 UXP 插件，`batchPlay([{_obj:"get", _target:[{_ref:"layer", _id}]}])` 的结果可以直接放进 `desc`。

Figma 端对这份数据的解读在 `figma-plugin/src/ps/normalize.ts`，用到的键：

| 用途 | 键 |
|---|---|
| 类型 | `layerKind`（1 像素、2 调整、3 文字、4 形状、5 智能对象、7 组、9/10/11 渐变/图案/纯色填充、12 背景），缺失时按其它键推断 |
| 通用 | `name` `visible` `opacity`/`fillOpacity`（0–255）`mode`（混合模式）`group`（剪贴）`bounds`（含样式）`boundsNoEffects` `hasUserMask` `userMaskEnabled` `hasVectorMask` `vectorMaskEnabled` `hasFilterMask` `smartObject.filterFX` |
| 填充 | `adjustment[0]`：`solidColorLayer` / `gradientLayer` / `patternLayer` |
| 形状描边 | `AGMStrokeStyleInfo` |
| 形状路径 | `path.pathContents.pathComponents[].{shapeOperation, subpathListKey[].{closedSubpath, points[].{anchor, forward, backward}}}`；实时形状信息 `keyOriginType`、`keyOriginRRectRadii`（在路径组件或图层描述符里任意位置） |
| 图层样式 | `layerFXVisible`、`layerEffects.{dropShadow, innerShadow, outerGlow, innerGlow, solidFill, gradientFill, frameFX, bevelEmboss, patternFill, chromeFX}` 及其 `*Multi` 列表 |
| 文字 | `textKey.{textKey, textClickPoint, textShape[0].{char, bounds, transform}, transform, warp, textStyleRange[], paragraphStyleRange[]}` |
