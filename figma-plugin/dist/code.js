"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/ps/descriptor.ts
  function isObj(v) {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  function num(v, fallback = 0) {
    if (typeof v === "number" && isFinite(v)) return v;
    if (isObj(v) && typeof v._value === "number") return v._value;
    if (typeof v === "string" && v.trim() !== "" && isFinite(Number(v))) return Number(v);
    return fallback;
  }
  function unitOf(v) {
    return isObj(v) && typeof v._unit === "string" ? v._unit : void 0;
  }
  function px(v, resolution, fallback = 0) {
    const n = num(v, NaN);
    if (!isFinite(n)) return fallback;
    switch (unitOf(v)) {
      case "pointsUnit":
      case "distanceUnit":
        return n * resolution / 72;
      case "millimetersUnit":
        return n * resolution / 25.4;
      case "centimetersUnit":
        return n * resolution / 2.54;
      case "inchesUnit":
        return n * resolution;
      default:
        return n;
    }
  }
  function pct(v, fallback = 1) {
    const n = num(v, NaN);
    if (!isFinite(n)) return fallback;
    return n / 100;
  }
  function layerOpacity(v) {
    if (v === void 0 || v === null) return 1;
    if (unitOf(v) === "percentUnit") return clamp01(num(v) / 100);
    return clamp01(num(v, 255) / 255);
  }
  function enumVal(v, fallback = "") {
    if (isObj(v) && typeof v._value === "string") return v._value;
    if (typeof v === "string") return v;
    return fallback;
  }
  function bool(v, fallback = false) {
    return typeof v === "boolean" ? v : fallback;
  }
  function clamp01(n) {
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }
  function rect(v, resolution) {
    if (!isObj(v)) return null;
    const left = px(v.left, resolution, NaN);
    const top = px(v.top, resolution, NaN);
    const right = px(v.right, resolution, NaN);
    const bottom = px(v.bottom, resolution, NaN);
    if (![left, top, right, bottom].every(isFinite)) return null;
    return { left, top, right, bottom };
  }
  function color(v, alpha = 1) {
    var _a, _b;
    if (!isObj(v)) return { r: 0, g: 0, b: 0, a: alpha };
    const cls = v._obj;
    if ("red" in v || cls === "RGBColor") {
      return {
        r: clamp01(num(v.red) / 255),
        g: clamp01(num((_a = v.grain) != null ? _a : v.green) / 255),
        b: clamp01(num(v.blue) / 255),
        a: alpha
      };
    }
    if ("gray" in v || cls === "grayscale") {
      const g = 1 - clamp01(num(v.gray) / 100);
      return { r: g, g, b: g, a: alpha };
    }
    if ("hue" in v || cls === "HSBColorClass") {
      return __spreadProps(__spreadValues({}, hsbToRgb(num(v.hue), num(v.saturation) / 100, num(v.brightness) / 100)), { a: alpha });
    }
    if ("cyan" in v || cls === "CMYKColorClass") {
      const c = num(v.cyan) / 100;
      const m = num(v.magenta) / 100;
      const y = num((_b = v.yellowColor) != null ? _b : v.yellow) / 100;
      const k = num(v.black) / 100;
      return { r: (1 - c) * (1 - k), g: (1 - m) * (1 - k), b: (1 - y) * (1 - k), a: alpha };
    }
    if ("luminance" in v || cls === "labColor") {
      return __spreadProps(__spreadValues({}, labToRgb(num(v.luminance), num(v.a), num(v.b))), { a: alpha });
    }
    return { r: 0, g: 0, b: 0, a: alpha };
  }
  function hsbToRgb(h, s, v) {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return { r: f(5), g: f(3), b: f(1) };
  }
  function labToRgb(L, a, b) {
    const fy = (L + 16) / 116;
    const fx = fy + a / 500;
    const fz = fy - b / 200;
    const inv = (t) => t ** 3 > 8856e-6 ? t ** 3 : (t - 16 / 116) / 7.787;
    const X = 0.95047 * inv(fx);
    const Y = 1 * inv(fy);
    const Z = 1.08883 * inv(fz);
    const lin = [
      3.2406 * X - 1.5372 * Y - 0.4986 * Z,
      -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
      0.0557 * X - 0.204 * Y + 1.057 * Z
    ];
    const g = lin.map((c) => clamp01(c <= 31308e-7 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
    return { r: g[0], g: g[1], b: g[2] };
  }
  function deepFind(v, key, depth = 0) {
    if (depth > 12 || v === null || typeof v !== "object") return void 0;
    if (Array.isArray(v)) {
      for (const item of v) {
        const r = deepFind(item, key, depth + 1);
        if (r !== void 0) return r;
      }
      return void 0;
    }
    if (key in v) return v[key];
    for (const k of Object.keys(v)) {
      const r = deepFind(v[k], key, depth + 1);
      if (r !== void 0) return r;
    }
    return void 0;
  }
  function list(v) {
    return Array.isArray(v) ? v : [];
  }

  // src/ps/normalize.ts
  function normalizeEnvelope(env) {
    var _a, _b;
    if (!env || env.format !== "ps2figma/raw-v1") {
      throw new Error("不认识的数据格式：" + (env && env.format));
    }
    const d = env.document;
    const ctx = {
      res: d.resolution || 72,
      docW: d.width,
      docH: d.height,
      globalAngle: typeof d.globalAngle === "number" ? d.globalAngle : 120,
      warnings: []
    };
    if (d.mode && !/rgb/i.test(d.mode)) {
      ctx.warnings.push(`文档颜色模式是 ${d.mode}，颜色按近似换算成 sRGB，可能有偏差`);
    }
    if (d.profile && !/srgb/i.test(d.profile)) {
      ctx.warnings.push(`文档颜色配置是「${d.profile}」，不是 sRGB，Figma 里颜色可能有偏差`);
    }
    const layers = env.tree.map((n) => normalizeNode(n, env, ctx)).filter((l) => l !== null);
    return {
      name: d.name,
      width: d.width,
      height: d.height,
      resolution: ctx.res,
      colorMode: d.mode,
      profile: d.profile,
      appVersion: (_b = (_a = env.app) == null ? void 0 : _a.version) != null ? _b : "",
      layers,
      warnings: ctx.warnings
    };
  }
  var KIND_BY_CODE = {
    1: "pixel",
    2: "adjustment",
    3: "text",
    4: "shape",
    5: "smartObject",
    6: "video",
    7: "group",
    8: "3d",
    9: "gradientFill",
    10: "patternFill",
    11: "solidFill",
    12: "background"
  };
  function detectKind(desc, node) {
    if (node.children) return "group";
    const code = num(desc.layerKind, NaN);
    if (isFinite(code) && KIND_BY_CODE[code]) return KIND_BY_CODE[code];
    if (enumVal(desc.layerSection) === "layerSectionStart") return "group";
    if (desc.background === true) return "background";
    if (desc.textKey) return "text";
    if (desc.smartObject) return "smartObject";
    const adj = list(desc.adjustment)[0];
    if (isObj(adj)) {
      const cls = adj._obj;
      if (cls === "solidColorLayer" || cls === "gradientLayer" || cls === "patternLayer") {
        if (desc.hasVectorMask || desc.AGMStrokeStyleInfo) return "shape";
        return cls === "solidColorLayer" ? "solidFill" : cls === "gradientLayer" ? "gradientFill" : "patternFill";
      }
      return "adjustment";
    }
    return "pixel";
  }
  function normalizeNode(node, env, ctx) {
    const raw = env.layers[String(node.id)];
    if (!raw) {
      ctx.warnings.push(`图层 ${node.id} 缺少数据，已跳过`);
      return null;
    }
    const desc = raw.desc || {};
    const kind = detectKind(desc, node);
    const bounds = rect(desc.boundsNoEffects, ctx.res) || rect(desc.bounds, ctx.res) || zeroRect();
    const boundsWithEffects = rect(desc.bounds, ctx.res) || bounds;
    const layer = {
      id: node.id,
      name: typeof desc.name === "string" ? desc.name : `图层 ${node.id}`,
      kind,
      visible: bool(desc.visible, true),
      opacity: kind === "background" ? 1 : layerOpacity(desc.opacity),
      fillOpacity: layerOpacity(desc.fillOpacity),
      blendMode: enumVal(desc.mode, kind === "group" ? "passThrough" : "normal"),
      clipped: bool(desc.group, false),
      bounds,
      boundsWithEffects,
      hasUserMask: bool(desc.hasUserMask) && desc.userMaskEnabled !== false,
      hasVectorMask: kind !== "shape" && bool(desc.hasVectorMask) && desc.vectorMaskEnabled !== false,
      hasFilterMask: bool(desc.hasFilterMask) || deepFind(desc.smartObject, "filterFX") !== void 0,
      effects: desc.layerFXVisible === false ? [] : normalizeEffects(desc.layerEffects, desc, ctx)
    };
    if (kind === "group") {
      layer.children = (node.children || []).map((c) => normalizeNode(c, env, ctx)).filter((l) => l !== null);
      fixGroupBounds(layer);
    } else if (kind === "shape") {
      layer.shape = normalizeShape(desc, raw.path, ctx, layer);
    } else if (kind === "text") {
      layer.text = normalizeText(desc.textKey, ctx, layer);
    } else if (kind === "solidFill" || kind === "gradientFill" || kind === "patternFill") {
      layer.fill = normalizeFillContent(list(desc.adjustment)[0], ctx) || void 0;
    } else if (kind === "adjustment") {
      const adj = list(desc.adjustment)[0];
      layer.adjustmentType = isObj(adj) ? String(adj._obj) : "unknown";
    }
    return layer;
  }
  function fixGroupBounds(g) {
    const kids = (g.children || []).filter((c) => c.kind !== "adjustment");
    const vis = kids.filter((c) => c.visible);
    const use = vis.length ? vis : kids;
    const b = unionOf(use.map((c) => c.bounds));
    const bw = unionOf(use.map((c) => c.boundsWithEffects));
    if (b) g.bounds = b;
    if (bw) g.boundsWithEffects = bw;
  }
  function unionOf(rs) {
    const v = rs.filter((r) => r.right > r.left && r.bottom > r.top);
    if (!v.length) return null;
    return {
      left: Math.min(...v.map((r) => r.left)),
      top: Math.min(...v.map((r) => r.top)),
      right: Math.max(...v.map((r) => r.right)),
      bottom: Math.max(...v.map((r) => r.bottom))
    };
  }
  function zeroRect() {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  var GRADIENT_TYPES = {
    linear: "linear",
    Lnr: "linear",
    radial: "radial",
    Rdl: "radial",
    angle: "angle",
    Angl: "angle",
    reflected: "reflected",
    Rflc: "reflected",
    diamond: "diamond",
    Dmnd: "diamond"
  };
  function normalizeFillContent(d, ctx) {
    if (!isObj(d)) return null;
    const cls = d._obj;
    if (cls === "patternLayer" || d.pattern && !d.gradient && !d.color) return { kind: "pattern" };
    if (cls === "gradientLayer" || isObj(d.gradient)) {
      return { kind: "gradient", gradient: normalizeGradient(d, ctx) };
    }
    if (isObj(d.color)) return { kind: "solid", color: color(d.color) };
    return null;
  }
  function normalizeGradient(d, ctx) {
    const g = isObj(d.gradient) ? d.gradient : {};
    const reverse = bool(d.reverse);
    let stops = mergeStops(g, ctx);
    if (reverse) stops = stops.map((s) => ({ position: 1 - s.position, color: s.color })).reverse();
    const off = isObj(d.offset) ? d.offset : {};
    return {
      type: GRADIENT_TYPES[enumVal(d.type, "linear")] || "linear",
      angle: num(d.angle, 90),
      scale: d.scale === void 0 ? 1 : pct(d.scale),
      reverse,
      alignWithLayer: d.align === void 0 ? true : bool(d.align, true),
      offset: { x: num(off.horizontal), y: num(off.vertical) },
      stops
    };
  }
  function mergeStops(g, ctx) {
    if (enumVal(g.gradientForm) === "colorNoise") {
      ctx.warnings.push("杂色渐变无法还原，已用黑白渐变代替");
    }
    const cs = list(g.colors).map((c) => ({
      pos: clamp01(num(c.location) / 4096),
      mid: num(c.midpoint, 50) / 100,
      color: color(c.color)
    }));
    const ts = list(g.transparency).map((t) => ({
      pos: clamp01(num(t.location) / 4096),
      mid: num(t.midpoint, 50) / 100,
      a: pct(t.opacity, 1)
    }));
    if (cs.length === 0) {
      cs.push({ pos: 0, mid: 0.5, color: { r: 0, g: 0, b: 0, a: 1 } });
      cs.push({ pos: 1, mid: 0.5, color: { r: 1, g: 1, b: 1, a: 1 } });
    }
    if (ts.length === 0) ts.push({ pos: 0, mid: 0.5, a: 1 }, { pos: 1, mid: 0.5, a: 1 });
    cs.sort((a, b) => a.pos - b.pos);
    ts.sort((a, b) => a.pos - b.pos);
    const positions = /* @__PURE__ */ new Set();
    const addMid = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        positions.add(round4(arr[i].pos));
        if (i + 1 < arr.length && Math.abs(arr[i].mid - 0.5) > 1e-3) {
          positions.add(round4(arr[i].pos + (arr[i + 1].pos - arr[i].pos) * arr[i].mid));
        }
      }
    };
    addMid(cs);
    addMid(ts);
    const sorted = [...positions].sort((a, b) => a - b);
    return sorted.map((p) => {
      const c = sample(cs, p, (s) => [s.color.r, s.color.g, s.color.b]);
      const a = sample(ts, p, (s) => [s.a])[0];
      return { position: p, color: { r: c[0], g: c[1], b: c[2], a } };
    });
  }
  function round4(n) {
    return Math.round(n * 1e4) / 1e4;
  }
  function sample(arr, p, get) {
    if (p <= arr[0].pos) return get(arr[0]);
    const last = arr[arr.length - 1];
    if (p >= last.pos) return get(last);
    for (let i = 0; i + 1 < arr.length; i++) {
      const a = arr[i];
      const b = arr[i + 1];
      if (p >= a.pos && p <= b.pos) {
        const span = b.pos - a.pos;
        let t = span <= 0 ? 0 : (p - a.pos) / span;
        const m = Math.min(0.95, Math.max(0.05, a.mid));
        t = Math.pow(t, Math.log(0.5) / Math.log(m));
        const va = get(a);
        const vb = get(b);
        return va.map((x, k) => x + (vb[k] - x) * t);
      }
    }
    return get(last);
  }
  function normalizeShape(desc, pathDesc, ctx, layer) {
    const stroke = isObj(desc.AGMStrokeStyleInfo) ? desc.AGMStrokeStyleInfo : null;
    const fillEnabled = stroke ? stroke.fillEnabled !== false : true;
    const fill = fillEnabled ? normalizeFillContent(list(desc.adjustment)[0], ctx) : null;
    return {
      components: normalizePath(pathDesc, desc, ctx, layer),
      fill,
      stroke: stroke && stroke.strokeEnabled === true ? normalizeShapeStroke(stroke, ctx) : null
    };
  }
  var OPS = {
    add: "add",
    combine: "add",
    merge: "add",
    subtract: "subtract",
    interfaceIconFrameDimmed: "intersect",
    // PS 里「与形状区域相交」的枚举名就叫这个
    intersect: "intersect",
    xor: "xor"
  };
  function normalizePath(pathDesc, layerDesc, ctx, layer) {
    const contents = pathDesc ? isObj(pathDesc.pathContents) ? pathDesc.pathContents : pathDesc : null;
    const comps = list(contents && contents.pathComponents);
    if (comps.length === 0) {
      ctx.warnings.push(`形状「${layer.name}」没有读到路径，按图层边界当矩形处理`);
      const b = layer.bounds;
      const pt = (x, y) => ({ anchor: [x, y], fwd: [x, y], bwd: [x, y] });
      return [
        {
          op: "add",
          subpaths: [
            {
              closed: true,
              points: [pt(b.left, b.top), pt(b.right, b.top), pt(b.right, b.bottom), pt(b.left, b.bottom)]
            }
          ]
        }
      ];
    }
    return comps.map((c, i) => {
      const subpaths = list(c.subpathListKey).map((sp) => ({
        closed: bool(sp.closedSubpath, false),
        points: list(sp.points).map((p) => {
          const anchor = point(p.anchor, ctx);
          return {
            anchor,
            fwd: isObj(p.forward) ? point(p.forward, ctx) : anchor,
            bwd: isObj(p.backward) ? point(p.backward, ctx) : anchor
          };
        })
      }));
      const origin = readOrigin(c, i, comps.length, layerDesc, ctx);
      const comp = {
        op: i === 0 ? "add" : OPS[enumVal(c.shapeOperation, "add")] || "add",
        subpaths
      };
      if (origin) comp.origin = origin;
      return comp;
    });
  }
  function point(p, ctx) {
    const d = isObj(p) ? p : {};
    return [px(d.horizontal, ctx.res), px(d.vertical, ctx.res)];
  }
  var ORIGIN_TYPES = { 1: "rect", 2: "roundedRect", 4: "line", 5: "ellipse" };
  function readOrigin(comp, index, compCount, layerDesc, ctx) {
    let holder = null;
    if (comp.keyOriginType !== void 0 && typeof comp.keyOriginType !== "object") holder = comp;
    if (!holder) {
      const lst = layerDesc.keyOriginType;
      if (Array.isArray(lst)) {
        const it = lst.length === compCount ? lst[index] : compCount === 1 ? lst[0] : void 0;
        if (isObj(it) && it.keyOriginType !== void 0) holder = it;
      } else if (lst !== void 0 && typeof lst !== "object" && compCount === 1) {
        holder = layerDesc;
      }
    }
    if (!holder && compCount === 1) {
      for (const src of [comp, layerDesc]) {
        const h = findHolder(src, "keyOriginType");
        if (h && typeof h.keyOriginType !== "object") {
          holder = h;
          break;
        }
      }
    }
    if (!holder) return null;
    const t = num(holder.keyOriginType, NaN);
    const type = ORIGIN_TYPES[t] || "other";
    const origin = { type, transformed: false };
    const radii = holder.keyOriginRRectRadii;
    if (isObj(radii)) {
      origin.radii = [
        px(radii.topLeft, ctx.res),
        px(radii.topRight, ctx.res),
        px(radii.bottomRight, ctx.res),
        px(radii.bottomLeft, ctx.res)
      ];
    }
    const bb = holder.keyOriginShapeBBox;
    if (isObj(bb)) {
      origin.box = { left: px(bb.left, ctx.res), top: px(bb.top, ctx.res), right: px(bb.right, ctx.res), bottom: px(bb.bottom, ctx.res) };
    }
    const tr = holder.Trnf || holder.transform;
    if (isObj(tr)) {
      const xy = num(tr.xy);
      const yx = num(tr.yx);
      if (Math.abs(xy) > 1e-4 || Math.abs(yx) > 1e-4) origin.transformed = true;
    }
    return origin;
  }
  function findHolder(v, key, depth = 0) {
    if (depth > 12 || v === null || typeof v !== "object") return null;
    if (Array.isArray(v)) {
      for (const it of v) {
        const r = findHolder(it, key, depth + 1);
        if (r) return r;
      }
      return null;
    }
    if (key in v) return v;
    for (const k of Object.keys(v)) {
      const r = findHolder(v[k], key, depth + 1);
      if (r) return r;
    }
    return null;
  }
  var STROKE_ALIGN = {
    strokeStyleAlignInside: "inside",
    strokeStyleAlignCenter: "center",
    strokeStyleAlignOutside: "outside"
  };
  function normalizeShapeStroke(s, ctx) {
    const width = px(s.strokeStyleLineWidth, ctx.res, 1);
    const fill = normalizeFillContent(s.strokeStyleContent, ctx) || {
      kind: "solid",
      color: { r: 0, g: 0, b: 0, a: 1 }
    };
    const capV = enumVal(s.strokeStyleLineCapType);
    const joinV = enumVal(s.strokeStyleLineJoinType);
    return {
      width,
      align: STROKE_ALIGN[enumVal(s.strokeStyleLineAlignment)] || "center",
      cap: /round/i.test(capV) ? "round" : /square/i.test(capV) ? "square" : "butt",
      join: /round/i.test(joinV) ? "round" : /bevel/i.test(joinV) ? "bevel" : "miter",
      dash: list(s.strokeStyleLineDashSet).map((d) => num(d) * width),
      opacity: s.strokeStyleOpacity === void 0 ? 1 : pct(s.strokeStyleOpacity),
      blendMode: enumVal(s.strokeStyleBlendMode, "normal"),
      fill
    };
  }
  var EFFECT_KEYS = [
    ["dropShadow", "dropShadowMulti"],
    ["innerShadow", "innerShadowMulti"],
    ["outerGlow", "outerGlowMulti"],
    ["innerGlow", "innerGlowMulti"],
    ["solidFill", "solidFillMulti"],
    ["gradientFill", "gradientFillMulti"],
    ["frameFX", "frameFXMulti"],
    ["bevelEmboss", "bevelEmbossMulti"],
    ["patternFill", "patternFillMulti"],
    ["chromeFX", "chromeFXMulti"]
  ];
  var KNOWN_FX = new Set(EFFECT_KEYS.flat().concat(["scale", "globalAngle", "_obj", "masterFXSwitch"]));
  function normalizeEffects(fx, layerDesc, ctx) {
    if (!isObj(fx)) return [];
    if (fx.masterFXSwitch === false) return [];
    const out = [];
    const scale = fx.scale === void 0 ? 1 : pct(fx.scale);
    const globalAngle = num(layerDesc.globalAngle, ctx.globalAngle);
    for (const [single, multi] of EFFECT_KEYS) {
      const items = Array.isArray(fx[multi]) ? fx[multi] : isObj(fx[single]) ? [fx[single]] : [];
      for (const e of items) {
        if (!isObj(e) || e.enabled === false || e.present === false) continue;
        const r = normalizeEffect(single, e, ctx, scale, globalAngle);
        if (r) out.push(r);
      }
    }
    for (const k of Object.keys(fx)) {
      if (!KNOWN_FX.has(k) && isObj(fx[k]) && fx[k].enabled !== false && fx[k].present !== false) {
        out.push({ kind: "unknown", psKey: k });
      }
    }
    return out;
  }
  function normalizeEffect(key, e, ctx, scale, globalAngle) {
    const mode = enumVal(e.mode, "normal");
    const opacity = e.opacity === void 0 ? 1 : pct(e.opacity);
    const size = (v) => px(v, ctx.res) * scale;
    switch (key) {
      case "dropShadow":
      case "innerShadow":
        return {
          kind: key,
          blendMode: mode,
          color: color(e.color, opacity),
          angle: e.useGlobalAngle === false ? num(e.localLightingAngle, 120) : globalAngle,
          distance: size(e.distance),
          size: size(e.blur),
          spread: num(e.chokeMatte),
          knocksOut: key === "dropShadow" ? e.layerConceals !== false : void 0
        };
      case "outerGlow":
      case "innerGlow":
        return {
          kind: key,
          blendMode: mode,
          color: color(e.color, opacity),
          size: size(e.blur),
          spread: num(e.chokeMatte),
          usesGradient: !isObj(e.color) && isObj(e.gradient)
        };
      case "solidFill":
        return { kind: "colorOverlay", blendMode: mode, color: color(e.color, opacity) };
      case "gradientFill":
        return { kind: "gradientOverlay", blendMode: mode, opacity, gradient: normalizeGradient(e, ctx) };
      case "frameFX": {
        const style = enumVal(e.style, "outsetFrame");
        const paint = enumVal(e.paintType, "solidColor");
        let fill;
        if (paint === "gradientFill") fill = { kind: "gradient", gradient: normalizeGradient(e, ctx) };
        else if (paint === "pattern") fill = { kind: "pattern" };
        else fill = { kind: "solid", color: color(e.color) };
        return {
          kind: "stroke",
          blendMode: mode,
          opacity,
          size: size(e.size),
          position: style === "insetFrame" ? "inside" : style === "centeredFrame" ? "center" : "outside",
          fill
        };
      }
      case "bevelEmboss":
        return { kind: "bevel", psKey: key };
      case "patternFill":
        return { kind: "patternOverlay", psKey: key };
      case "chromeFX":
        return { kind: "satin", psKey: key };
    }
    return null;
  }
  var ALIGN = {
    left: "left",
    center: "center",
    right: "right",
    justifyLeft: "justify",
    justifyCenter: "justify",
    justifyRight: "justify",
    justifyAll: "justify"
  };
  function normalizeText(tk, ctx, layer) {
    var _a;
    const t = isObj(tk) ? tk : {};
    const rawContent = typeof t.textKey === "string" ? t.textKey : "";
    const content = rawContent.replace(/[\r\u0003]/g, "\n");
    const shape0 = isObj(list(t.textShape)[0]) ? list(t.textShape)[0] : {};
    const trRaw = isObj(t.transform) ? t.transform : isObj(shape0.transform) ? shape0.transform : {};
    const transform = {
      xx: num(trRaw.xx, 1),
      xy: num(trRaw.xy, 0),
      yx: num(trRaw.yx, 0),
      yy: num(trRaw.yy, 1),
      tx: num(trRaw.tx, 0),
      ty: num(trRaw.ty, 0)
    };
    const rotatedOrSkewed = Math.abs(transform.xy) > 1e-4 || Math.abs(transform.yx) > 1e-4;
    const scaleY = Math.hypot(transform.yx, transform.yy) || 1;
    const scaleX = Math.hypot(transform.xx, transform.xy) || 1;
    const paraRanges = list(t.paragraphStyleRange);
    const firstPara = isObj(paraRanges[0]) && isObj(paraRanges[0].paragraphStyle) ? paraRanges[0].paragraphStyle : {};
    const defaultAutoLeading = num(firstPara.autoLeadingPercentage, 1.2);
    const len = content.length;
    const runs = [];
    for (const r of list(t.textStyleRange)) {
      if (!isObj(r)) continue;
      const start = Math.max(0, Math.min(len, num(r.from)));
      const end = Math.max(0, Math.min(len, num(r.to, len)));
      if (end <= start) continue;
      const st = isObj(r.textStyle) ? r.textStyle : {};
      const base = isObj(st.baseParentStyle) ? st.baseParentStyle : {};
      const s = __spreadValues(__spreadValues({}, base), st);
      runs.push(readRun(s, start, end, ctx, scaleY, defaultAutoLeading));
    }
    if (runs.length === 0 && len > 0) {
      runs.push(readRun({}, 0, len, ctx, scaleY, defaultAutoLeading));
    }
    const paragraphs = paraRanges.filter(isObj).map((p) => ({
      start: Math.max(0, Math.min(len, num(p.from))),
      end: Math.max(0, Math.min(len, num(p.to, len))),
      align: ALIGN[enumVal(isObj(p.paragraphStyle) ? p.paragraphStyle.align : void 0, "left")] || "left"
    })).filter((p) => p.end > p.start || len === 0);
    if (paragraphs.length === 0) paragraphs.push({ start: 0, end: len, align: "left" });
    const mode = enumVal(shape0.char, "paint") === "box" ? "box" : "point";
    const orientation = enumVal((_a = shape0.orientation) != null ? _a : t.orientation, "horizontal") === "vertical" ? "vertical" : "horizontal";
    const click = isObj(t.textClickPoint) ? t.textClickPoint : null;
    let anchor = { x: layer.bounds.left, y: layer.bounds.bottom };
    if (click) {
      anchor = {
        x: num(click.horizontal) / 100 * ctx.docW,
        y: num(click.vertical) / 100 * ctx.docH
      };
    } else {
      ctx.warnings.push(`文字「${layer.name}」没有读到锚点，用图层边界估算位置`);
    }
    let box;
    if (mode === "box") {
      const b = rect(shape0.bounds, ctx.res);
      if (b) {
        box = {
          left: anchor.x + b.left * scaleX,
          top: anchor.y + b.top * scaleY,
          right: anchor.x + b.right * scaleX,
          bottom: anchor.y + b.bottom * scaleY
        };
      } else {
        box = __spreadValues({}, layer.bounds);
      }
    }
    const warpStyle = enumVal(isObj(t.warp) ? t.warp.warpStyle : void 0, "warpNone");
    const ir = {
      content,
      runs,
      paragraphs,
      mode,
      orientation,
      anchor,
      transform,
      rotatedOrSkewed,
      warped: warpStyle !== "warpNone" && warpStyle !== ""
    };
    if (box) ir.box = box;
    return ir;
  }
  function readRun(s, start, end, ctx, scaleY, defaultAutoLeading) {
    var _a, _b, _c, _d;
    const sizePx = s.impliedFontSize !== void 0 ? px(s.impliedFontSize, ctx.res) : px((_a = s.size) != null ? _a : { _unit: "pointsUnit", _value: 12 }, ctx.res) * scaleY;
    const hasLeading = s.leading !== void 0 || s.impliedLeading !== void 0;
    const autoLeading = typeof s.autoLeading === "boolean" ? s.autoLeading : !hasLeading;
    let leadingPx = null;
    if (!autoLeading) {
      leadingPx = s.impliedLeading !== void 0 ? px(s.impliedLeading, ctx.res) : px(s.leading, ctx.res) * scaleY;
      if (!(leadingPx > 0)) leadingPx = null;
    }
    const caps = enumVal(s.fontCaps, "normal");
    const underline = enumVal(s.underline, "underlineOff");
    const strike = enumVal(s.strikethrough, "strikethroughOff");
    const c = isObj(s.color) ? color(s.color) : { r: 0, g: 0, b: 0, a: 1 };
    return {
      start,
      end,
      fontPostScriptName: String((_b = s.fontPostScriptName) != null ? _b : ""),
      fontFamily: String((_c = s.fontName) != null ? _c : ""),
      fontStyle: String((_d = s.fontStyleName) != null ? _d : "Regular"),
      sizePx,
      color: c,
      tracking: num(s.tracking, 0),
      leadingPx,
      autoLeadingPct: defaultAutoLeading,
      underline: underline !== "underlineOff" && underline !== "",
      strikethrough: strike !== "strikethroughOff" && strike !== "",
      caps: caps === "allCaps" ? "all" : caps === "smallCaps" ? "small" : "none",
      baselineShiftPx: s.impliedBaselineShift !== void 0 ? px(s.impliedBaselineShift, ctx.res) : px(s.baselineShift, ctx.res) * scaleY,
      fauxBold: s.syntheticBold === true,
      fauxItalic: s.syntheticItalic === true,
      horizontalScale: s.horizontalScale === void 0 ? 1 : num(s.horizontalScale, 100) / 100,
      verticalScale: s.verticalScale === void 0 ? 1 : num(s.verticalScale, 100) / 100
    };
  }

  // src/convert/blend.ts
  var TABLE = {
    normal: ["NORMAL", true],
    passThrough: ["PASS_THROUGH", true],
    dissolve: ["NORMAL", false],
    darken: ["DARKEN", true],
    multiply: ["MULTIPLY", true],
    colorBurn: ["COLOR_BURN", true],
    linearBurn: ["LINEAR_BURN", true],
    darkerColor: ["DARKEN", false],
    lighten: ["LIGHTEN", true],
    screen: ["SCREEN", true],
    colorDodge: ["COLOR_DODGE", true],
    linearDodge: ["LINEAR_DODGE", true],
    lighterColor: ["LIGHTEN", false],
    overlay: ["OVERLAY", true],
    softLight: ["SOFT_LIGHT", true],
    hardLight: ["HARD_LIGHT", true],
    vividLight: ["HARD_LIGHT", false],
    linearLight: ["HARD_LIGHT", false],
    pinLight: ["HARD_LIGHT", false],
    hardMix: ["HARD_LIGHT", false],
    difference: ["DIFFERENCE", true],
    exclusion: ["EXCLUSION", true],
    blendSubtraction: ["DIFFERENCE", false],
    subtract: ["DIFFERENCE", false],
    blendDivide: ["COLOR_DODGE", false],
    divide: ["COLOR_DODGE", false],
    hue: ["HUE", true],
    saturation: ["SATURATION", true],
    color: ["COLOR", true],
    luminosity: ["LUMINOSITY", true]
  };
  function mapBlend(ps, rules, isContainer = false) {
    const hit = TABLE[ps];
    if (!hit) return { mode: isContainer ? "PASS_THROUGH" : "NORMAL", exact: ps === "" };
    let [mode, exact] = hit;
    if (mode === "PASS_THROUGH" && !isContainer) mode = "NORMAL";
    if (!exact && rules.unsupportedBlendMode === "normal") mode = "NORMAL";
    return { mode, exact };
  }
  var PS_BLEND_NAMES = {
    dissolve: "溶解",
    darkerColor: "深色",
    lighterColor: "浅色",
    vividLight: "亮光",
    linearLight: "线性光",
    pinLight: "点光",
    hardMix: "实色混合",
    blendSubtraction: "减去",
    subtract: "减去",
    blendDivide: "划分",
    divide: "划分"
  };

  // src/convert/paint.ts
  function round(n, digits = 3) {
    const f = Math.pow(10, digits);
    const r = Math.round(n * f) / f;
    return r === 0 ? 0 : r;
  }
  function solid(c, opacity = 1, blendMode = "NORMAL") {
    return {
      type: "SOLID",
      color: { r: round(c.r, 4), g: round(c.g, 4), b: round(c.b, 4) },
      opacity: round(c.a * opacity, 4),
      blendMode
    };
  }
  function gradientPaint(g, width, height, opacity = 1, blendMode = "NORMAL") {
    const W = Math.max(width, 1e-6);
    const H = Math.max(height, 1e-6);
    const th = g.angle * Math.PI / 180;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    const L = Math.max((Math.abs(W * cos) + Math.abs(H * sin)) * (g.scale || 1), 1e-6);
    const cx = W / 2 + g.offset.x / 100 * W;
    const cy = H / 2 + g.offset.y / 100 * H;
    const t = [
      [round(W * cos / L, 6), round(-H * sin / L, 6), round(0.5 - (cx * cos - cy * sin) / L, 6)],
      [round(W * sin / L, 6), round(H * cos / L, 6), round(0.5 - (cx * sin + cy * cos) / L, 6)]
    ];
    let stops = g.stops.map((s) => ({
      position: round(s.position, 4),
      color: { r: round(s.color.r, 4), g: round(s.color.g, 4), b: round(s.color.b, 4), a: round(s.color.a, 4) }
    }));
    let type = "GRADIENT_LINEAR";
    switch (g.type) {
      case "radial":
        type = "GRADIENT_RADIAL";
        break;
      case "angle":
        type = "GRADIENT_ANGULAR";
        break;
      case "diamond":
        type = "GRADIENT_DIAMOND";
        break;
      case "reflected": {
        const left = stops.map((s) => ({ position: round(0.5 - s.position / 2, 4), color: s.color })).reverse();
        const right = stops.map((s) => ({ position: round(0.5 + s.position / 2, 4), color: s.color }));
        stops = left.concat(right.slice(stops[0] && stops[0].position === 0 ? 1 : 0));
        break;
      }
    }
    if (stops.length === 1) stops = [stops[0], { position: 1, color: stops[0].color }];
    return { type, gradientStops: stops, gradientTransform: t, opacity: round(opacity, 4), blendMode };
  }
  function fillToPaint(f, width, height, opacity = 1, blendMode = "NORMAL") {
    if (f.kind === "solid") return solid(f.color, opacity, blendMode);
    if (f.kind === "gradient") return gradientPaint(f.gradient, width, height, opacity, blendMode);
    return null;
  }

  // src/convert/geometry.ts
  var EPS = 0.05;
  function rectToBox(r) {
    return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
  }
  function unionRects(rs) {
    const valid = rs.filter((r) => r.right > r.left && r.bottom > r.top);
    if (valid.length === 0) return null;
    return {
      left: Math.min(...valid.map((r) => r.left)),
      top: Math.min(...valid.map((r) => r.top)),
      right: Math.max(...valid.map((r) => r.right)),
      bottom: Math.max(...valid.map((r) => r.bottom))
    };
  }
  function anchorBounds(points) {
    const xs = points.map((p) => p.anchor[0]);
    const ys = points.map((p) => p.anchor[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  function controlBounds(components) {
    const xs = [];
    const ys = [];
    for (const c of components)
      for (const sp of c.subpaths)
        for (const p of sp.points)
          for (const q of [p.anchor, p.fwd, p.bwd]) {
            xs.push(q[0]);
            ys.push(q[1]);
          }
    if (xs.length === 0) return { left: 0, top: 0, right: 0, bottom: 0 };
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  var near = (a, b, eps = EPS) => Math.abs(a - b) <= eps;
  var same = (a, b, eps = EPS) => near(a[0], b[0], eps) && near(a[1], b[1], eps);
  var sameRect = (a, b, eps = 0.5) => near(a.left, b.left, eps) && near(a.top, b.top, eps) && near(a.right, b.right, eps) && near(a.bottom, b.bottom, eps);
  var onBoxEdge = ([x, y], b) => near(x, b.left) || near(x, b.right) || near(y, b.top) || near(y, b.bottom);
  function hasHandles(p) {
    return !same(p.fwd, p.anchor) || !same(p.bwd, p.anchor);
  }
  function detectPrimitive(comp, fromPath) {
    if (comp.subpaths.length !== 1) return null;
    const sp = comp.subpaths[0];
    if (!sp.closed || sp.points.length < 4) return null;
    const b = anchorBounds(sp.points);
    const box = rectToBox(b);
    if (box.width <= 0 || box.height <= 0) return null;
    const o = comp.origin;
    if (o && !o.transformed) {
      if (o.type === "ellipse") {
        if (isEllipse(sp, b)) return { type: "ellipse", box };
      } else if (o.type === "rect" || o.type === "roundedRect") {
        const fromGeom = rectRadii(sp, b);
        if (fromGeom) {
          const radii2 = o.radii ? clampRadii(o.radii, box) : fromGeom;
          return { type: "rect", box, radii: radii2 };
        }
        if (o.radii && (!o.box || sameRect(o.box, b)) && sp.points.every((p) => onBoxEdge(p.anchor, b))) {
          return { type: "rect", box, radii: clampRadii(o.radii, box) };
        }
      }
    }
    if (!fromPath) return null;
    const radii = rectRadii(sp, b);
    if (radii) return { type: "rect", box, radii };
    if (isEllipse(sp, b)) return { type: "ellipse", box };
    return null;
  }
  function clampRadii(r, box) {
    const max = Math.min(box.width, box.height) / 2;
    return r.map((v) => round(Math.max(0, Math.min(max, v)), 3));
  }
  function rectRadii(sp, b) {
    const pts = sp.points;
    for (const p of pts) {
      const [x, y] = p.anchor;
      const onEdge = near(x, b.left) || near(x, b.right) || near(y, b.top) || near(y, b.bottom);
      if (!onEdge) return null;
    }
    const corners = [
      { cx: b.left, cy: b.top, sx: 1, sy: 1 },
      // 左上
      { cx: b.right, cy: b.top, sx: -1, sy: 1 },
      // 右上
      { cx: b.right, cy: b.bottom, sx: -1, sy: -1 },
      // 右下
      { cx: b.left, cy: b.bottom, sx: 1, sy: -1 }
      // 左下
    ];
    const radii = [];
    let expected = 0;
    const used = /* @__PURE__ */ new Set();
    for (const c of corners) {
      const at = pts.findIndex((p) => same(p.anchor, [c.cx, c.cy]));
      if (at >= 0) {
        if (hasHandles(pts[at])) return null;
        radii.push(0);
        used.add(at);
        expected += 1;
        continue;
      }
      let hx = -1;
      let hd = Infinity;
      let vx = -1;
      let vd = Infinity;
      pts.forEach((p, i) => {
        const [x, y] = p.anchor;
        if (near(y, c.cy)) {
          const d = (x - c.cx) * c.sx;
          if (d > EPS && d < hd) {
            hd = d;
            hx = i;
          }
        }
        if (near(x, c.cx)) {
          const d = (y - c.cy) * c.sy;
          if (d > EPS && d < vd) {
            vd = d;
            vx = i;
          }
        }
      });
      if (hx < 0 || vx < 0) return null;
      if (Math.abs(hd - vd) > Math.max(0.5, 0.02 * Math.max(hd, vd))) return null;
      if (!hasHandles(pts[hx]) && !hasHandles(pts[vx])) return null;
      radii.push((hd + vd) / 2);
      used.add(hx);
      used.add(vx);
      expected += 2;
    }
    if (used.size !== pts.length || expected !== pts.length) return null;
    const w = b.right - b.left;
    const h = b.bottom - b.top;
    if (radii.some((r) => r > Math.min(w, h) / 2 + 0.5)) return null;
    return clampRadii(radii, rectToBox(b));
  }
  function isEllipse(sp, b) {
    const pts = sp.points;
    if (pts.length !== 4) return false;
    const cx = (b.left + b.right) / 2;
    const cy = (b.top + b.bottom) / 2;
    const rx = (b.right - b.left) / 2;
    const ry = (b.bottom - b.top) / 2;
    const tol = Math.max(0.1, 0.01 * Math.max(rx, ry));
    const targets = [
      [cx, b.top],
      [b.right, cy],
      [cx, b.bottom],
      [b.left, cy]
    ];
    for (const t of targets) if (!pts.some((p) => same(p.anchor, t, tol))) return false;
    const K = 0.5523;
    for (const p of pts) {
      const onH = near(p.anchor[1], cy, tol);
      const r = onH ? ry : rx;
      for (const h of [p.fwd, p.bwd]) {
        const len = Math.hypot(h[0] - p.anchor[0], h[1] - p.anchor[1]);
        if (Math.abs(len - K * r) > Math.max(0.5, 0.06 * r)) return false;
      }
    }
    return true;
  }
  function subpathToSvg(sp, ox, oy) {
    const pts = sp.points;
    if (pts.length === 0) return "";
    const f = (v) => `${round(v[0] - ox, 3)} ${round(v[1] - oy, 3)}`;
    const parts = [`M ${f(pts[0].anchor)}`];
    const seg = (a, b) => {
      if (same(a.fwd, a.anchor, 1e-3) && same(b.bwd, b.anchor, 1e-3)) parts.push(`L ${f(b.anchor)}`);
      else parts.push(`C ${f(a.fwd)} ${f(b.bwd)} ${f(b.anchor)}`);
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
    if (sp.closed) {
      if (pts.length > 1) seg(pts[pts.length - 1], pts[0]);
      parts.push("Z");
    }
    return parts.join(" ");
  }

  // src/convert/convert.ts
  var EFFECT_NAMES = {
    bevel: "斜面和浮雕",
    patternOverlay: "图案叠加",
    satin: "光泽",
    outerGlow: "外发光",
    innerGlow: "内发光",
    unknown: "未知图层样式"
  };
  var KIND_NAMES = {
    pixel: "像素图层",
    background: "背景图层",
    smartObject: "智能对象",
    video: "视频图层",
    "3d": "3D 图层",
    patternFill: "图案填充图层"
  };
  function convertDocument(doc, rules) {
    const report = { rasterized: [], approximated: [], skipped: [], warnings: [...doc.warnings], missingFonts: [] };
    const plan = {
      docName: doc.name,
      root: { name: doc.name, box: { x: 0, y: 0, width: doc.width, height: doc.height } },
      nodes: [],
      rasterRequests: [],
      report
    };
    const ctx = { rules, doc, plan };
    plan.nodes = convertList(doc.layers, ctx, true);
    if (rules.rootContainer === "selection") {
      const u = unionRects(collectBounds(doc.layers, rules));
      if (u) plan.root.box = rectToBox(u);
    }
    const names = doc.layers.map((l) => l.name);
    plan.root.name = `${doc.name} / ${names.length <= 3 ? names.join("、") : names.slice(0, 3).join("、") + " 等"}`;
    return plan;
  }
  function collectBounds(layers, rules) {
    return layers.filter((l) => l.visible || rules.hiddenLayers === "keep").filter((l) => l.kind !== "adjustment").map((l) => l.boundsWithEffects);
  }
  function convertList(layers, ctx, topLevel = false) {
    const out = [];
    let pendingClip = [];
    const flushClipped = (why) => {
      for (const c of pendingClip) {
        const s = convertLayer(c, ctx, topLevel);
        if (s) out.push(s);
        if (why) approx(ctx, c, why);
      }
      pendingClip = [];
    };
    for (const l of layers) {
      if (!l.visible && ctx.rules.hiddenLayers === "skip") {
        continue;
      }
      if (l.clipped) {
        pendingClip.push(l);
        continue;
      }
      const base = convertLayer(l, ctx, topLevel);
      if (pendingClip.length === 0) {
        if (base) out.push(base);
        continue;
      }
      if (ctx.rules.clippingMask === "ignore" || !base) {
        flushClipped(base ? "剪贴蒙版按规则忽略" : "剪贴蒙版的底层没有转换，剪贴关系已忽略");
        if (base) out.push(base);
        continue;
      }
      if (base.kind === "group" || base.kind === "frame") {
        flushClipped("剪贴到图层组的剪贴蒙版暂不支持，剪贴关系已忽略");
        out.push(base);
        continue;
      }
      const clipped = pendingClip.map((c) => convertLayer(c, ctx, false)).filter((s) => !!s);
      pendingClip = [];
      const mask = makeMaskCopy(base);
      const masked = {
        kind: "group",
        name: "剪贴内容",
        psLayerId: l.id,
        visible: true,
        opacity: 1,
        blendMode: "PASS_THROUGH",
        effects: [],
        box: rectToBox(l.bounds),
        children: [...clipped, mask]
      };
      out.push({
        kind: "group",
        name: `${l.name}（剪贴组）`,
        psLayerId: l.id,
        visible: true,
        opacity: 1,
        blendMode: "PASS_THROUGH",
        effects: [],
        box: rectToBox(l.boundsWithEffects),
        children: [masked, base]
      });
    }
    if (pendingClip.length) flushClipped("剪贴蒙版的底层没有选中，剪贴关系已忽略");
    return out;
  }
  function makeMaskCopy(base) {
    const m = JSON.parse(JSON.stringify(base));
    m.name = `${base.name}（蒙版）`;
    m.isMask = true;
    m.visible = true;
    m.opacity = 1;
    m.blendMode = "NORMAL";
    m.effects = [];
    delete m.stroke;
    if (Array.isArray(m.fills)) {
      m.fills = m.fills.length ? [__spreadProps(__spreadValues({}, m.fills[0]), { opacity: 1, blendMode: "NORMAL" })] : [solid({ r: 0, g: 0, b: 0, a: 1 })];
    }
    if (m.kind === "text") for (const r of m.runs) r.fills = [solid({ r: 0, g: 0, b: 0, a: 1 })];
    return m;
  }
  function convertLayer(l, ctx, topLevel) {
    const reason = rasterReason(l, ctx, topLevel);
    if (reason === "skip") return null;
    if (reason) return rasterize(l, ctx, reason);
    switch (l.kind) {
      case "group":
        return convertGroup(l, ctx);
      case "shape":
        return convertShape(l, ctx);
      case "text":
        return convertText(l, ctx);
      case "solidFill":
      case "gradientFill":
        return convertFillLayer(l, ctx);
      default:
        return rasterize(l, ctx, KIND_NAMES[l.kind] || `${l.kind} 图层`);
    }
  }
  function isEmpty(l) {
    const b = l.boundsWithEffects;
    return !(b.right > b.left && b.bottom > b.top);
  }
  function rasterReason(l, ctx, topLevel) {
    const r = ctx.rules;
    if (l.kind === "adjustment") {
      const why = topLevel ? "顶层的调整图层无法单独转换（它作用于下面的图层）" : r.adjustmentLayer === "skip" ? "调整图层按规则跳过" : "调整图层（所在组已栅格化）";
      if (topLevel || r.adjustmentLayer === "skip") skip(ctx, l, why);
      return "skip";
    }
    if (l.kind === "group" && (!l.children || l.children.length === 0)) {
      skip(ctx, l, "空图层组");
      return "skip";
    }
    if (isEmpty(l)) {
      skip(ctx, l, "图层没有内容");
      return "skip";
    }
    if (KIND_NAMES[l.kind]) return KIND_NAMES[l.kind];
    if (l.kind === "group") {
      if ((l.hasUserMask || l.hasVectorMask) && r.groupMask === "rasterize") return "图层组带蒙版";
      if (r.adjustmentLayer === "rasterizeParent") {
        const adj = l.children.find((c) => c.kind === "adjustment" && (c.visible || r.hiddenLayers === "keep"));
        if (adj) return `组内有调整图层「${adj.name}」`;
      }
      if (r.groupOverlayEffect === "rasterize") {
        const fx = l.effects.find((e) => e.kind === "colorOverlay" || e.kind === "gradientOverlay" || e.kind === "stroke");
        if (fx) return `组上的图层样式：${fx.kind === "colorOverlay" ? "颜色叠加" : fx.kind === "gradientOverlay" ? "渐变叠加" : "描边"}`;
      }
    } else {
      if ((l.hasUserMask || l.hasVectorMask) && r.layerMask === "rasterize") return l.hasUserMask ? "带像素蒙版" : "带矢量蒙版";
      if (l.hasFilterMask) return "带智能滤镜";
    }
    const unsupported = unsupportedEffects(l, r);
    if (unsupported.length && r.unsupportedEffect === "rasterize") return `图层样式：${unsupported.join("、")}`;
    if (l.kind === "text" && l.text) {
      const t = l.text;
      if (r.text.transformed === "rasterize") {
        if (t.warped) return "文字变形";
        if (t.rotatedOrSkewed) return "文字旋转/斜切";
        if (t.orientation === "vertical") return "竖排文字";
      }
    }
    if (l.kind === "shape" && l.shape) {
      if (l.shape.fill && l.shape.fill.kind === "pattern") return "图案填充";
      if (l.shape.stroke && l.shape.stroke.fill.kind === "pattern") return "图案描边";
    }
    if (l.effects.some((e) => e.kind === "stroke" && e.fill.kind === "pattern") && r.unsupportedEffect === "rasterize") {
      return "图案描边样式";
    }
    if (l.kind === "solidFill" || l.kind === "gradientFill") {
      if (!l.fill) return "填充图层读不到内容";
    }
    return null;
  }
  function unsupportedEffects(l, r) {
    return l.effects.filter(
      (e) => e.kind === "bevel" || e.kind === "patternOverlay" || e.kind === "satin" || e.kind === "unknown" || (e.kind === "outerGlow" || e.kind === "innerGlow") && (r.glow === "unsupported" || e.usesGradient)
    ).map((e) => EFFECT_NAMES[e.kind] || e.kind);
  }
  function rasterize(l, ctx, reason) {
    ctx.plan.rasterRequests.push({ layerId: l.id, name: l.name, reason });
    ctx.plan.report.rasterized.push({ layerId: l.id, name: l.name, detail: reason });
    return {
      kind: "image",
      name: l.name,
      psLayerId: l.id,
      visible: l.visible,
      opacity: round(l.opacity, 4),
      blendMode: blend(l, ctx, false),
      effects: [],
      rasterKey: l.id,
      estimatedBox: rectToBox(l.boundsWithEffects)
    };
  }
  function skip(ctx, l, why) {
    ctx.plan.report.skipped.push({ layerId: l.id, name: l.name, detail: why });
  }
  function approx(ctx, l, why) {
    const list2 = ctx.plan.report.approximated;
    if (!list2.some((i) => i.layerId === l.id && i.detail === why)) list2.push({ layerId: l.id, name: l.name, detail: why });
  }
  function blend(l, ctx, container) {
    const b = mapBlend(l.blendMode, ctx.rules, container);
    if (!b.exact) approx(ctx, l, `混合模式「${PS_BLEND_NAMES[l.blendMode] || l.blendMode}」Figma 没有，换成了 ${b.mode}`);
    return b.mode;
  }
  function common(l, ctx, container = false) {
    return {
      name: l.name,
      psLayerId: l.id,
      visible: l.visible,
      opacity: round(l.opacity, 4),
      blendMode: blend(l, ctx, container),
      effects: convertShadows(l, ctx)
    };
  }
  function convertGroup(l, ctx) {
    const children = convertList(l.children || [], ctx);
    if (children.length === 0) {
      skip(ctx, l, "组内没有可转换的图层");
      return null;
    }
    dropUnsupported(l, ctx);
    if (l.effects.some((e) => e.kind === "colorOverlay" || e.kind === "gradientOverlay" || e.kind === "stroke")) {
      approx(ctx, l, "组上的颜色叠加/渐变叠加/描边样式按规则丢弃");
    }
    const u = unionRects(collectBounds(l.children || [], ctx.rules)) || l.boundsWithEffects;
    const spec = __spreadProps(__spreadValues({}, common(l, ctx, true)), {
      kind: ctx.rules.groupAs,
      box: rectToBox(u),
      children
    });
    return spec;
  }
  function dropUnsupported(l, ctx) {
    const names = unsupportedEffects(l, ctx.rules);
    if (names.length && ctx.rules.unsupportedEffect === "drop") approx(ctx, l, `图层样式「${names.join("、")}」按规则丢弃`);
  }
  function convertShadows(l, ctx) {
    const out = [];
    const keepBlend = ctx.rules.shadow.keepBlendMode;
    for (const e of l.effects) {
      if (e.kind === "dropShadow" || e.kind === "innerShadow") {
        const th = e.angle * Math.PI / 180;
        const spreadPx = e.size * e.spread / 100;
        const eff = {
          type: e.kind === "dropShadow" ? "DROP_SHADOW" : "INNER_SHADOW",
          color: { r: round(e.color.r, 4), g: round(e.color.g, 4), b: round(e.color.b, 4), a: round(e.color.a, 4) },
          offset: { x: round(-e.distance * Math.cos(th), 3), y: round(e.distance * Math.sin(th), 3) },
          radius: round(Math.max(0, e.size - spreadPx), 3),
          spread: round(spreadPx, 3),
          visible: true,
          blendMode: keepBlend ? mapBlend(e.blendMode, ctx.rules).mode : "NORMAL"
        };
        if (e.kind === "dropShadow") eff.showShadowBehindNode = e.knocksOut === false;
        out.push(eff);
      } else if ((e.kind === "outerGlow" || e.kind === "innerGlow") && ctx.rules.glow === "shadow" && !e.usesGradient) {
        const spreadPx = e.size * e.spread / 100;
        out.push({
          type: e.kind === "outerGlow" ? "DROP_SHADOW" : "INNER_SHADOW",
          color: { r: round(e.color.r, 4), g: round(e.color.g, 4), b: round(e.color.b, 4), a: round(e.color.a, 4) },
          offset: { x: 0, y: 0 },
          radius: round(Math.max(0, e.size - spreadPx), 3),
          spread: round(spreadPx, 3),
          visible: true,
          blendMode: keepBlend ? mapBlend(e.blendMode, ctx.rules).mode : "NORMAL"
        });
        approx(ctx, l, `${EFFECT_NAMES[e.kind]}近似成了${e.kind === "outerGlow" ? "投影" : "内阴影"}（偏移 0）`);
      }
    }
    return out;
  }
  function buildFills(content, l, box, ctx) {
    const fills = [];
    if (content) {
      const p = fillToPaint(content, box.width, box.height, l.fillOpacity);
      if (p) fills.push(p);
    }
    const go = l.effects.filter((e) => e.kind === "gradientOverlay");
    for (const g of go.reverse()) {
      const b = mapBlend(g.blendMode, ctx.rules);
      if (!b.exact) approx(ctx, l, "渐变叠加的混合模式 Figma 没有");
      fills.push(fillToPaint({ kind: "gradient", gradient: g.gradient }, box.width, box.height, g.opacity, b.mode));
    }
    const co = l.effects.filter((e) => e.kind === "colorOverlay");
    for (const c of co.reverse()) {
      const b = mapBlend(c.blendMode, ctx.rules);
      if (!b.exact) approx(ctx, l, "颜色叠加的混合模式 Figma 没有");
      fills.push(solid(c.color, 1, b.mode));
    }
    return fills;
  }
  var ALIGN_MAP = { inside: "INSIDE", center: "CENTER", outside: "OUTSIDE" };
  function shapeStroke(s, l, box) {
    const p = fillToPaint(s.fill, box.width, box.height, s.opacity * l.fillOpacity);
    if (!p) return void 0;
    const spec = {
      paints: [p],
      weight: round(s.width, 3),
      align: ALIGN_MAP[s.align],
      cap: s.cap === "round" ? "ROUND" : s.cap === "square" ? "SQUARE" : "NONE",
      join: s.join === "round" ? "ROUND" : s.join === "bevel" ? "BEVEL" : "MITER"
    };
    if (s.dash.length) spec.dashPattern = s.dash.map((d) => round(d, 3));
    return spec;
  }
  function styleStroke(e, box, ctx, l) {
    const b = mapBlend(e.blendMode, ctx.rules);
    if (!b.exact) approx(ctx, l, "描边样式的混合模式 Figma 没有");
    const p = fillToPaint(e.fill, box.width, box.height, e.opacity, b.mode);
    if (!p) return void 0;
    return { paints: [p], weight: round(e.size, 3), align: ALIGN_MAP[e.position] };
  }
  function pickStroke(l, own, box, ctx) {
    const fxs = l.effects.filter((e) => e.kind === "stroke");
    if (fxs.length > 1) approx(ctx, l, "多个描边样式只保留了一个");
    const fx = fxs[0] ? styleStroke(fxs[0], box, ctx, l) : void 0;
    if (own && fx) {
      approx(ctx, l, ctx.rules.styleStrokeConflict === "keepShapeStroke" ? "形状描边和描边样式同时存在，只保留了形状描边" : "形状描边和描边样式同时存在，只保留了描边样式");
      return ctx.rules.styleStrokeConflict === "keepShapeStroke" ? own : fx;
    }
    return own || fx;
  }
  function convertShape(l, ctx) {
    const shape = l.shape;
    dropUnsupported(l, ctx);
    const comps = shape.components.filter((c) => c.subpaths.some((s) => s.points.length > 0));
    if (comps.length === 0) {
      skip(ctx, l, "形状没有路径");
      return null;
    }
    const base = common(l, ctx);
    if (comps.length === 1) {
      const prim = detectPrimitive(comps[0], ctx.rules.detectPrimitivesFromPath);
      if (prim) {
        const fills2 = buildFills(shape.fill, l, prim.box, ctx);
        const stroke2 = pickStroke(l, shape.stroke ? shapeStroke(shape.stroke, l, prim.box) : void 0, prim.box, ctx);
        if (prim.type === "rect") {
          return __spreadValues(__spreadProps(__spreadValues({}, base), { kind: "rect", box: prim.box, cornerRadii: prim.radii, fills: fills2 }), stroke2 ? { stroke: stroke2 } : {});
        }
        return __spreadValues(__spreadProps(__spreadValues({}, base), { kind: "ellipse", box: prim.box, fills: fills2 }), stroke2 ? { stroke: stroke2 } : {});
      }
      if (comps[0].origin && comps[0].origin.transformed) approx(ctx, l, "实时形状被旋转/斜切，转成了矢量路径");
    }
    const cb = controlBounds(comps);
    const box = rectToBox(cb);
    const paintBox = rectToBox(l.bounds);
    const fills = buildFills(shape.fill, l, paintBox, ctx);
    const stroke = pickStroke(l, shape.stroke ? shapeStroke(shape.stroke, l, paintBox) : void 0, paintBox, ctx);
    if (comps.length === 1 || comps.every((c, i) => i === 0 || c.op === "add")) {
      const v = vectorOf(comps, l.name, l.id, cb.left, cb.top, box);
      return __spreadValues(__spreadProps(__spreadValues(__spreadValues({}, base), v), { fills }), stroke ? { stroke } : {});
    }
    let acc = __spreadValues(__spreadValues({}, vectorOf([comps[0]], `${l.name} 路径1`, l.id, cb.left, cb.top, box)), emptyStyle(l));
    for (let i = 1; i < comps.length; i++) {
      const c = comps[i];
      const v = __spreadValues(__spreadValues({}, vectorOf([c], `${l.name} 路径${i + 1}`, l.id, cb.left, cb.top, box)), emptyStyle(l));
      const op = c.op === "subtract" ? "SUBTRACT" : c.op === "intersect" ? "INTERSECT" : c.op === "xor" ? "EXCLUDE" : "UNION";
      if (acc.kind === "boolean" && acc.operation === op && op !== "SUBTRACT") {
        acc.children.push(v);
      } else {
        acc = __spreadProps(__spreadValues({}, emptyStyle(l)), { kind: "boolean", name: `${l.name} ${op}`, operation: op, children: [acc, v], fills: [] });
      }
    }
    const result = acc;
    return __spreadValues(__spreadProps(__spreadValues(__spreadValues({}, result), base), { kind: "boolean", fills }), stroke ? { stroke } : {});
  }
  function emptyStyle(l) {
    return { psLayerId: l.id, visible: true, opacity: 1, blendMode: "NORMAL", effects: [], fills: [solid({ r: 0, g: 0, b: 0, a: 1 })] };
  }
  function vectorOf(comps, name, id, ox, oy, box) {
    return {
      kind: "vector",
      name,
      psLayerId: id,
      origin: { x: round(ox, 3), y: round(oy, 3) },
      paths: comps.flatMap(
        (c) => c.subpaths.filter((s) => s.points.length > 0).map((s) => ({ windingRule: "NONZERO", data: subpathToSvg(s, ox, oy) }))
      ),
      box
    };
  }
  function convertFillLayer(l, ctx) {
    dropUnsupported(l, ctx);
    const box = rectToBox(l.bounds);
    const fills = buildFills(l.fill || null, l, box, ctx);
    const stroke = pickStroke(l, void 0, box, ctx);
    return __spreadValues(__spreadProps(__spreadValues({}, common(l, ctx)), { kind: "rect", box, cornerRadii: [0, 0, 0, 0], fills }), stroke ? { stroke } : {});
  }
  var TEXT_ALIGN = { left: "LEFT", center: "CENTER", right: "RIGHT", justify: "JUSTIFIED" };
  function convertText(l, ctx) {
    var _a, _b, _c;
    const t = l.text;
    const r = ctx.rules;
    dropUnsupported(l, ctx);
    if (t.content.length === 0) {
      skip(ctx, l, "空文字");
      return null;
    }
    if (t.rotatedOrSkewed || t.warped || t.orientation === "vertical") {
      approx(ctx, l, "文字的旋转/变形/竖排按规则忽略，按横排文字转换");
    }
    const align = (_b = (_a = t.paragraphs[0]) == null ? void 0 : _a.align) != null ? _b : "left";
    if (t.paragraphs.some((p) => p.align !== align)) approx(ctx, l, "各段对齐方式不同，Figma 只能用一种，取第一段的");
    const nodeBox = rectToBox(t.box || l.bounds);
    const overlays = buildFills(null, l, nodeBox, ctx);
    const runs = t.runs.map((run) => {
      if (run.fauxBold || run.fauxItalic) approx(ctx, l, "仿粗体/仿斜体 Figma 没有");
      if (Math.abs(run.horizontalScale - 1) > 1e-3 || Math.abs(run.verticalScale - 1) > 1e-3) approx(ctx, l, "文字水平/垂直缩放 Figma 没有");
      if (Math.abs(run.baselineShiftPx) > 0.01) approx(ctx, l, "基线偏移 Figma 没有");
      if (run.underline && run.strikethrough) approx(ctx, l, "下划线和删除线同时存在，只保留下划线");
      let lineHeight;
      if (run.leadingPx !== null) lineHeight = { unit: "PIXELS", value: round(run.leadingPx, 3) };
      else if (r.text.autoLeading === "percent") lineHeight = { unit: "PERCENT", value: round(run.autoLeadingPct * 100, 3) };
      else lineHeight = { unit: "AUTO" };
      return {
        start: run.start,
        end: run.end,
        font: { family: run.fontFamily, style: run.fontStyle, postScriptName: run.fontPostScriptName },
        fontSize: round(run.sizePx, 3),
        fills: [solid(run.color, l.fillOpacity), ...overlays],
        letterSpacing: { unit: "PERCENT", value: round(run.tracking / 10, 3) },
        lineHeight,
        textDecoration: run.underline ? "UNDERLINE" : run.strikethrough ? "STRIKETHROUGH" : "NONE",
        textCase: run.caps === "all" ? "UPPER" : run.caps === "small" ? "SMALL_CAPS" : "ORIGINAL"
      };
    });
    const first = t.runs[0];
    const firstLineHeight = first.leadingPx !== null ? first.leadingPx : first.sizePx * (r.text.autoLeading === "percent" ? first.autoLeadingPct : 1.2);
    const ratio = (_c = r.text.baselineRatioByFamily[first.fontFamily]) != null ? _c : r.text.baselineRatio;
    const spec = __spreadProps(__spreadValues({}, common(l, ctx)), {
      kind: "text",
      characters: t.content,
      runs,
      align: TEXT_ALIGN[align],
      layout: t.mode === "box" && t.box ? { mode: "box", box: rectToBox(t.box), resize: r.text.boxResize === "fixed" ? "NONE" : "HEIGHT" } : {
        mode: "point",
        anchorX: round(t.anchor.x, 3),
        baselineY: round(t.anchor.y, 3),
        anchorFrac: align === "center" ? 0.5 : align === "right" ? 1 : 0,
        firstFontSize: round(first.sizePx, 3),
        firstLineHeight: round(firstLineHeight, 3),
        baselineRatio: ratio
      }
    });
    const stroke = pickStroke(l, void 0, nodeBox, ctx);
    if (stroke) spec.stroke = stroke;
    return spec;
  }

  // src/convert/rules.ts
  var DEFAULT_RULES = {
    rootContainer: "selection",
    groupAs: "group",
    hiddenLayers: "keep",
    detectPrimitivesFromPath: true,
    clippingMask: "mask",
    layerMask: "rasterize",
    groupMask: "rasterize",
    adjustmentLayer: "rasterizeParent",
    unsupportedEffect: "rasterize",
    glow: "shadow",
    styleStrokeConflict: "keepShapeStroke",
    groupOverlayEffect: "rasterize",
    unsupportedBlendMode: "nearest",
    shadow: { keepBlendMode: true },
    text: {
      transformed: "rasterize",
      autoLeading: "percent",
      boxResize: "height",
      baselineRatio: 0.36,
      baselineRatioByFamily: {
        Inter: 0.363,
        Roboto: 0.342,
        Arial: 0.347,
        "Helvetica Neue": 0.36,
        "PingFang SC": 0.4,
        "Microsoft YaHei": 0.398,
        "Source Han Sans CN": 0.436,
        "Source Han Sans SC": 0.436,
        "Noto Sans SC": 0.436,
        "Noto Sans CJK SC": 0.436
      },
      fontMap: {},
      fallbackFont: { family: "Inter", style: "Regular" }
    }
  };
  function mergeRules(partial, base = DEFAULT_RULES) {
    return deepMerge(base, partial);
  }
  function deepMerge(base, over) {
    if (over === void 0 || over === null) return clone(base);
    if (typeof base !== "object" || base === null || Array.isArray(base)) return clone(over);
    if (typeof over !== "object" || Array.isArray(over)) return clone(base);
    const out = {};
    for (const k of Object.keys(base)) out[k] = k in over ? deepMerge(base[k], over[k]) : clone(base[k]);
    for (const k of Object.keys(over)) if (!(k in base)) out[k] = clone(over[k]);
    return out;
  }
  function clone(v) {
    return v === void 0 ? v : JSON.parse(JSON.stringify(v));
  }

  // src/convert/fonts.ts
  var norm = (s) => s.toLowerCase().replace(/[\s_\-]/g, "");
  var WEIGHTS = [
    [/hairline|thin/i, 100],
    [/extra\s*light|ultra\s*light/i, 200],
    [/light/i, 300],
    [/semi\s*bold|demi\s*bold/i, 600],
    [/extra\s*bold|ultra\s*bold|heavy/i, 800],
    [/black/i, 900],
    [/bold/i, 700],
    [/medium/i, 500]
  ];
  function styleWeight(style) {
    for (const [re, w] of WEIGHTS) if (re.test(style)) return w;
    return 400;
  }
  var isItalic = (s) => /italic|oblique/i.test(s);
  function normStyle(s) {
    const n = norm(s);
    return n === "normal" || n === "roman" || n === "book" || n === "plain" ? "regular" : n;
  }
  function closestStyle(fonts, style) {
    if (fonts.length === 0) return null;
    const w = styleWeight(style);
    const it = isItalic(style);
    let best = null;
    let bestScore = Infinity;
    for (const f of fonts) {
      const score = Math.abs(styleWeight(f.style) - w) + (isItalic(f.style) === it ? 0 : 1e3);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }
  function matchFont(want, available, rules) {
    const mapped = rules.text.fontMap[want.postScriptName];
    if (mapped) {
      const ok = available.some((f) => f.family === mapped.family && f.style === mapped.style);
      if (ok) return { font: mapped, exact: true, how: "规则 fontMap" };
    }
    const exact = available.find((f) => f.family === want.family && f.style === want.style);
    if (exact) return { font: exact, exact: true, how: "字体族+样式" };
    const famN = norm(want.family);
    const styleN = normStyle(want.style);
    const fuzzy = available.find((f) => norm(f.family) === famN && normStyle(f.style) === styleN);
    if (fuzzy) return { font: fuzzy, exact: true, how: "忽略大小写空格" };
    if (want.postScriptName) {
      const [psFam, psStyle = "Regular"] = want.postScriptName.split("-");
      const pf = norm(psFam);
      const ps = normStyle(psStyle);
      const byPs = available.find((f) => norm(f.family) === pf && normStyle(f.style) === ps);
      if (byPs) return { font: byPs, exact: true, how: "PostScript 名" };
      const famByPs = available.filter((f) => norm(f.family) === pf);
      const c2 = closestStyle(famByPs, psStyle);
      if (c2) return { font: c2, exact: false, how: "同族最接近的字重" };
    }
    const sameFamily = available.filter((f) => norm(f.family) === famN);
    const c = closestStyle(sameFamily, want.style);
    if (c) return { font: c, exact: false, how: "同族最接近的字重" };
    const fb = rules.text.fallbackFont;
    const fbFamily = available.filter((f) => f.family === fb.family);
    const fbc = closestStyle(fbFamily, want.style);
    if (fbc) return { font: fbc, exact: false, how: "回退字体" };
    return { font: fb, exact: false, how: "回退字体" };
  }

  // src/apply.ts
  function safe(f) {
    try {
      f();
    } catch (e) {
    }
  }
  var fontKey = (f) => `${f.family}\0${f.style}\0${f.postScriptName}`;
  async function applyPlan(plan, rasters, rules, at) {
    const report = JSON.parse(JSON.stringify(plan.report));
    const ctx = { rules, report, rasters, imageHashes: /* @__PURE__ */ new Map(), fonts: /* @__PURE__ */ new Map(), count: 0 };
    await loadFonts(plan.nodes, ctx);
    const box = plan.root.box;
    const root = figma.createFrame();
    root.name = plan.root.name;
    root.fills = [];
    root.clipsContent = false;
    root.resize(Math.max(1, box.width), Math.max(1, box.height));
    const c = at || { x: figma.viewport.center.x - box.width / 2, y: figma.viewport.center.y - box.height / 2 };
    root.x = Math.round(c.x);
    root.y = Math.round(c.y);
    figma.currentPage.appendChild(root);
    safe(() => root.setPluginData("ps2figma", JSON.stringify({ doc: plan.docName, at: Date.now() })));
    const origin = { x: box.x, y: box.y };
    for (const spec of plan.nodes.slice().reverse()) {
      await build(spec, root, origin, ctx);
    }
    safe(() => {
      figma.currentPage.selection = [root];
      figma.viewport.scrollAndZoomIntoView([root]);
    });
    return { root, created: ctx.count, report };
  }
  function collectTextSpecs(nodes, out = []) {
    for (const n of nodes) {
      if (n.kind === "text") out.push(n);
      if ("children" in n) collectTextSpecs(n.children, out);
    }
    return out;
  }
  async function loadFonts(nodes, ctx) {
    const texts = collectTextSpecs(nodes);
    if (texts.length === 0) return;
    const available = (await figma.listAvailableFontsAsync()).map((f) => f.fontName);
    const seen = /* @__PURE__ */ new Set();
    for (const t of texts) {
      for (const r of t.runs) {
        const key = fontKey(r.font);
        if (seen.has(key)) continue;
        seen.add(key);
        const m = matchFont(r.font, available, ctx.rules);
        let font = m.font;
        try {
          await figma.loadFontAsync(font);
        } catch (e) {
          font = { family: "Inter", style: "Regular" };
          await figma.loadFontAsync(font);
        }
        ctx.fonts.set(key, font);
        if (!m.exact || font !== m.font) {
          const wanted = `${r.font.family} ${r.font.style}${r.font.postScriptName ? `（${r.font.postScriptName}）` : ""}`;
          if (!ctx.report.missingFonts.some((x) => x.wanted === wanted)) {
            ctx.report.missingFonts.push({ wanted, used: `${font.family} ${font.style}` });
          }
        }
      }
    }
  }
  function toPaint(p) {
    if (p.type === "SOLID") return { type: "SOLID", color: p.color, opacity: p.opacity, blendMode: p.blendMode };
    return {
      type: p.type,
      gradientStops: p.gradientStops,
      gradientTransform: p.gradientTransform,
      opacity: p.opacity,
      blendMode: p.blendMode
    };
  }
  function toEffect(e) {
    if (e.type === "DROP_SHADOW") {
      return {
        type: "DROP_SHADOW",
        color: e.color,
        offset: e.offset,
        radius: e.radius,
        spread: e.spread,
        visible: true,
        blendMode: e.blendMode,
        showShadowBehindNode: !!e.showShadowBehindNode
      };
    }
    return {
      type: "INNER_SHADOW",
      color: e.color,
      offset: e.offset,
      radius: e.radius,
      spread: e.spread,
      visible: true,
      blendMode: e.blendMode
    };
  }
  function setCommon(node, spec, ctx) {
    node.name = spec.name;
    node.visible = spec.visible;
    node.opacity = spec.opacity;
    try {
      node.blendMode = spec.blendMode;
    } catch (e) {
    }
    if (spec.effects.length) node.effects = spec.effects.map(toEffect);
    safe(() => node.setPluginData("psLayerId", String(spec.psLayerId)));
    ctx.count++;
  }
  function setStroke(node, s) {
    if (!s) {
      if (node.strokes.length) node.strokes = [];
      return;
    }
    node.strokes = s.paints.map(toPaint);
    node.strokeWeight = s.weight;
    node.strokeAlign = s.align;
    const g = node;
    try {
      if (s.join) g.strokeJoin = s.join;
      if (s.cap && "strokeCap" in g) g.strokeCap = s.cap;
      if (s.dashPattern) g.dashPattern = s.dashPattern;
    } catch (e) {
    }
  }
  function place(node, x, y, w, h, origin) {
    node.resize(Math.max(0.01, w), Math.max(0.01, h));
    node.x = x - origin.x;
    node.y = y - origin.y;
  }
  async function build(spec, container, origin, ctx) {
    let node = null;
    switch (spec.kind) {
      case "rect": {
        const r = figma.createRectangle();
        container.appendChild(r);
        place(r, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
        const [tl, tr, br, bl] = spec.cornerRadii;
        if (tl === tr && tr === br && br === bl) r.cornerRadius = tl;
        else {
          r.topLeftRadius = tl;
          r.topRightRadius = tr;
          r.bottomRightRadius = br;
          r.bottomLeftRadius = bl;
        }
        r.fills = spec.fills.map(toPaint);
        setStroke(r, spec.stroke);
        setCommon(r, spec, ctx);
        node = r;
        break;
      }
      case "ellipse": {
        const e = figma.createEllipse();
        container.appendChild(e);
        place(e, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
        e.fills = spec.fills.map(toPaint);
        setStroke(e, spec.stroke);
        setCommon(e, spec, ctx);
        node = e;
        break;
      }
      case "vector":
        node = buildVector(spec, container, origin, ctx);
        break;
      case "boolean":
        node = await buildBoolean(spec, container, origin, ctx);
        break;
      case "text":
        node = buildText(spec, container, origin, ctx);
        break;
      case "image":
        node = buildImage(spec, container, origin, ctx);
        break;
      case "group":
      case "frame":
        node = await buildGroup(spec, container, origin, ctx);
        break;
    }
    if (node && spec.isMask && "isMask" in node) {
      node.isMask = true;
    }
    return node;
  }
  function buildVector(spec, container, origin, ctx) {
    const v = figma.createVector();
    container.appendChild(v);
    v.x = 0;
    v.y = 0;
    v.vectorPaths = spec.paths;
    const dx = v.x;
    const dy = v.y;
    v.x = spec.origin.x - origin.x + dx;
    v.y = spec.origin.y - origin.y + dy;
    v.fills = spec.fills.map(toPaint);
    setStroke(v, spec.stroke);
    setCommon(v, spec, ctx);
    return v;
  }
  async function buildBoolean(spec, container, origin, ctx) {
    const kids = [];
    for (const c of spec.children) {
      const n = await build(c, container, origin, ctx);
      if (n) kids.push(n);
    }
    if (kids.length === 0) return null;
    const fn = { UNION: figma.union, SUBTRACT: figma.subtract, INTERSECT: figma.intersect, EXCLUDE: figma.exclude }[spec.operation];
    const b = fn.call(figma, kids, container);
    b.fills = spec.fills.map(toPaint);
    setStroke(b, spec.stroke);
    setCommon(b, spec, ctx);
    return b;
  }
  function buildText(spec, container, origin, ctx) {
    const t = figma.createText();
    container.appendChild(t);
    const first = ctx.fonts.get(fontKey(spec.runs[0].font)) || { family: "Inter", style: "Regular" };
    t.fontName = first;
    t.characters = spec.characters;
    const len = spec.characters.length;
    for (const r of spec.runs) {
      const s = Math.max(0, Math.min(len, r.start));
      const e = Math.max(s, Math.min(len, r.end));
      if (e <= s) continue;
      const font = ctx.fonts.get(fontKey(r.font)) || first;
      const tryDo = (f) => {
        try {
          f();
        } catch (err) {
        }
      };
      tryDo(() => t.setRangeFontName(s, e, font));
      tryDo(() => t.setRangeFontSize(s, e, Math.max(1, r.fontSize)));
      tryDo(() => t.setRangeFills(s, e, r.fills.map(toPaint)));
      tryDo(() => t.setRangeLetterSpacing(s, e, r.letterSpacing));
      tryDo(() => t.setRangeLineHeight(s, e, r.lineHeight));
      tryDo(() => t.setRangeTextDecoration(s, e, r.textDecoration));
      tryDo(() => t.setRangeTextCase(s, e, r.textCase));
    }
    t.textAlignHorizontal = spec.align;
    setStroke(t, spec.stroke);
    setCommon(t, spec, ctx);
    const L = spec.layout;
    if (L.mode === "point") {
      t.textAutoResize = "WIDTH_AND_HEIGHT";
      const baselineOffset = L.firstLineHeight / 2 + L.baselineRatio * L.firstFontSize;
      t.x = L.anchorX - t.width * L.anchorFrac - origin.x;
      t.y = L.baselineY - baselineOffset - origin.y;
    } else {
      t.textAutoResize = "NONE";
      t.resize(Math.max(1, L.box.width), Math.max(1, L.box.height));
      if (L.resize === "HEIGHT") t.textAutoResize = "HEIGHT";
      t.x = L.box.x - origin.x;
      t.y = L.box.y - origin.y;
    }
    return t;
  }
  function buildImage(spec, container, origin, ctx) {
    const r = figma.createRectangle();
    container.appendChild(r);
    const ras = ctx.rasters.get(spec.rasterKey);
    if (ras) {
      let hash = ctx.imageHashes.get(spec.rasterKey);
      if (!hash) {
        hash = figma.createImage(ras.bytes).hash;
        ctx.imageHashes.set(spec.rasterKey, hash);
      }
      const b = ras.bounds;
      place(r, b.left, b.top, b.right - b.left, b.bottom - b.top, origin);
      r.fills = [{ type: "IMAGE", scaleMode: "FILL", imageHash: hash }];
    } else {
      const b = spec.estimatedBox;
      place(r, b.x, b.y, b.width, b.height, origin);
      r.fills = [{ type: "SOLID", color: { r: 0.9, g: 0.9, b: 0.9 }, opacity: 0.6 }];
      r.strokes = [{ type: "SOLID", color: { r: 1, g: 0.2, b: 0.2 } }];
      r.dashPattern = [4, 4];
      if (!ctx.report.skipped.some((s) => s.layerId === spec.psLayerId)) {
        ctx.report.skipped.push({ layerId: spec.psLayerId, name: spec.name, detail: "PS 没有返回这一层的图片，放了占位框" });
      }
    }
    setCommon(r, spec, ctx);
    if (!ras) r.name = `[缺图] ${spec.name}`;
    return r;
  }
  async function buildGroup(spec, container, origin, ctx) {
    if (spec.kind === "frame") {
      const f = figma.createFrame();
      container.appendChild(f);
      place(f, spec.box.x, spec.box.y, spec.box.width, spec.box.height, origin);
      f.fills = [];
      f.clipsContent = false;
      const inner = { x: spec.box.x, y: spec.box.y };
      for (const c of spec.children.slice().reverse()) await build(c, f, inner, ctx);
      setCommon(f, spec, ctx);
      return f;
    }
    const kids = [];
    for (const c of spec.children.slice().reverse()) {
      const n = await build(c, container, origin, ctx);
      if (n) kids.push(n);
    }
    if (kids.length === 0) return null;
    const g = figma.group(kids, container);
    setCommon(g, spec, ctx);
    return g;
  }

  // src/code.ts
  var RULES_KEY = "ps2figma.rules";
  var PORT_KEY = "ps2figma.port";
  var DEFAULT_PORT = 7820;
  figma.showUI(__html__, { width: 380, height: 560, themeColors: true });
  var pending = /* @__PURE__ */ new Map();
  async function loadRules() {
    const partial = await figma.clientStorage.getAsync(RULES_KEY) || {};
    return { partial, rules: mergeRules(partial) };
  }
  function post(msg) {
    figma.ui.postMessage(msg);
  }
  figma.ui.onmessage = async (msg) => {
    try {
      switch (msg.type) {
        case "init": {
          const { partial } = await loadRules();
          const port = await figma.clientStorage.getAsync(PORT_KEY) || DEFAULT_PORT;
          post({ type: "settings", partialRules: partial, defaultRules: DEFAULT_RULES, port });
          break;
        }
        case "saveRules": {
          let parsed;
          try {
            parsed = msg.text.trim() ? JSON.parse(msg.text) : {};
          } catch (e) {
            post({ type: "rulesSaved", ok: false, error: "JSON 格式不对：" + e.message });
            return;
          }
          await figma.clientStorage.setAsync(RULES_KEY, parsed);
          post({ type: "rulesSaved", ok: true });
          break;
        }
        case "savePort": {
          await figma.clientStorage.setAsync(PORT_KEY, Number(msg.port) || DEFAULT_PORT);
          break;
        }
        case "convert": {
          const env = msg.envelope;
          const { rules } = await loadRules();
          const doc = normalizeEnvelope(env);
          const plan = convertDocument(doc, rules);
          pending.set(msg.syncId, { plan, rules });
          post({
            type: "plan",
            syncId: msg.syncId,
            docName: plan.docName,
            rasterRequests: plan.rasterRequests
          });
          break;
        }
        case "rasters": {
          const p = pending.get(msg.syncId);
          if (!p) throw new Error("找不到这次同步的转换结果（可能插件被重开过），请在 PS 里重新同步");
          pending.delete(msg.syncId);
          const rasters = /* @__PURE__ */ new Map();
          for (const img of msg.images || []) rasters.set(Number(img.layerId), { bytes: img.bytes, bounds: img.bounds });
          const { root, created, report } = await applyPlan(p.plan, rasters, p.rules);
          for (const e of msg.errors || []) {
            report.warnings.push(`PS 导出图层 ${e.layerId} 失败：${e.message}`);
          }
          post({ type: "done", syncId: msg.syncId, report, created, rootName: root.name });
          figma.notify(`已从 PS 同步 ${created} 个节点` + (report.rasterized.length ? `，其中 ${report.rasterized.length} 个栅格化` : ""));
          break;
        }
        case "notify":
          figma.notify(String(msg.text));
          break;
      }
    } catch (e) {
      const message = e.message || String(e);
      post({ type: "error", syncId: msg && msg.syncId, message });
      figma.notify("PS 同步出错：" + message, { error: true });
    }
  };
})();
