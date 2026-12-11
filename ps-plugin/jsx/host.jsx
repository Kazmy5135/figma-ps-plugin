// PS → Figma：Photoshop 端脚本（ExtendScript，ES3）。
// 由 CEP 面板通过 evalScript 调用：
//   PS2F.extract()            → 选中图层的原始描述符（JSON 字符串，batchPlay 写法）
//   PS2F.rasterize(reqJson)   → 把指定图层单独导出成 PNG（含图层样式），返回文件路径和边界
// 只读当前文档；导出栅格图时会临时新建一个文档，用完不保存关闭，并恢复原来的图层选择。

var PS2F = (function () {
    function cTID(s) { return charIDToTypeID(s); }
    function sTID(s) { return stringIDToTypeID(s); }

    function idName(id) {
        var s = '';
        try { s = typeIDToStringID(id); } catch (e) {}
        if (!s) { try { s = typeIDToCharID(id); } catch (e2) {} }
        return s || ('#' + id);
    }

    // ---------------- JSON ----------------
    function q(s) {
        return '"' + String(s).replace(/[\\"\u0000-\u001f\u2028\u2029]/g, function (c) {
            switch (c) {
                case '"': return '\\"';
                case '\\': return '\\\\';
                case '\n': return '\\n';
                case '\r': return '\\r';
                case '\t': return '\\t';
            }
            var h = c.charCodeAt(0).toString(16);
            return '\\u' + ('0000' + h).slice(-4);
        }) + '"';
    }
    function toJSON(v) {
        if (v === null || v === undefined) return 'null';
        var t = typeof v;
        if (t === 'number') return isFinite(v) ? String(v) : 'null';
        if (t === 'boolean') return v ? 'true' : 'false';
        if (t === 'string') return q(v);
        var parts = [], i;
        if (v instanceof Array) {
            for (i = 0; i < v.length; i++) parts.push(toJSON(v[i]));
            return '[' + parts.join(',') + ']';
        }
        for (var k in v) {
            if (v.hasOwnProperty(k) && v[k] !== undefined) parts.push(q(k) + ':' + toJSON(v[k]));
        }
        return '{' + parts.join(',') + '}';
    }

    // ---------------- 描述符 → batchPlay 写法的对象 ----------------
    function readVal(c, k, t, depth) {
        if (depth > 30) return undefined;
        if (t === DescValueType.BOOLEANTYPE) return c.getBoolean(k);
        if (t === DescValueType.INTEGERTYPE) return c.getInteger(k);
        if (t === DescValueType.LARGEINTEGERTYPE) return c.getLargeInteger(k);
        if (t === DescValueType.DOUBLETYPE) return c.getDouble(k);
        if (t === DescValueType.UNITDOUBLE) return { _unit: idName(c.getUnitDoubleType(k)), _value: c.getUnitDoubleValue(k) };
        if (t === DescValueType.STRINGTYPE) return c.getString(k);
        if (t === DescValueType.ENUMERATEDTYPE) return { _enum: idName(c.getEnumerationType(k)), _value: idName(c.getEnumerationValue(k)) };
        if (t === DescValueType.OBJECTTYPE) {
            var o = readDesc(c.getObjectValue(k), depth + 1);
            o._obj = idName(c.getObjectType(k));
            return o;
        }
        if (t === DescValueType.LISTTYPE) return readList(c.getList(k), depth + 1);
        if (t === DescValueType.CLASSTYPE) return { _class: idName(c.getClass(k)) };
        if (t === DescValueType.ALIASTYPE) { try { return { _path: c.getPath(k).fsName }; } catch (e) { return null; } }
        if (t === DescValueType.REFERENCETYPE) return { _ref: true };
        return undefined; // RAWTYPE 等跳过
    }
    function readDesc(d, depth) {
        var o = {};
        for (var i = 0; i < d.count; i++) {
            var k = d.getKey(i), v;
            try { v = readVal(d, k, d.getType(k), depth || 0); } catch (e) { v = undefined; }
            if (v !== undefined) o[idName(k)] = v;
        }
        return o;
    }
    function readList(l, depth) {
        var a = [];
        for (var i = 0; i < l.count; i++) {
            var v;
            try { v = readVal(l, i, l.getType(i), depth); } catch (e) { v = null; }
            a.push(v === undefined ? null : v);
        }
        return a;
    }

    // ---------------- 文档、图层 ----------------
    function docRef() {
        var r = new ActionReference();
        r.putEnumerated(cTID('Dcmn'), cTID('Ordn'), cTID('Trgt'));
        return r;
    }
    function hasBackground() {
        try { app.activeDocument.backgroundLayer; return true; } catch (e) { return false; }
    }
    function layerPropByIndex(i, prop) {
        var r = new ActionReference();
        r.putProperty(cTID('Prpr'), sTID(prop));
        r.putIndex(cTID('Lyr '), i);
        return executeActionGet(r);
    }
    function idByIndex(i) {
        return layerPropByIndex(i, 'layerID').getInteger(sTID('layerID'));
    }

    function selectedIds() {
        var dd = executeActionGet(docRef());
        var ids = [], l, i;
        if (dd.hasKey(sTID('targetLayersIDs'))) {
            l = dd.getList(sTID('targetLayersIDs'));
            for (i = 0; i < l.count; i++) ids.push(l.getReference(i).getIdentifier());
        } else if (dd.hasKey(sTID('targetLayers'))) {
            var bg = hasBackground();
            l = dd.getList(sTID('targetLayers'));
            for (i = 0; i < l.count; i++) {
                var idx = l.getReference(i).getIndex();
                ids.push(idByIndex(bg ? idx : idx + 1));
            }
        } else {
            try { ids.push(app.activeDocument.activeLayer.id); } catch (e) {}
        }
        return ids;
    }

    function selectIds(ids) {
        if (!ids || !ids.length) return;
        var r = new ActionReference();
        for (var i = 0; i < ids.length; i++) r.putIdentifier(cTID('Lyr '), ids[i]);
        var d = new ActionDescriptor();
        d.putReference(cTID('null'), r);
        d.putBoolean(cTID('MkVs'), false);
        executeAction(cTID('slct'), d, DialogModes.NO);
    }

    /** 整个文档的图层树（只含 id），顶层在前 */
    function layerTree() {
        var dd = executeActionGet(docRef());
        var count = dd.getInteger(sTID('numberOfLayers'));
        var start = hasBackground() ? 0 : 1;
        var root = { children: [] }, stack = [root];
        for (var i = count; i >= start; i--) {
            var sec = 'layerSectionContent';
            try { sec = idName(layerPropByIndex(i, 'layerSection').getEnumerationValue(sTID('layerSection'))); } catch (e) {}
            var cur = stack[stack.length - 1];
            if (sec === 'layerSectionEnd') {
                if (stack.length > 1) stack.pop();
                continue;
            }
            var node = { id: idByIndex(i) };
            cur.children.push(node);
            if (sec === 'layerSectionStart') {
                node.children = [];
                stack.push(node);
            }
        }
        return root.children;
    }

    function pickSelected(nodes, sel, out) {
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (sel['_' + n.id]) out.push(n);
            else if (n.children) pickSelected(n.children, sel, out);
        }
        return out;
    }

    function layerDesc(id) {
        var r = new ActionReference();
        r.putIdentifier(cTID('Lyr '), id);
        return readDesc(executeActionGet(r), 0);
    }
    function vectorMaskPath(id) {
        try {
            var r = new ActionReference();
            r.putEnumerated(cTID('Path'), cTID('Path'), sTID('vectorMask'));
            r.putIdentifier(cTID('Lyr '), id);
            return readDesc(executeActionGet(r), 0);
        } catch (e) { return null; }
    }

    function collect(nodes, layers) {
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            var d = layerDesc(n.id);
            var entry = { desc: d };
            if (d.layerKind === 4 || d.hasVectorMask === true) entry.path = vectorMaskPath(n.id);
            layers[String(n.id)] = entry;
            if (n.children) collect(n.children, layers);
        }
    }

    function docInfo() {
        var doc = app.activeDocument;
        var dd = executeActionGet(docRef());
        var info = {
            id: dd.getInteger(sTID('documentID')),
            name: doc.name,
            width: doc.width.as('px'),
            height: doc.height.as('px'),
            resolution: doc.resolution,
            mode: String(doc.mode).replace('DocumentMode.', ''),
            bitsPerChannel: Number(String(doc.bitsPerChannel).replace(/\D/g, '')) || 8
        };
        try { info.profile = doc.colorProfileName; } catch (e) {}
        try {
            if (dd.hasKey(sTID('globalAngle'))) info.globalAngle = dd.getUnitDoubleValue(sTID('globalAngle'));
        } catch (e2) {}
        return info;
    }

    function extract() {
        try {
            if (!app.documents.length) return toJSON({ error: '没有打开的文档' });
            var oldRuler = app.preferences.rulerUnits;
            app.preferences.rulerUnits = Units.PIXELS;
            try {
                var ids = selectedIds();
                if (!ids.length) return toJSON({ error: '请先在图层面板里选中要同步的图层或组' });
                var sel = {};
                for (var i = 0; i < ids.length; i++) sel['_' + ids[i]] = true;
                var tree = pickSelected(layerTree(), sel, []);
                if (!tree.length) return toJSON({ error: '没找到选中的图层' });
                var layers = {};
                collect(tree, layers);
                return toJSON({
                    format: 'ps2figma/raw-v1',
                    app: { name: 'Photoshop', version: app.version },
                    document: docInfo(),
                    tree: tree,
                    layers: layers
                });
            } finally {
                app.preferences.rulerUnits = oldRuler;
            }
        } catch (e) {
            return toJSON({ error: '读取图层失败：' + e + (e.line ? '（行 ' + e.line + '）' : '') });
        }
    }

    // ---------------- 栅格导出 ----------------
    function findDoc(docId, docName) {
        var byName = [], i, d;
        for (i = 0; i < app.documents.length; i++) {
            d = app.documents[i];
            try { if (d.id === docId) return d; } catch (e) {}
            if (d.name === docName) byName.push(d);
        }
        return byName.length === 1 ? byName[0] : null;
    }

    function activeLayerAM() {
        var r = new ActionReference();
        r.putEnumerated(cTID('Lyr '), cTID('Ordn'), cTID('Trgt'));
        return executeActionGet(r);
    }

    function rectOf(d, key) {
        var b = d.getObjectValue(sTID(key));
        return {
            left: b.getUnitDoubleValue(sTID('left')),
            top: b.getUnitDoubleValue(sTID('top')),
            right: b.getUnitDoubleValue(sTID('right')),
            bottom: b.getUnitDoubleValue(sTID('bottom'))
        };
    }

    function releaseClipping() {
        var d = new ActionDescriptor();
        var r = new ActionReference();
        r.putEnumerated(cTID('Lyr '), cTID('Ordn'), cTID('Trgt'));
        d.putReference(cTID('null'), r);
        executeAction(cTID('Ungr'), d, DialogModes.NO);
    }

    // 裁掉四周的透明像素（组里有调整图层时 PS 给的边界是整张画布），同时修正 b。
    // 先裁左上、量出画布少了多少，就是左上偏移；再裁右下。
    function trimTransparent(doc, b) {
        try {
            var w0 = doc.width.as('px'), h0 = doc.height.as('px');
            doc.trim(TrimType.TRANSPARENT, true, true, false, false);
            var w1 = doc.width.as('px'), h1 = doc.height.as('px');
            b.left += w0 - w1;
            b.top += h0 - h1;
            doc.trim(TrimType.TRANSPARENT, false, false, true, true);
            b.right = b.left + doc.width.as('px');
            b.bottom = b.top + doc.height.as('px');
        } catch (e) {} // 全透明时 PS 会报错，保持原样
    }

    function exportLayer(src, id, folder) {
        app.activeDocument = src;
        selectIds([id]);
        var layer = src.activeLayer;
        var tmp;
        try {
            tmp = app.documents.add(src.width, src.height, src.resolution, 'ps2figma_tmp', NewDocumentMode.RGB,
                DocumentFill.TRANSPARENT, 1, BitsPerChannelType.EIGHT, 'sRGB IEC61966-2.1');
        } catch (e) {
            tmp = app.documents.add(src.width, src.height, src.resolution, 'ps2figma_tmp', NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
        }
        try {
            app.activeDocument = src;
            layer.duplicate(tmp, ElementPlacement.PLACEATBEGINNING);
            app.activeDocument = tmp;
            var L = tmp.layers[0];
            tmp.activeLayer = L;
            try { if (activeLayerAM().getBoolean(sTID('group'))) releaseClipping(); } catch (e1) {}
            while (tmp.layers.length > 1) tmp.layers[tmp.layers.length - 1].remove();
            L = tmp.layers[0];
            tmp.activeLayer = L;
            try { L.visible = true; L.opacity = 100; } catch (e6) {}
            try { L.blendMode = BlendMode.NORMAL; } catch (e2) {}

            var b = rectOf(activeLayerAM(), 'bounds'); // 含图层样式
            var W = tmp.width.as('px'), H = tmp.height.as('px');
            b.left = Math.max(0, Math.floor(b.left));
            b.top = Math.max(0, Math.floor(b.top));
            b.right = Math.min(W, Math.ceil(b.right));
            b.bottom = Math.min(H, Math.ceil(b.bottom));
            if (b.right <= b.left || b.bottom <= b.top) throw new Error('图层在画布内没有像素');
            tmp.crop([UnitValue(b.left, 'px'), UnitValue(b.top, 'px'), UnitValue(b.right, 'px'), UnitValue(b.bottom, 'px')]);
            trimTransparent(tmp, b);

            var f = new File(folder + '/ps2figma_' + id + '_' + new Date().getTime() + '.png');
            var opts = new PNGSaveOptions();
            opts.compression = 1;
            opts.interlaced = false;
            tmp.saveAs(f, opts, true, Extension.LOWERCASE);
            return { layerId: id, path: f.fsName, bounds: b };
        } finally {
            try { tmp.close(SaveOptions.DONOTSAVECHANGES); } catch (e3) {}
            app.activeDocument = src;
        }
    }

    function rasterize(reqJson) {
        var req;
        try { req = eval('(' + reqJson + ')'); } catch (e) { return toJSON({ error: '请求格式不对' }); }
        var src = findDoc(req.docId, req.docName);
        if (!src) return toJSON({ error: '原文档已经关闭，没法导出栅格图' });
        var folder = new Folder(req.folder);
        if (!folder.exists) folder.create();
        var oldDialogs = app.displayDialogs, oldRuler = app.preferences.rulerUnits, oldDoc = app.activeDocument;
        app.displayDialogs = DialogModes.NO;
        app.preferences.rulerUnits = Units.PIXELS;
        app.activeDocument = src;
        var savedSel = [];
        try { savedSel = selectedIds(); } catch (e0) {}
        var images = [], errors = [];
        try {
            for (var i = 0; i < req.items.length; i++) {
                var id = req.items[i].layerId;
                try { images.push(exportLayer(src, id, folder.fsName.replace(/\\/g, '/'))); }
                catch (e) { errors.push({ layerId: id, message: String(e.message || e) }); }
            }
        } finally {
            try { app.activeDocument = src; selectIds(savedSel); } catch (e4) {}
            try { app.activeDocument = oldDoc; } catch (e5) {}
            app.displayDialogs = oldDialogs;
            app.preferences.rulerUnits = oldRuler;
        }
        return toJSON({ images: images, errors: errors });
    }

    function ping() {
        return toJSON({ ok: true, version: app.version, docs: app.documents.length });
    }

    return { extract: extract, rasterize: rasterize, ping: ping, _toJSON: toJSON, _readDesc: readDesc };
})();
