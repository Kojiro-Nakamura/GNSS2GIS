import leafletCss from 'leaflet/dist/leaflet.css?raw';
import leafletJs from 'leaflet/dist/leaflet.js?raw';
import encodingJs from 'encoding-japanese/encoding.min.js?raw';
import proj4Js from 'proj4/dist/proj4.js?raw';
import { GeoUtils } from '../utils/GeoUtils.js';
import { APP_CONFIG } from '../config/constants.js';

export class ExportService {
    constructor(app) {
        this.app = app;
    }

            executeSaveJson() {
                const filename = document.getElementById('exportJsonFilename').value || this.app.getDefaultFilename();
                const data = {
                    points: this.app.state.points,
                    edges: this.app.state.edges.map(e => ({ from: e.from, to: e.to })),
                    attributes: this.app.state.attributes,
                    customTexts: this.app.state.customTexts,
                    customLines: this.app.state.customLines,
                    pointIdCounter: this.app.pointIdCounter
                };
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${filename}.json`;
                a.click();
                URL.revokeObjectURL(url);
                this.app.showToast('状況をJSONファイルで保存しました。');
            }

            async getAllFilesFromDataTransfer(dataTransfer) {
                const files = [];
                if (dataTransfer.items) {
                    const promises = [];
                    for (let i = 0; i < dataTransfer.items.length; i++) {
                        const item = dataTransfer.items[i];
                        if (item.kind === 'file') {
                            const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                            if (entry) {
                                promises.push(this.traverseFileTree(entry, files));
                            } else {
                                files.push(item.getAsFile());
                            }
                        }
                    }
                    await Promise.all(promises);
                } else if (dataTransfer.files) {
                    for (let i = 0; i < dataTransfer.files.length; i++) {
                        files.push(dataTransfer.files[i]);
                    }
                }
                return files;
            }

            traverseFileTree(item, files) {
                return new Promise((resolve) => {
                    if (item.isFile) {
                        item.file((file) => {
                            files.push(file);
                            resolve();
                        });
                    } else if (item.isDirectory) {
                        const dirReader = item.createReader();
                        const readAllEntries = () => {
                            dirReader.readEntries(async (entries) => {
                                if (entries.length === 0) {
                                    resolve();
                                } else {
                                    const promises = entries.map(entry => this.traverseFileTree(entry, files));
                                    await Promise.all(promises);
                                    readAllEntries(); 
                                }
                            });
                        };
                        readAllEntries();
                    } else {
                        resolve();
                    }
                });
            }

            async loadJsonFromFile(event) {
                const files = event.target.files;
                if (!files || files.length === 0) return;
                
                await this.app.handleFiles(files);
                event.target.value = '';
            }

            async handleFiles(files) {
                const jsonFiles = Array.from(files).filter(f => f.name.toLowerCase().endsWith('.json'));
                
                if (jsonFiles.length === 0) {
                    this.app.showToast('JSONファイルが含まれていません。');
                    return;
                }

                const readPromises = jsonFiles.map(file => {
                    return new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve({ name: file.name, content: e.target.result });
                        reader.onerror = (e) => reject(e);
                        reader.readAsText(file);
                    });
                });

                try {
                    const results = await Promise.all(readPromises);
                    this.app.loadedFilesData = [];

                    results.forEach(res => {
                        try {
                            const data = JSON.parse(res.content);
                            if (data.points && data.edges) {
                                this.app.loadedFilesData.push({
                                    filename: res.name,
                                    points: data.points,
                                    edges: data.edges,
                                    attributes: data.attributes || JSON.parse(JSON.stringify(APP_CONFIG.DEFAULT_ATTRIBUTES)),
                                    customTexts: data.customTexts || [],
                                    customLines: data.customLines || [],
                                    pointIdCounter: data.pointIdCounter || 1
                                });
                            }
                        } catch (e) {
                            console.error(`JSON parse error for ${res.name}:`, e);
                        }
                    });

                    if (this.app.loadedFilesData.length > 0) {
                        this.showLoadPreviewModal();
                    } else {
                        this.app.showToast('有効なデータを含むファイルがありませんでした。');
                    }
                } catch (error) {
                    console.error("File reading error:", error);
                    this.app.showToast('ファイルの読み込みに失敗しました。');
                }
            }

            showLoadPreviewModal() {
                this.app.els.previewFileList.innerHTML = '';
                
                this.app.loadedFilesData.forEach((fileData, index) => {
                    const li = document.createElement('li');
                    li.className = 'preview-file-item';
                    li.textContent = fileData.filename;
                    li.title = fileData.filename;
                    
                    li.onclick = () => this.selectPreviewFile(index);
                    li.ondblclick = () => {
                        this.selectPreviewFile(index);
                        this.applyLoadData();
                    };
                    
                    this.app.els.previewFileList.appendChild(li);
                });

                this.selectPreviewFile(0);
                this.app.els.loadPreviewModal.style.display = 'flex';
            }

            selectPreviewFile(index) {
                const listItems = this.app.els.previewFileList.querySelectorAll('.preview-file-item');
                listItems.forEach((li, i) => {
                    if (i === index) li.classList.add('active');
                    else li.classList.remove('active');
                });

                const data = this.app.loadedFilesData[index];
                this.app.pendingLoadData = data;

                const detector = new PolygonDetector(data.points, data.edges);
                const areas = detector.detect();

                this.app.els.previewMapContainer.innerHTML = this.generatePreviewSVG(data.points, data.edges, areas, data);

                let totalArea = 0;
                areas.forEach(a => totalArea += GeoUtils.m2ToHa(a.netArea));

                let attrText = '';
                if (data.attributes && data.attributes.length > 0) {
                    const validAttrs = data.attributes.filter(a => a.name || a.value);
                    if (validAttrs.length > 0) {
                        const attrStr = validAttrs.map(a => `${a.name}: ${a.value}`).join(' / ');
                        attrText = `<div class="preview-meta-attrs" title="${attrStr}">属性: ${attrStr}</div>`;
                    }
                }

                this.app.els.previewInfo.innerHTML = `
                    <div class="preview-meta-title">${data.filename}</div>
                    <div class="preview-meta-pills">
                        <span class="preview-pill">測点 ${data.points.length}点</span>
                        <span class="preview-pill">結線 ${data.edges.length}本</span>
                        <span class="preview-pill">区画 ${areas.length}件 (${totalArea.toFixed(4)} ha)</span>
                    </div>
                    ${attrText}
                `;
            }

            generatePreviewSVG(points, edges, areas, data = null) {
                if (!points || points.length === 0) return '<div style="color:#94a3b8;">データがありません</div>';

                let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                points.forEach(p => {
                    if (p.lat < minLat) minLat = p.lat;
                    if (p.lat > maxLat) maxLat = p.lat;
                    if (p.lng < minLng) minLng = p.lng;
                    if (p.lng > maxLng) maxLng = p.lng;
                });

                const latDiff = maxLat - minLat;
                const lngDiff = maxLng - minLng;
                
                const padLat = (latDiff === 0 ? 0.001 : latDiff) * 0.1;
                const padLng = (lngDiff === 0 ? 0.001 : lngDiff) * 0.1;
                
                const vMinLng = minLng - padLng;
                const vMaxLat = maxLat + padLat;
                const vWidth = lngDiff + (padLng * 2);
                const vHeight = latDiff + (padLat * 2);

                const strokeW = vWidth * 0.008;
                const radius = vWidth * 0.015;

                let svg = `<svg width="100%" height="100%" viewBox="${vMinLng} ${-vMaxLat} ${vWidth} ${vHeight}" preserveAspectRatio="xMidYMid meet">`;

                if (areas && areas.length > 0) {
                    areas.forEach(area => {
                        const pts = area.coords.map(c => `${c[1]},${-c[0]}`).join(' ');
                        svg += `<polygon points="${pts}" fill="${APP_CONFIG.COLORS.polyFill}" fill-opacity="0.3" stroke="none" />`;
                        area.holes.forEach(hole => {
                            const hPts = hole.coords.map(c => `${c[1]},${-c[0]}`).join(' ');
                            svg += `<polygon points="${hPts}" fill="#f8fafc" stroke="none" />`;
                        });
                    });
                }

                if (data && data.customLines) {
                    data.customLines.forEach(l => {
                        const pts = l.latlngs.map(c => `${c[1]},${-c[0]}`).join(' ');
                        const w = (l.weight || 2) * (strokeW / 2);
                        const c = l.color || '#333333';
                        const dash = l.dashArray ? ` stroke-dasharray="${l.dashArray}"` : '';
                        svg += `<polyline points="${pts}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash} />`;
                    });
                }

                edges.forEach(e => {
                    const p1 = points.find(p => p.id === e.from);
                    const p2 = points.find(p => p.id === e.to);
                    if (p1 && p2) {
                        svg += `<line x1="${p1.lng}" y1="${-p1.lat}" x2="${p2.lng}" y2="${-p2.lat}" stroke="${APP_CONFIG.COLORS.line}" stroke-width="${strokeW}" stroke-linecap="round" />`;
                    }
                });

                points.forEach(p => {
                    svg += `<circle cx="${p.lng}" cy="${-p.lat}" r="${radius}" fill="#fff" stroke="${APP_CONFIG.COLORS.pointBorder}" stroke-width="${strokeW * 0.5}" />`;
                });

                if (data && data.customTexts) {
                    data.customTexts.forEach(t => {
                        const x = t.lng;
                        const y = -t.lat;
                        const fs = (t.fontSize || 16) * (strokeW / 4);
                        const color = t.color || '#000000';
                        const rot = t.rotation || 0;
                        const lines = t.text.split('\n');
                        let textSvg = '';
                        lines.forEach((line, idx) => {
                            textSvg += `<text x="0" y="${idx * fs * 1.5}" font-size="${fs}" font-family="sans-serif" font-weight="bold" fill="${color}" stroke="#fff" stroke-width="${strokeW * 0.5}" paint-order="stroke">${line}</text>`;
                        });
                        svg += `<g transform="translate(${x},${y}) rotate(${rot})">${textSvg}</g>`;
                    });
                }

                svg += `</svg>`;
                return svg;
            }

            applyLoadData() {
                if (!this.app.pendingLoadData) return;
                
                this.app.state.points = this.app.pendingLoadData.points;
                this.app.state.edges = this.app.pendingLoadData.edges;
                this.app.state.attributes = this.app.pendingLoadData.attributes;
                this.app.state.customTexts = this.app.pendingLoadData.customTexts || [];
                this.app.state.customLines = this.app.pendingLoadData.customLines || [];
                this.app.pointIdCounter = this.app.pendingLoadData.pointIdCounter;
                
                this.app.updateAll();
                setTimeout(() => this.app.fitBoundsToPoints(true), 250);
                
                this.app.showToast('JSONファイルを読み込みました。');
                this.app.pendingLoadData = null;
                this.app._closeModal(this.app.els.loadPreviewModal);
            }

            executeExportGeoJSON() {
                const filename = document.getElementById('exportGeoJsonFilename').value || this.app.getDefaultFilename();
                const features = [];
                const customProps = {};
                this.app.state.attributes.forEach(attr => { if (attr.name) customProps[attr.name] = attr.value; });
                
                this.app.state.areas.forEach((a, i) => {
                    const coords = [a.coords.map(c => [c[1], c[0]])];
                    coords[0].push(coords[0][0]);
                    a.holes.forEach(hole => {
                        const hCoords = hole.coords.map(c => [c[1], c[0]]);
                        hCoords.push(hCoords[0]); coords.push(hCoords);
                    });
                    features.push({
                        type: "Feature",
                        properties: { "名称": `区画 ${i+1}`, "全体面積_m2": parseFloat(a.area.toFixed(2)), "正味面積_m2": parseFloat(a.netArea.toFixed(2)), "正味面積_ha": GeoUtils.m2ToHa(a.netArea), ...customProps },
                        geometry: { type: "Polygon", coordinates: coords }
                    });
                });

                this.app.state.edges.forEach(e => {
                    const p1 = this.app.getPoint(e.from), p2 = this.app.getPoint(e.to);
                    if (p1 && p2) features.push({
                        type: "Feature", properties: { "結線": `${p1.name} - ${p2.name}`, ...customProps },
                        geometry: { type: "LineString", coordinates: [[p1.lng, p1.lat], [p2.lng, p2.lat]] }
                    });
                });

                this.app.state.points.forEach(p => features.push({
                    type: "Feature", properties: { "測点名": p.name, "緯度": p.lat, "経度": p.lng, ...customProps },
                    geometry: { type: "Point", coordinates: [p.lng, p.lat] }
                }));

                this.app.state.customLines.forEach((l, i) => {
                    features.push({
                        type: "Feature", properties: { "種別": "自由線", "id": l.id, "太さ": l.weight || 2, "色": l.color || '#333333', "線種": l.dashArray || '実線', ...customProps },
                        geometry: { type: "LineString", coordinates: l.latlngs.map(latlng => [latlng[1], latlng[0]]) }
                    });
                });

                this.app.state.customTexts.forEach(t => {
                    features.push({
                        type: "Feature", properties: { "種別": "テキスト", "テキスト": t.text, ...customProps },
                        geometry: { type: "Point", coordinates: [t.lng, t.lat] }
                    });
                });

                const blob = new Blob([JSON.stringify({ type: "FeatureCollection", features: features }, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = `${filename}.geojson`;
                a.click(); URL.revokeObjectURL(url);
                this.app.showToast('GeoJSONを出力しました。');
            }

            openPrintLayoutWindow() {
                if (this.app.state.points.length === 0) return this.app.showToast('出力するデータがありません。');
                
                const win = window.open('', '_blank');
                if (!win) return this.app.showToast('ポップアップブロックを解除して、もう一度お試しください。');

                const filename = this.app.getDefaultFilename();
                
                let currentTileUrl = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png';
                if (this.app.map) {
                    this.app.map.eachLayer(layer => {
                        if (layer instanceof L.TileLayer) {
                            currentTileUrl = layer._url;
                        }
                    });
                }
                const isBgVisible = this.app.state.isMapView;

                const exportData = {
                    points: this.app.state.points,
                    edges: this.app.state.edges,
                    areas: this.app.state.areas,
                    customTexts: this.app.state.customTexts,
                    customLines: this.app.state.customLines,
                    attributes: this.app.state.attributes,
                    filename: filename,
                    bgMapUrl: currentTileUrl,
                    isMapView: isBgVisible
                };

                const appDataStr = JSON.stringify(exportData, (key, value) => {
                    if (key === 'parent') return undefined;
                    return value;
                }).replace(/</g, '\\u003c');
                const colorsStr = JSON.stringify(APP_CONFIG.COLORS).replace(/</g, '\\u003c');
                
                const sStart = "<scr" + "ipt>";
                const sEnd = "</scr" + "ipt>";

const htmlStr = [
                    "<!DOCTYPE html>",
                    "<html lang='ja' translate='no'>",
                    "<head>",
                    "<meta charset='UTF-8'>",
                    "<meta name='google' content='notranslate'>",
                    "<title>平面図レイアウト調整 - " + filename + "</title>",
                    "<style>" + leafletCss + "</style>",
                    "<script>" + leafletJs + "</scr" + "ipt>",
                    "<script>" + encodingJs + "</scr" + "ipt>",
                    "<script>" + proj4Js + "</scr" + "ipt>",
                    "<style>\n  .leaflet-container { background: #fff !important; }",
                    "  body { margin: 0; font-family: 'Inter', 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', -apple-system, BlinkMacSystemFont, sans-serif; background: #dde3ec; display: flex; flex-direction: column; height: 100vh; overflow: hidden; -webkit-font-smoothing: antialiased; }",
                    "  .print-toolbar { background: #0f172a; color: #f8fafc; padding: 8px 14px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border-bottom: 1px solid rgba(255,255,255,0.08); box-shadow: 0 4px 14px rgba(15,23,42,0.22); z-index: 100; flex-shrink: 0; }",
                    "  .print-toolbar label { color: #cbd5e1; font-size: 12px !important; font-weight: 500; }",
                    "  .print-toolbar select, .print-toolbar input[type='number'], .print-toolbar input[type='text'] { padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.96); font-size: 12px; color: #0f172a; outline: none; }",
                    "  button { background: #1e293b; color: #f8fafc; border: 1px solid rgba(255,255,255,0.14); padding: 6px 11px; border-radius: 7px; cursor: pointer; font-size: 12px; font-weight: 600; transition: all 0.16s ease; }",
                    "  button:hover { opacity: 0.92; filter: brightness(1.08); }",
                    "  button.btn-green { background: #059669; border-color: transparent; }",
                    "  button.btn-purple { background: #1668dc; border-color: transparent; }",
                    "  .print-workspace { flex: 1; overflow: auto; display: flex; justify-content: center; align-items: flex-start; padding: 36px; position: relative; }",
                    "  .print-canvas-container { position: relative; background: #fff; box-shadow: 0 18px 40px -10px rgba(15,23,42,0.28); flex-shrink: 0; overflow: hidden; margin-bottom: 40px; transform-origin: top center; transition: transform 0.15s ease-out; }",
                    "  .print-canvas-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }",
                    "  .print-draggable { position: absolute; cursor: move; transform-origin: top left; user-select: none; -webkit-user-select: none; }",
                    "  .print-hover-outline { transition: outline 0.2s, outline-offset 0.2s; outline: 2px dashed transparent; outline-offset: 4px; }",
                    "  .print-hover-outline { transition: outline 0.2s, outline-offset 0.2s; outline: 2px dashed transparent; outline-offset: 4px; }",
                    "  .print-hover-outline:hover { outline-color: #1668dc; outline-offset: 2px; }",
                    "  .svg-draggable { cursor: move; }",
                    "  .svg-draggable:hover { opacity: 0.6; }",
                    "  .pl-table-title { background: #f0f0f0; padding: 3px 5px; font-weight: bold; font-size: 12px; border-bottom: 2px solid #333; text-align: center; color: #000; }",
                    "  .pl-table { border-collapse: collapse; font-size: 12px; border-style: hidden; width: 100%; margin: 0; color: #000; background: #fff; }",
                    "  .pl-table th, .pl-table td { border: 1px solid #333; padding: 2px 4px; white-space: nowrap; color: #000; text-align: center; font-weight: normal; }",
                    "  .pl-table th { background: transparent; }",
                    "  .pl-attr-table { width: 100%; margin: 0; border: none; border-collapse: collapse; font-size: 12px; color: #000; background: #fff; }",
                    "  .pl-attr-table th, .pl-attr-table td { border: 1px solid #333; padding: 4px 10px; white-space: nowrap; color: #000; text-align: left; font-weight: normal; }",
                    "  .pl-box { background: #fff; border: 2px solid #333; }",
                    "  .map-cropper { outline: 1px dashed transparent; pointer-events: auto; }",
                    "  #pl-map:hover .map-cropper, .map-cropper.active { outline-color: #f59e0b; }",
                    "  .resize-handle { position: absolute; width: 12px; height: 12px; background: #fff; border: 1px solid #333; display: none; z-index: 10; pointer-events: auto; }",
                    "  #pl-map:hover .resize-handle, .map-cropper.active .resize-handle { display: block; }",
                    "  .resize-handle.n { top: -6px; left: calc(50% - 6px); cursor: ns-resize; }",
                    "  .resize-handle.s { bottom: -6px; left: calc(50% - 6px); cursor: ns-resize; }",
                    "  .resize-handle.e { top: calc(50% - 6px); right: -6px; cursor: ew-resize; }",
                    "  .resize-handle.w { top: calc(50% - 6px); left: -6px; cursor: ew-resize; }",
                    "  .resize-handle.ne { top: -6px; right: -6px; cursor: nesw-resize; }",
                    "  .resize-handle.nw { top: -6px; left: -6px; cursor: nwse-resize; }",
                    "  .resize-handle.se { bottom: -6px; right: -6px; cursor: nwse-resize; }",
                    "  .resize-handle.sw { bottom: -6px; left: -6px; cursor: nesw-resize; }",
                    "  .print-help-bar { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 32px); background: rgba(15,23,42,0.86); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.12); border-radius: 9999px; color: rgba(255,255,255,0.94); text-align: center; padding: 7px 16px; font-size: 12px; z-index: 100; pointer-events: none; box-shadow: 0 8px 24px rgba(15,23,42,0.2); white-space: nowrap; }",
                    "  @media print {",
                    "      body { background: #fff; display: block; height: auto; overflow: visible; -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
                    "      .print-toolbar, .print-help-bar { display: none !important; }",
                    "      .print-workspace { padding: 0 !important; display: block; overflow: visible; }",
                    "      .print-canvas-container { box-shadow: none !important; margin: 0 !important; page-break-after: avoid; page-break-inside: avoid; transform: none !important; }",
                    "      .print-hover-outline { outline: none !important; }",
                    "      .svg-draggable { cursor: default; opacity: 1 !important; }",
                    "  }",
                    "</style>",
                    "<style id='dynamicStyle'></style>",
                    "</head>",
                    "<body>",
                    "    <div class='print-toolbar'>",
                    "        <div style='display:flex; align-items:center; gap:5px;'>",
                    "            <label>用紙:</label>",
                    "            <select id='paperSize'><option value='A4' selected>A4</option><option value='A3'>A3</option><option value='A2'>A2</option><option value='A1'>A1</option><option value='A0'>A0</option></select>",
                    "            <select id='paperOrient'><option value='landscape' selected>横</option><option value='portrait'>縦</option></select>",
                    "        </div>",
                    "        <div style='display:flex; align-items:center; gap:5px;'>",
                    "            <label>縮尺: 1 /</label>",
                    "            <input type='number' id='scale' value='1000' style='width: 68px;'>",
                    "            <button id='btnAutoScale' style='padding: 5px 9px; font-size: 11px;'>自動調整</button>",
                    "        </div>",
                    "        <div style='display:flex; align-items:center; gap:5px;'>",
                    "            <label>表折り返し:</label>",
                    "            <select id='tableWrap'><option value='0'>なし</option><option value='20'>20行</option><option value='30'>30行</option><option value='50' selected>50行</option></select>",
                    "        </div>",
                    "        <div style='display:flex; align-items:center; gap:5px;'>",
                    "            <label>ファイル名:</label>",
                    "            <input type='text' id='filename' value='" + filename + "' style='width: 170px;'>",
                    "        </div>",
                    "        <div style='display:flex; align-items:center; gap:4px;'>",
                    "            <label>表示:</label>",
                    "            <button id='btnFitView' style='padding: 4px 9px; font-size: 11px; background: #1668dc; border-color: transparent;' title='画面サイズに合わせて全体を表示'>フィット</button>",
                    "            <button id='btnZoomOut' style='padding: 4px 9px; font-size: 12px;' title='縮小'>－</button>",
                    "            <span id='zoomLevel' style='font-size: 12px; width: 42px; text-align: center; font-variant-numeric: tabular-nums;'>100%</span>",
                    "            <button id='btnZoomIn' style='padding: 4px 9px; font-size: 12px;' title='拡大'>＋</button>",
                    "            <label style='margin-left: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;'><input type='checkbox' id='chkBgMap' " + (exportData.isMapView ? 'checked' : '') + "> 背景地図</label>",
                    "            <select id='bgMapType' style='margin-left:4px;'>",
                    "                <option value='https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png' " + (exportData.activeBgUrl && exportData.activeBgUrl.includes('std') ? 'selected' : '') + ">標準地図</option>",
                    "                <option value='https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg' " + (exportData.activeBgUrl && exportData.activeBgUrl.includes('seamlessphoto') ? 'selected' : '') + ">航空写真</option>",
                    "                <option value='https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png' " + (exportData.activeBgUrl && exportData.activeBgUrl.includes('pale') ? 'selected' : '') + ">淡色地図</option>",
                    "            </select>",
                    "        </div>",
                    "        <div style='flex: 1;'></div>",
                    "        <button id='btnPrint' class='btn-green'>印刷する</button>",
                    "        <select id='dxfZone'>",
                    "            <option value='0'>相対座標 (図面の左下を 0,0 とする)</option>",
                    "            <option value='auto' id='optAutoZone'>平面直角座標 (自動選択)</option>",
                    "        </select>",
        "        <select id='dxfExportUnit'><option value='paper_mm' selected>図面サイズ(ミリメートル) - 推奨</option><option value='mm'>実寸座標(ミリメートル) - CAD用</option><option value='m'>実寸座標(メートル) - GIS用</option></select><button id='btnExportDxf' style='background: #d97706; border-color: transparent;'>DXF保存</button>",
                    "        <button id='btnExportHtml' class='btn-purple'>HTML保存</button>",
                    "        <button id='btnClosePrint' style='background: #334155;'>閉じる</button>",
                    "    </div>",
                    "    <div class='print-workspace' id='workspace'>",
                    "        <div class='print-canvas-container' id='canvasWrap'>",
                    "            <div id='bg-map' class='print-canvas-layer' style='z-index:0; display:none;'></div>",
                    "            <div id='canvas' class='print-canvas-layer' style='z-index:1;'></div>",
                    "        </div>",
                    "    </div>",
                    "    <div class='print-help-bar'>表・図面・方位記号・文字はドラッグで移動でき、背景や表上のホイールで拡大縮小できます（Ctrl+Pで印刷）</div>",
                    sStart,
                    "    const APP_DATA = " + appDataStr + ";",
                    "    const COLORS = " + colorsStr + ";",
                    "    ",
                    "    class GeoUtils {",
                    "        static LAT_DEG_PER_METER = 1 / 111111;",
                    "        static getLonDegPerMeter(lat) { return this.LAT_DEG_PER_METER / Math.cos(lat * Math.PI / 180); }",
                    "        static m2ToHa(sqMeters) { return Math.round(((sqMeters / 10000) + Number.EPSILON) * 10000) / 10000; }",
                    "    }",
                    "    const els = {",
                    "        paperSize: document.getElementById('paperSize'),",
                    "        paperOrient: document.getElementById('paperOrient'),",
                    "        scale: document.getElementById('scale'),",
                    "        btnAutoScale: document.getElementById('btnAutoScale'),",
                    "        tableWrap: document.getElementById('tableWrap'),",
                    "        filename: document.getElementById('filename'),",
                    "        btnPrint: document.getElementById('btnPrint'),",
                    "        btnExport: document.getElementById('btnExportHtml'),",
                    "        btnClose: document.getElementById('btnClosePrint'),",
                    "        canvasWrap: document.getElementById('canvasWrap'),",
                    "        canvas: document.getElementById('canvas'),",
                    "        chkBgMap: document.getElementById('chkBgMap'),",
                    "        bgMapType: document.getElementById('bgMapType'),",
                    "        dynamicStyle: document.getElementById('dynamicStyle'),",
                    "        workspace: document.getElementById('workspace')",
                    "    };",
                    "    if (APP_DATA.bgMapUrl) { els.bgMapType.value = APP_DATA.bgMapUrl; }",
                    "    const positions = {};",
                    "    function calcAutoScale() {",
                    "        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;",
                    "        let p0 = {lat: 35, lng: 139};",
                    "        if (APP_DATA.points && APP_DATA.points.length > 0) p0 = APP_DATA.points[0];",
                    "        else if (APP_DATA.customLines && APP_DATA.customLines.length > 0) p0 = {lat: APP_DATA.customLines[0].latlngs[0][0], lng: APP_DATA.customLines[0].latlngs[0][1]};",
                    "        else if (APP_DATA.areas && APP_DATA.areas.length > 0) p0 = {lat: APP_DATA.areas[0].coords[0][0], lng: APP_DATA.areas[0].coords[0][1]};",
                    "        window.lonDegPerMeter = GeoUtils.getLonDegPerMeter(p0.lat);",
                    "",
                    "        let autoZoneIndex = 0;",
                    "        const lat = p0.lat, lng = p0.lng;",
                    "        if (lat < 30) {",
                    "            if (lng > 150) autoZoneIndex = 19; else if (lng > 140) autoZoneIndex = 14; else if (lng > 133) autoZoneIndex = 18; else if (lng > 129) autoZoneIndex = 17; else if (lng > 126) autoZoneIndex = 15; else autoZoneIndex = 16;",
                    "        } else if (lat < 33) {",
                    "            if (lng > 133) autoZoneIndex = 14; else if (lng > 131) autoZoneIndex = 3; else if (lng > 129) autoZoneIndex = 2; else autoZoneIndex = 1;",
                    "        } else if (lat < 36) {",
                    "            if (lng > 139) autoZoneIndex = 9; else if (lng > 137.5) autoZoneIndex = 8; else if (lng > 136) autoZoneIndex = 7; else if (lng > 134) autoZoneIndex = 6; else if (lng > 132.5) autoZoneIndex = 5; else autoZoneIndex = 4;",
                    "        } else if (lat < 40) {",
                    "            if (lng > 140.5) autoZoneIndex = 10; else if (lng > 139.5) autoZoneIndex = 9; else if (lng > 138.5) autoZoneIndex = 8; else autoZoneIndex = 7;",
                    "        } else if (lat < 44) {",
                    "            if (lng > 142.5) autoZoneIndex = 13; else if (lng > 141) autoZoneIndex = 12; else if (lng > 139.5) autoZoneIndex = 11; else autoZoneIndex = 10;",
                    "        } else {",
                    "            if (lng > 142.5) autoZoneIndex = 13; else if (lng > 141) autoZoneIndex = 12; else autoZoneIndex = 11;",
                    "        }",
                    "        const zoneNames = [",
                    "            '', '第1系 (長崎・佐賀など)', '第2系 (福岡・大分など)', '第3系 (山口・島根など)', '第4系 (香川・愛媛など)',",
                    "            '第5系 (兵庫・鳥取など)', '第6系 (京都・大阪など)', '第7系 (石川・富山など)', '第8系 (新潟・長野など)',",
                    "            '第9系 (東京・神奈川など)', '第10系 (青森・秋田など)', '第11系 (北海道西)', '第12系 (北海道中)', '第13系 (北海道東)',",
                    "            '第14系 (諸島南)', '第15系 (沖縄本島など)', '第16系 (石垣島など)', '第17系 (宮古島など)', '第18系 (小笠原など)', '第19系 (南鳥島など)'",
                    "        ];",
                    "        const optAuto = document.getElementById('optAutoZone');",
                    "        if(optAuto) optAuto.innerText = '平面直角座標 (' + zoneNames[autoZoneIndex] + ')';",
                    "",

                    "        const lonDegPerMeter = GeoUtils.getLonDegPerMeter(p0.lat);",
                    "        APP_DATA.points.forEach(p => {",
                    "            const x = (p.lng - p0.lng) / lonDegPerMeter;",
                    "            const y = -(p.lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            if (x < minX) minX = x; if (x > maxX) maxX = x;",
                    "            if (y < minY) minY = y; if (y > maxY) maxY = y;",
                    "        });",
                    "        const updateBounds = (lng, lat) => {",
                    "            const x = (lng - p0.lng) / lonDegPerMeter;",
                    "            const y = -(lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            if (x < minX) minX = x; if (x > maxX) maxX = x;",
                    "            if (y < minY) minY = y; if (y > maxY) maxY = y;",
                    "        };",
                    "        if (APP_DATA.customLines) APP_DATA.customLines.forEach(l => l.latlngs.forEach(c => updateBounds(c[1] !== undefined ? c[1] : c.lng, c[0] !== undefined ? c[0] : c.lat)));",
                    "        if (APP_DATA.areas) APP_DATA.areas.forEach(a => a.coords.forEach(c => updateBounds(c[1], c[0])));",
                    "        if (minX === Infinity) { minX = 0; maxX = 10; minY = 0; maxY = 10; }",
                    "        const w = maxX - minX || 10;",
                    "        const h = maxY - minY || 10;",
                    "        const pad = Math.max(w, h) * 0.05;",
                    "        const paperSize = els.paperSize.value;",
                    "        const paperOrient = els.paperOrient.value;",
                    "        const paperDims = { 'A4': [210, 297], 'A3': [297, 420], 'A2': [420, 594], 'A1': [594, 841], 'A0': [841, 1189] };",
                    "        let [paperW_mm, paperH_mm] = paperDims[paperSize] || [210, 297];",
                    "        if (paperOrient === 'landscape') { const tmp = paperW_mm; paperW_mm = paperH_mm; paperH_mm = tmp; }",
                    "        const availableW_m = (paperW_mm - 20) / 1000;",
                    "        const availableH_m = (paperH_mm - 20) / 1000;",
                    "        const reqScaleW = (w + pad*2) / availableW_m;",
                    "        const reqScaleH = (h + pad*2) / availableH_m;",
                    "        const reqScale = Math.max(reqScaleW, reqScaleH);",
                    "        const predefinedScales = [100, 200, 300, 400, 500, 600, 1000, 2000, 3000, 4000, 5000, 6000];",
                    "        els.scale.value = predefinedScales.find(s => s >= reqScale) || 6000;",
                    "    }",
                    "    function renderCanvas() {",
                    "        els.canvas.innerHTML = '';",
                    "        els.canvasWrap.querySelectorAll('.print-draggable').forEach(e => e.remove());",
                    "        const paperSize = els.paperSize.value;",
                    "        const paperOrient = els.paperOrient.value;",
                    "        const scaleVal = parseFloat(els.scale.value) || 1000;",
                    "        let wrapLimit = parseInt(els.tableWrap.value, 10);",
                    "        els.dynamicStyle.textContent = '@page { size: ' + paperSize + ' ' + paperOrient + '; margin: 0; }';",
                    "        const paperDims = { 'A4': [210, 297], 'A3': [297, 420], 'A2': [420, 594], 'A1': [594, 841], 'A0': [841, 1189] };",
                    "        let [paperW_mm, paperH_mm] = paperDims[paperSize] || [210, 297];",
                    "        if (paperOrient === 'landscape') { const tmp = paperW_mm; paperW_mm = paperH_mm; paperH_mm = tmp; }",
                    "        const paperW_px = paperW_mm * 3.7795;",
                    "        const paperH_px = paperH_mm * 3.7795;",
                    "        els.canvasWrap.style.width = paperW_px + 'px';",
                    "        els.canvasWrap.style.height = paperH_px + 'px';",
                    "        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;",
                    "        const localPoints = {};",
                    "        let p0 = {lat: 35, lng: 139};",
                    "        if (APP_DATA.points && APP_DATA.points.length > 0) p0 = APP_DATA.points[0];",
                    "        else if (APP_DATA.customLines && APP_DATA.customLines.length > 0) p0 = {lat: APP_DATA.customLines[0].latlngs[0][0], lng: APP_DATA.customLines[0].latlngs[0][1]};",
                    "        else if (APP_DATA.areas && APP_DATA.areas.length > 0) p0 = {lat: APP_DATA.areas[0].coords[0][0], lng: APP_DATA.areas[0].coords[0][1]};",
                    "",
                    "        let autoZoneIndex = 0;",
                    "        const lat = p0.lat, lng = p0.lng;",
                    "        if (lat < 30) {",
                    "            if (lng > 150) autoZoneIndex = 19; else if (lng > 140) autoZoneIndex = 14; else if (lng > 133) autoZoneIndex = 18; else if (lng > 129) autoZoneIndex = 17; else if (lng > 126) autoZoneIndex = 15; else autoZoneIndex = 16;",
                    "        } else if (lat < 33) {",
                    "            if (lng > 133) autoZoneIndex = 14; else if (lng > 131) autoZoneIndex = 3; else if (lng > 129) autoZoneIndex = 2; else autoZoneIndex = 1;",
                    "        } else if (lat < 36) {",
                    "            if (lng > 139) autoZoneIndex = 9; else if (lng > 137.5) autoZoneIndex = 8; else if (lng > 136) autoZoneIndex = 7; else if (lng > 134) autoZoneIndex = 6; else if (lng > 132.5) autoZoneIndex = 5; else autoZoneIndex = 4;",
                    "        } else if (lat < 40) {",
                    "            if (lng > 140.5) autoZoneIndex = 10; else if (lng > 139.5) autoZoneIndex = 9; else if (lng > 138.5) autoZoneIndex = 8; else autoZoneIndex = 7;",
                    "        } else if (lat < 44) {",
                    "            if (lng > 142.5) autoZoneIndex = 13; else if (lng > 141) autoZoneIndex = 12; else if (lng > 139.5) autoZoneIndex = 11; else autoZoneIndex = 10;",
                    "        } else {",
                    "            if (lng > 142.5) autoZoneIndex = 13; else if (lng > 141) autoZoneIndex = 12; else autoZoneIndex = 11;",
                    "        }",
                    "        const zoneNames = [",
                    "            '', '第1系 (長崎・佐賀など)', '第2系 (福岡・大分など)', '第3系 (山口・島根など)', '第4系 (香川・愛媛など)',",
                    "            '第5系 (兵庫・鳥取など)', '第6系 (京都・大阪など)', '第7系 (石川・富山など)', '第8系 (新潟・長野など)',",
                    "            '第9系 (東京・神奈川など)', '第10系 (青森・秋田など)', '第11系 (北海道西)', '第12系 (北海道中)', '第13系 (北海道東)',",
                    "            '第14系 (諸島南)', '第15系 (沖縄本島など)', '第16系 (石垣島など)', '第17系 (宮古島など)', '第18系 (小笠原など)', '第19系 (南鳥島など)'",
                    "        ];",
                    "        const optAuto = document.getElementById('optAutoZone');",
                    "        if(optAuto) optAuto.innerText = '平面直角座標 (' + zoneNames[autoZoneIndex] + ')';",
                    "",

                    "        const lonDegPerMeter = GeoUtils.getLonDegPerMeter(p0.lat);",
                    "        APP_DATA.points.forEach(p => {",
                    "            const x = (p.lng - p0.lng) / lonDegPerMeter;",
                    "            const y = -(p.lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            localPoints[p.id] = { x, y, name: p.name };",
                    "            if (x < minX) minX = x; if (x > maxX) maxX = x;",
                    "            if (y < minY) minY = y; if (y > maxY) maxY = y;",
                    "        });",
                    "        const updateBounds = (lng, lat) => {",
                    "            const x = (lng - p0.lng) / lonDegPerMeter;",
                    "            const y = -(lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            if (x < minX) minX = x; if (x > maxX) maxX = x;",
                    "            if (y < minY) minY = y; if (y > maxY) maxY = y;",
                    "        };",
                    "        if (APP_DATA.customLines) APP_DATA.customLines.forEach(l => l.latlngs.forEach(c => updateBounds(c[1] !== undefined ? c[1] : c.lng, c[0] !== undefined ? c[0] : c.lat)));",
                    "        if (APP_DATA.areas) APP_DATA.areas.forEach(a => a.coords.forEach(c => updateBounds(c[1], c[0])));",
                    "        if (minX === Infinity) { minX = 0; maxX = 10; minY = 0; maxY = 10; }",
                    "        const w = maxX - minX || 10;",
                    "        const h = maxY - minY || 10;",
                    "        const pad = Math.max(w, h) * 0.05;",
                    "        const pxPerMeter = (1000 / scaleVal) * 3.7795;",
                    "        const svgW_px = (w + pad*2) * pxPerMeter;",
                    "        const svgH_px = (h + pad*2) * pxPerMeter;",
                    "        const viewBox = (minX - pad) + ' ' + (minY - pad) + ' ' + (w + pad*2) + ' ' + (h + pad*2);",
                    "        const fontSize = 12 / pxPerMeter;",
                    "        const strokeW = 1.5 / pxPerMeter;",
                    "        const radius = 3.5 / pxPerMeter;",
                    "        let svgInner = '';",
                    "        let svgLabels = '';",
                    "        APP_DATA.areas.forEach((area, i) => {",
                    "            let areaSvg = '';",
                    "            const coordsToLocal = (coords) => coords.map(c => ((c[1] - p0.lng) / lonDegPerMeter) + ',' + (-(c[0] - p0.lat) / GeoUtils.LAT_DEG_PER_METER)).join(' ');",
                    "            areaSvg += '<polygon style=\"pointer-events:auto;\" points=\"' + coordsToLocal(area.coords) + '\" fill=\"' + COLORS.polyFill + '\" fill-opacity=\"0.2\" stroke=\"none\" />';",
                    "            area.holes.forEach(hole => areaSvg += '<polygon style=\"pointer-events:auto;\" points=\"' + coordsToLocal(hole.coords) + '\" fill=\"#fff\" fill-opacity=\"0.5\" stroke=\"none\" />');",
                    "            areaSvg += '<polygon style=\"pointer-events:auto;\" points=\"' + coordsToLocal(area.coords) + '\" fill=\"' + COLORS.polyFill + '\" fill-opacity=\"0.2\" stroke=\"none\" style=\"pointer-events:auto;\" />';",
                    "            area.holes.forEach(hole => areaSvg += '<polygon style=\"pointer-events:auto;\" points=\"' + coordsToLocal(hole.coords) + '\" fill=\"#fff\" fill-opacity=\"0.5\" stroke=\"none\" style=\"pointer-events:auto;\" />');",
                    "            svgInner += '<g>' + areaSvg + '</g>';",
                    "            const cx = (area.center.lng - p0.lng) / lonDegPerMeter;",
                    "            const cy = -(area.center.lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            svgLabels += '<g class=\"svg-draggable\" style=\"pointer-events:auto;\">' +",
                    "                '<rect x=\"' + (cx - fontSize*3.5) + '\" y=\"' + (cy - fontSize*1.3) + '\" width=\"' + (fontSize*7) + '\" height=\"' + (fontSize*2.8) + '\" fill=\"#fff\" fill-opacity=\"0.75\" stroke=\"#333\" stroke-width=\"' + (strokeW*0.5) + '\" />' +",
                    "                '<text x=\"' + cx + '\" y=\"' + (cy - fontSize*0.1) + '\" font-size=\"' + fontSize + '\" font-family=\"sans-serif\" text-anchor=\"middle\" fill=\"#333\">区画 ' + (i+1) + '</text>' +",
                    "                '<text x=\"' + cx + '\" y=\"' + (cy + fontSize*1.1) + '\" font-size=\"' + fontSize + '\" font-family=\"sans-serif\" text-anchor=\"middle\" fill=\"#333\">' + GeoUtils.m2ToHa(area.netArea).toFixed(4) + 'ha</text>' +",
                    "            '</g>';",
                    "            area.holes.forEach((hole, j) => {",
                    "                const hx = (hole.center.lng - p0.lng) / lonDegPerMeter;",
                    "                const hy = -(hole.center.lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "                svgLabels += '<g class=\"svg-draggable\" style=\"pointer-events:auto;\">' +",
                    "                    '<rect x=\"' + (hx - fontSize*3.5) + '\" y=\"' + (hy - fontSize*1.3) + '\" width=\"' + (fontSize*7) + '\" height=\"' + (fontSize*2.8) + '\" fill=\"#fff\" fill-opacity=\"0.75\" stroke=\"#A13D44\" stroke-width=\"' + (strokeW*0.5) + '\" />' +",
                    "                    '<text x=\"' + hx + '\" y=\"' + (hy - fontSize*0.1) + '\" font-size=\"' + fontSize + '\" font-family=\"sans-serif\" text-anchor=\"middle\" fill=\"#A13D44\">除地 ' + (j+1) + '</text>' +",
                    "                    '<text x=\"' + hx + '\" y=\"' + (hy + fontSize*1.1) + '\" font-size=\"' + fontSize + '\" font-family=\"sans-serif\" text-anchor=\"middle\" fill=\"#A13D44\">' + GeoUtils.m2ToHa(hole.area).toFixed(4) + 'ha</text>' +",
                    "                '</g>';",
                    "            });",
                    "        });",
                    "        if(APP_DATA.customLines) {",
                    "            APP_DATA.customLines.forEach(l => {",
                    "                const pts = l.latlngs.map(p => ((p[1] - p0.lng) / lonDegPerMeter) + ',' + (-(p[0] - p0.lat) / GeoUtils.LAT_DEG_PER_METER)).join(' ');",
                    "                const w = (l.weight || 2) * (strokeW / 2);",
                    "                const c = l.color || '#333333';",
                    "                const dash = l.dashArray ? ' stroke-dasharray=\"' + l.dashArray + '\"' : '';",
                    "                svgInner += '<g><polyline points=\"' + pts + '\" fill=\"none\" stroke=\"#fff\" stroke-width=\"' + (w + strokeW*2) + '\" stroke-linecap=\"round\" stroke-linejoin=\"round\" /><polyline style=\"pointer-events:auto;\" points=\"' + pts + '\" fill=\"none\" stroke=\"' + c + '\" stroke-width=\"' + w + '\" stroke-linecap=\"round\" stroke-linejoin=\"round\"' + dash + ' /></g>';",
                    "            });",
                    "        }",
                    "        APP_DATA.edges.forEach(e => {",
                    "            const p1 = localPoints[e.from], p2 = localPoints[e.to];",
                    "            if (p1 && p2) { svgInner += '<g><line x1=\"' + p1.x + '\" y1=\"' + p1.y + '\" x2=\"' + p2.x + '\" y2=\"' + p2.y + '\" stroke=\"#fff\" stroke-width=\"' + (strokeW*3) + '\" stroke-linecap=\"round\" stroke-linejoin=\"round\" /><line style=\"pointer-events:auto;\" x1=\"' + p1.x + '\" y1=\"' + p1.y + '\" x2=\"' + p2.x + '\" y2=\"' + p2.y + '\" stroke=\"' + COLORS.line + '\" stroke-width=\"' + strokeW + '\" stroke-linecap=\"round\" stroke-linejoin=\"round\" /></g>'; }",
                    "        });",
                    "        APP_DATA.points.forEach(p => {",
                    "            const lp = localPoints[p.id];",
                    "            svgInner += '<g><circle cx=\"' + lp.x + '\" cy=\"' + lp.y + '\" r=\"' + (radius + strokeW*1.2) + '\" fill=\"#fff\" /><circle style=\"pointer-events:auto;\" cx=\"' + lp.x + '\" cy=\"' + lp.y + '\" r=\"' + radius + '\" fill=\"#fff\" stroke=\"' + COLORS.pointBorder + '\" stroke-width=\"' + (strokeW * 0.8) + '\" /></g>';",
                    "            svgInner += '<g class=\"svg-draggable\" data-pid=\"' + p.id + '\" style=\"pointer-events:auto;\"><text x=\"' + (lp.x + radius*1.5) + '\" y=\"' + (lp.y - radius*1.5) + '\" font-size=\"' + (fontSize*0.9) + '\" font-family=\"sans-serif\" fill=\"#333\" stroke=\"#fff\" stroke-width=\"' + (strokeW*1.5) + '\" stroke-linejoin=\"round\" paint-order=\"stroke\">' + lp.name + '</text></g>';",
                    "        });",
                    "        svgInner += svgLabels;",
                    "        if(APP_DATA.customTexts) {",
                    "            APP_DATA.customTexts.forEach(t => {",
                    "                const x = (t.lng - p0.lng) / lonDegPerMeter;",
                    "                const y = -(t.lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "                const fs = (t.fontSize || 16) * (strokeW / 4);",
                    "                const color = t.color || '#000000';",
                    "                const rot = t.rotation || 0;",
                    "                const lines = t.text.split('\\n');",
                    "                let textSvg = '';",
                    "                lines.forEach((line, idx) => {",
                    "                    textSvg += '<text x=\"0\" y=\"' + (idx * fs * 1.5) + '\" font-size=\"' + fs + '\" font-family=\"sans-serif\" font-weight=\"bold\" fill=\"' + color + '\" stroke=\"#fff\" stroke-width=\"' + (strokeW * 0.5) + '\" paint-order=\"stroke\">' + line + '</text>';",
                    "                });",
                    "                svgInner += '<g class=\"svg-draggable\" data-cid=\"' + t.id + '\" style=\"pointer-events:auto;\" transform=\"translate(' + x + ',' + y + ') rotate(' + rot + ')\">' + textSvg + '</g>';",
                    "            });",
                    "        }",
                    "        let svgHtml = '';",
                    "        if (els.chkBgMap.checked) {",
                    "            const marginPx = 10 * 3.7795;",
                    "            let cw = paperW_px - marginPx * 2, ch = paperH_px - marginPx * 2;",
                    "            let cl = marginPx - (paperW_px - svgW_px) / 2, ct = marginPx - (paperH_px - svgH_px) / 2;",
                    "            if (positions['map-cropper']) {",
                    "                cw = positions['map-cropper'].w;",
                    "                ch = positions['map-cropper'].h;",
                    "                cl = positions['map-cropper'].l;",
                    "                ct = positions['map-cropper'].t;",
                    "            }",
                    "            svgHtml += '<div id=\"map-cropper\" class=\"map-cropper\" style=\"position:absolute; top:' + ct + 'px; left:' + cl + 'px; width:' + cw + 'px; height:' + ch + 'px; z-index:0; background:rgba(0,0,0,0.01); pointer-events:auto;\">';\n" +
                    "            svgHtml += '<div style=\"position:absolute; top:0; left:0; width:100%; height:100%; overflow:hidden;\">';\n" +
                    "            svgHtml += '<div id=\"bg-map-inner\" style=\"position:absolute; top:' + (-ct - 2000) + 'px; left:' + (-cl - 2000) + 'px; width:' + (svgW_px + 4000) + 'px; height:' + (svgH_px + 4000) + 'px; pointer-events:none;\"></div>';",
                    "            svgHtml += '</div>';",
                    "            svgHtml += '<div class=\"resize-handle n\" data-dir=\"n\"></div><div class=\"resize-handle s\" data-dir=\"s\"></div><div class=\"resize-handle w\" data-dir=\"w\"></div><div class=\"resize-handle e\" data-dir=\"e\"></div>';",
                    "            svgHtml += '<div class=\"resize-handle nw\" data-dir=\"nw\"></div><div class=\"resize-handle ne\" data-dir=\"ne\"></div><div class=\"resize-handle sw\" data-dir=\"sw\"></div><div class=\"resize-handle se\" data-dir=\"se\"></div>';",
                    "            svgHtml += '</div>';",
                    "        }",
                    "        svgHtml += '<svg width=\"' + svgW_px + 'px\" height=\"' + svgH_px + 'px\" viewBox=\"' + viewBox + '\" style=\"position:relative; z-index:1; overflow:visible; pointer-events:none;\">' + svgInner + '</svg>';",
                    "        let totalLength = 0;",
                    "        APP_DATA.edges.forEach(e => {",
                    "            const p1 = APP_DATA.points.find(p=>p.id===e.from), p2 = APP_DATA.points.find(p=>p.id===e.to);",
                    "            if(p1 && p2) totalLength += Math.sqrt(Math.pow((p2.lng - p1.lng) / GeoUtils.getLonDegPerMeter((p1.lat + p2.lat) / 2), 2) + Math.pow((p2.lat - p1.lat) / GeoUtils.LAT_DEG_PER_METER, 2));",
                    "        });",
                    "        if (wrapLimit === 0) wrapLimit = APP_DATA.points.length || 1;",
                    "        let tableHtml = '<div style=\"display:flex; gap:10px; background:transparent; align-items:flex-start;\">';",
                    "        for (let i = 0; i < APP_DATA.points.length; i += wrapLimit) {",
                    "            const chunk = APP_DATA.points.slice(i, i + wrapLimit);",
                    "            tableHtml += '<div class=\"pl-box\"><div class=\"pl-table-title\">成 果 表</div><table class=\"pl-table\">' +",
                    "                '<thead><tr><th style=\"background:transparent; min-width:80px; padding:3px 8px;\">測点名</th><th style=\"background:transparent; min-width:140px; padding:3px 8px;\">緯度(X)</th><th style=\"background:transparent; min-width:140px; padding:3px 8px;\">経度(Y)</th></tr></thead>' +",
                    "                '<tbody>' + chunk.map(p => '<tr><td>' + p.name + '</td><td style=\"text-align:right;\">' + p.lat.toFixed(8) + '</td><td style=\"text-align:right;\">' + p.lng.toFixed(8) + '</td></tr>').join('') + '</tbody></table></div>';",
                    "        }",
                    "        tableHtml += '</div>';",
                    "        let attrRows = APP_DATA.attributes.map(a => '<tr><th style=\"background:#f0f0f0; width:80px;\">' + a.name + '</th><td style=\"width:150px;\">' + a.value + '</td></tr>').join('');",
                    "        attrRows += '<tr><th style=\"background:#f0f0f0;\">縮尺</th><td>1 / ' + scaleVal.toLocaleString() + '</td></tr>';",
                    "        const attrHtml = '<div class=\"pl-box\"><table class=\"pl-attr-table\">' + attrRows + '</table></div>';",
                    "        let areaRows = APP_DATA.areas.map((a, idx) => {",
                    "            let row = '<tr><td>区画 ' + (idx+1) + '</td><td style=\"text-align:right;\">' + GeoUtils.m2ToHa(a.netArea).toFixed(4) + ' ha</td></tr>';",
                    "            if (a.holes.length > 0) row += a.holes.map((h, j) => '<tr><td style=\"padding-left:15px; color:#c00;\">(内 除地' + (j+1) + '</td><td style=\"text-align:right; color:#c00;\">' + GeoUtils.m2ToHa(h.area).toFixed(4) + ' ha)</td></tr>').join('');",
                    "            return row;",
                    "        }).join('');",
                    "        let totalArea = APP_DATA.areas.reduce((sum, a) => sum + GeoUtils.m2ToHa(a.netArea), 0);",
                    "        areaRows += '<tr style=\"border-top:1px solid #333; font-weight:bold;\"><td>合計</td><td style=\"text-align:right;\">' + totalArea.toFixed(4) + ' ha</td></tr>';",
                    "        const areaHtml = '<div class=\"pl-box\"><div class=\"pl-table-title\">面 積 表</div><table class=\"pl-table\" style=\"min-width:180px;\">' + areaRows + '</table></div>';",
                    "        const summaryHtml = '<div class=\"pl-box pl-summary-text\" style=\"padding: 5px 10px; font-size: 13px;\">面積合計: ' + totalArea.toFixed(4) + 'ha     測線長合計: ' + totalLength.toFixed(1) + 'm</div>';",
                    "        const compassHtml = '<div style=\"text-align:center; font-weight:bold; font-family:sans-serif; margin-bottom:-2px; font-size:18px; color:#333; text-shadow: -1.5px -1.5px 0 #fff, 1.5px -1.5px 0 #fff, -1.5px 1.5px 0 #fff, 1.5px 1.5px 0 #fff;\">N</div>' +",
                    "            '<svg width=\"30\" height=\"50\" viewBox=\"0 0 30 50\">' +",
                    "            '<g stroke=\"#fff\" stroke-width=\"5\" fill=\"none\" stroke-linejoin=\"round\" stroke-linecap=\"round\"><line x1=\"15\" y1=\"2\" x2=\"15\" y2=\"48\"/><line x1=\"5\" y1=\"35\" x2=\"25\" y2=\"35\"/><polyline points=\"15,2 25,18 8,25\"/></g>' +",
                    "            '<g stroke=\"#333\" stroke-width=\"2\" fill=\"none\" stroke-linejoin=\"round\" stroke-linecap=\"round\" style=\"pointer-events:auto;\"><line x1=\"15\" y1=\"2\" x2=\"15\" y2=\"48\"/><line x1=\"5\" y1=\"35\" x2=\"25\" y2=\"35\"/><polyline points=\"15,2 25,18 8,25\"/></g></svg>';",
                    "        const createPlElement = (id, content, defaultPosFn) => {",
                    "            const el = document.createElement('div'); el.className = 'print-draggable print-hover-outline'; el.id = id; el.innerHTML = content;",
                    "            el.style.zIndex = (id === 'pl-map') ? '0' : '1';",
                    "            el.setAttribute('data-scale', '1'); el.style.opacity = '0'; els.canvasWrap.appendChild(el);",
                    "            setTimeout(() => {",
                    "                const state = positions[id];",
                    "                if (state) {",
                    "                    el.style.left = state.left; el.style.top = state.top;",
                    "                    if (state.scale) { el.style.transform = 'scale(' + state.scale + ')'; el.setAttribute('data-scale', state.scale); }",
                    "                } else {",
                    "                    const b = el.getBoundingClientRect(); const p = els.canvas.getBoundingClientRect(); const pos = defaultPosFn(b, p);",
                    "                    el.style.left = pos.left + 'px'; el.style.top = pos.top + 'px';",
                    "                    if (pos.scale) { el.style.transform = 'scale(' + pos.scale + ')'; el.setAttribute('data-scale', pos.scale); }",
                    "                    positions[id] = { left: el.style.left, top: el.style.top, scale: pos.scale || 1 };",
                    "                }",
                    "                el.style.opacity = '1'; setupDraggable(el, id);",
                    "            }, 10);",
                    "        };",
                    "        createPlElement('pl-map', svgHtml, (b, p) => ({ left: (p.width - b.width) / 2, top: (p.height - b.height) / 2 }));",
                    "        createPlElement('pl-attr', attrHtml, () => ({ left: 20, top: 30 }));",
                    "        createPlElement('pl-area', areaHtml, (b, p) => {",
                    "            const attrEl = document.getElementById('pl-attr');",
                    "            const attrBottom = attrEl ? attrEl.offsetTop + attrEl.offsetHeight : 30;",
                    "            return { left: 20, top: attrBottom + 20 };",
                    "        });",
                    "        createPlElement('pl-survey', tableHtml, (b, p) => { let scale = 1; if (b.height > p.height - 60) scale = (p.height - 60) / b.height; return { left: Math.max(20, p.width - (b.width * scale) - 20), top: 30, scale: scale }; });",
                    "        createPlElement('pl-summary', summaryHtml, (b, p) => ({ left: 120, top: p.height - b.height - 30 }));",
                    "        createPlElement('pl-compass', compassHtml, (b, p) => ({ left: 50, top: p.height - b.height - 30 }));",
                    "        setupMapCropper();",
                    "        if (els.chkBgMap.checked) {",
                    "            setTimeout(() => {",
                    "                if (window.bgMapInstance) { window.bgMapInstance.remove(); window.bgMapInstance = null; }",
                    "                if (window.L) {",
                    "                    const z = Math.log2((360 * pxPerMeter) / (256 * lonDegPerMeter));",
                    "                    const centerX_m = minX + w / 2;",
                    "                    const centerY_m = minY + h / 2;",
                    "                    const centerLng = p0.lng + centerX_m * lonDegPerMeter;",
                    "                    const centerLat = p0.lat - centerY_m * GeoUtils.LAT_DEG_PER_METER;",
                    "                    window.bgMapInstance = window.L.map('bg-map-inner', { zoomControl: false, attributionControl: false, zoomSnap: 0 });",
                    "                    window.L.tileLayer(els.bgMapType.value, { maxZoom: 22, maxNativeZoom: 18 }).addTo(window.bgMapInstance);",
                    "                    window.bgMapInstance.setView([centerLat, centerLng], z, { animate: false });",
                    "                }",
                    "            }, 20);",
                    "        } else if (window.bgMapInstance) {",
                    "            window.bgMapInstance.remove();",
                    "            window.bgMapInstance = null;",
                    "        }",
                    "    }",
                    "    els.chkBgMap.addEventListener('change', () => {",
                    "        renderCanvas();",
                    "    });",
                    "    els.bgMapType.addEventListener('change', () => {",
                    "        renderCanvas();",
                    "    });",
                    "    function setupDraggable(el, id) {",
                    "        let startX, startY, initLeft, initTop;",
                    "        el.onmousedown = (e) => {",
                    "            if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON' || e.target.tagName === 'SELECT') return;",
                    "            if (e.target.closest('.svg-draggable')) return;",
                    "            e.stopPropagation(); e.preventDefault(); startX = e.clientX; startY = e.clientY; initLeft = el.offsetLeft; initTop = el.offsetTop;",
                    "            els.canvasWrap.querySelectorAll('.print-draggable').forEach(d => { if(d.id !== 'pl-map') d.style.zIndex = '1'; });",
                    "            if (id !== 'pl-map') el.style.zIndex = '10';",
                    "            const onMouseMove = (eMove) => { el.style.left = (initLeft + (eMove.clientX - startX) / currentViewScale) + 'px'; el.style.top = (initTop + (eMove.clientY - startY) / currentViewScale) + 'px'; };",
                    "            const onMouseUp = () => { document.removeEventListener('mousemove', onMouseMove); document.removeEventListener('mouseup', onMouseUp); if (!positions[id]) positions[id] = {}; positions[id].left = el.style.left; positions[id].top = el.style.top; };",
                    "            document.addEventListener('mousemove', onMouseMove); document.addEventListener('mouseup', onMouseUp);",
                    "        };",
                    "        el.addEventListener('wheel', (e) => {",
                    "            if (e.ctrlKey || e.metaKey || id === 'pl-map') return;",
                    "            e.stopPropagation();",
                    "            e.preventDefault(); let scale = parseFloat(el.getAttribute('data-scale')) || 1; scale += e.deltaY * -0.001; scale = Math.min(Math.max(0.3, scale), 5);",
                    "            el.style.transform = 'scale(' + scale + ')'; el.setAttribute('data-scale', scale);",
                    "            if (!positions[id]) positions[id] = {}; positions[id].scale = scale;",
                    "        }, {passive: false});",
                    "    }",
                    "    function setupMapCropper() {",
                    "        const cropper = document.getElementById('map-cropper');",
                    "        if(!cropper) return;",
                    "        const inner = document.getElementById('bg-map-inner');",
                    "        let isResizing = false, startX, startY, initL, initT, initW, initH, dir;",
                    "        const onMouseMove = (e) => {",
                    "            if (!isResizing) return;",
                    "            const dx = (e.clientX - startX) / currentViewScale;",
                    "            const dy = (e.clientY - startY) / currentViewScale;",
                    "            let l = initL, t = initT, w = initW, h = initH;",
                    "            if (dir.includes('n')) { t += dy; h -= dy; }",
                    "            if (dir.includes('s')) { h += dy; }",
                    "            if (dir.includes('w')) { l += dx; w -= dx; }",
                    "            if (dir.includes('e')) { w += dx; }",
                    "            cropper.style.left = l + 'px'; cropper.style.top = t + 'px'; cropper.style.width = w + 'px'; cropper.style.height = h + 'px';",
                    "            inner.style.left = (-l - 2000) + 'px'; inner.style.top = (-t - 2000) + 'px';",
                    "        };",
                    "        const onMouseUp = () => {",
                    "            isResizing = false; cropper.classList.remove('active');",
                    "            document.removeEventListener('mousemove', onMouseMove); document.removeEventListener('mouseup', onMouseUp);",
                    "            if (!positions['map-cropper']) positions['map-cropper'] = {};",
                    "            positions['map-cropper'] = { l: parseFloat(cropper.style.left), t: parseFloat(cropper.style.top), w: parseFloat(cropper.style.width), h: parseFloat(cropper.style.height) };",
                    "            if (window.bgMapInstance) window.bgMapInstance.invalidateSize();",
                    "        };",
                    "        cropper.onmousedown = (e) => {",
                    "            if(e.target.classList.contains('resize-handle')) {",
                    "                isResizing = true; dir = e.target.getAttribute('data-dir');",
                    "                e.stopPropagation(); e.preventDefault(); startX = e.clientX; startY = e.clientY;",
                    "                initL = parseFloat(cropper.style.left); initT = parseFloat(cropper.style.top); initW = parseFloat(cropper.style.width); initH = parseFloat(cropper.style.height);",
                    "                cropper.classList.add('active');",
                    "                document.addEventListener('mousemove', onMouseMove); document.addEventListener('mouseup', onMouseUp);",
                    "            }",
                    "        };",
                    "    }",
                    "    let activeSVGElem = null, ctmInverse = null, startTransformX = 0, startTransformY = 0, initialTransform = '';",
                    "    document.addEventListener('mousedown', (e) => {",
                    "        const draggableGroup = e.target.closest('.svg-draggable');",
                    "        if (draggableGroup) {",
                    "            e.stopPropagation(); e.preventDefault(); activeSVGElem = draggableGroup; const svg = activeSVGElem.closest('svg'); ctmInverse = svg.getScreenCTM().inverse();",
                    "            let p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; p = p.matrixTransform(ctmInverse);",
                    "            activeSVGElem.setAttribute('data-start-mx', p.x); activeSVGElem.setAttribute('data-start-my', p.y);",
                    "            const transform = activeSVGElem.getAttribute('transform') || '';",
                    "            startTransformX = 0; startTransformY = 0;",
                    "            initialTransform = transform.replace(/translate\\([^)]+\\)/, '').trim();",
                    "            const match = transform.match(/translate\\(([-\\d.]+)[,\\s]+([-\\d.]+)\\)/);",
                    "            if (match) { startTransformX = parseFloat(match[1]); startTransformY = parseFloat(match[2]); }",
                    "        }",
                    "    });",
                    "    document.addEventListener('mousemove', (e) => {",
                    "        if (activeSVGElem) {",
                    "            const svg = activeSVGElem.closest('svg'); let p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; p = p.matrixTransform(ctmInverse);",
                    "            const dx = (p.x - parseFloat(activeSVGElem.getAttribute('data-start-mx')));",
                    "            const dy = (p.y - parseFloat(activeSVGElem.getAttribute('data-start-my')));",
                    "            activeSVGElem.setAttribute('transform', 'translate(' + (startTransformX + dx) + ',' + (startTransformY + dy) + ') ' + initialTransform);",
                    "        }",
                    "    });",
                    "    document.addEventListener('mouseup', () => { activeSVGElem = null; });",
                    "    function exportHtmlFile() {",
                    "        const filename = els.filename.value || 'GNSStoGIS_Export';",
                    "        const paperSize = els.paperSize.value;",
                    "        const paperOrient = els.paperOrient.value;",
                    "        const cloneCanvas = els.canvasWrap.cloneNode(true);",
                    "        cloneCanvas.querySelectorAll('.print-draggable').forEach(el => el.classList.remove('print-hover-outline'));",
                    "        const sStart = '<scr' + 'ipt>'; const sEnd = '</scr' + 'ipt>';",
                    "        const htmlStr = [",
                    "            '<!DOCTYPE html>', '<html lang=\"ja\" translate=\"no\">', '<head>', '<meta charset=\"UTF-8\">', '<meta name=\"google\" content=\"notranslate\">', '<title>' + filename + '</title>',",
                    "            '<style>' + leafletCss + '</style>',",
                    "            '<script>' + leafletJs + '</scr' + 'ipt>',",
                    "            '<style>',",
                    "            '  body { margin: 0; padding: 0; font-family: \"Segoe UI\", Tahoma, Geneva, Verdana, sans-serif; background: #525659; display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; }',",
                    "            '  .print-canvas-container { position: relative; width: ' + els.canvasWrap.style.width + '; height: ' + els.canvasWrap.style.height + '; background: #fff; box-shadow: 0 4px 15px rgba(0,0,0,0.5); overflow: hidden; margin-top: 40px; margin-bottom: 40px; flex-shrink: 0; transform: none !important; }',",
                    "            '  .print-draggable { position: absolute; transform-origin: top left; }',",
                    "            '  .pl-table-title { background: #f0f0f0; padding: 3px 5px; font-weight: bold; font-size: 12px; border-bottom: 2px solid #333; text-align: center; color:#000; }',",
                    "            '  .pl-table { border-collapse: collapse; font-size: 12px; border-style: hidden; width: 100%; margin: 0; color:#000; }',",
                    "            '  .pl-table th, .pl-table td { border: 1px solid #333; padding: 2px 4px; white-space: nowrap; color:#000; text-align: center; font-weight: normal; }',",
                    "            '  .pl-table th { background: transparent; }',",
                    "            '  .pl-attr-table { width: 100%; margin: 0; border: none; border-collapse: collapse; font-size: 12px; color:#000; }',",
                    "            '  .pl-attr-table th, .pl-attr-table td { border: 1px solid #333; padding: 4px 6px; white-space: nowrap; color:#000; text-align: left; font-weight: normal; }',",
                    "            '  .pl-box { background: #fff; border: 2px solid #333; }',",
                    "            '  .svg-draggable { cursor: default; }',",
                    "            '  .instruction-bar { position: fixed; top: 0; left: 0; right: 0; background: rgba(40,40,40,0.95); color: white; padding: 10px; font-size: 14px; z-index: 1000; text-align: center; box-shadow: 0 2px 5px rgba(0,0,0,0.3); }',",
                    "            '  @media print {',",
                    "            '     @page { size: ' + paperSize + ' ' + paperOrient + '; margin: 0; }',",
                    "            '     body { background: #fff; display: block; min-height: auto; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',",
                    "            '     .print-canvas-container { box-shadow: none; margin: 0 !important; page-break-after: avoid; page-break-inside: avoid; transform: none !important; }',",
                    "            '     .instruction-bar { display: none !important; }',",
                    "            '  }',",
                    "            '</style>',",
                    "            '</head>', '<body>',",
                    "            '  <div class=\"instruction-bar\">💡 Ctrl+P（MacはCmd+P）でこの画面のまま印刷・PDF保存できます。</div>',",
                    "            '  <div class=\"print-canvas-container\">',",
                    "            cloneCanvas.innerHTML,",
                    "            '  </div>',",
                    "            '</body>', '</html>'",
                    "        ].join('\\n');",
                    "        const blob = new Blob([htmlStr], { type: 'text/html' });",
                    "        const url = URL.createObjectURL(blob);",
                    "        const a = document.createElement('a'); a.href = url; a.download = filename + '.html';",
                    "        a.click(); URL.revokeObjectURL(url);",
                    "    }",
                    "    let currentViewScale = 1;",
                    "    function updateZoom() {",
                    "        els.canvasWrap.style.transform = 'scale(' + currentViewScale + ')';",
                    "        document.getElementById('zoomLevel').textContent = Math.round(currentViewScale * 100) + '%';",
                    "        const diffHeight = els.canvasWrap.offsetHeight * (1 - currentViewScale);",
                    "        els.canvasWrap.style.marginBottom = (40 - diffHeight) + 'px';",
                    "    }",
                    "    document.getElementById('btnZoomIn').addEventListener('click', () => { currentViewScale = Math.min(currentViewScale + 0.1, 3.0); updateZoom(); });",
                    "    document.getElementById('btnZoomOut').addEventListener('click', () => { currentViewScale = Math.max(currentViewScale - 0.1, 0.2); updateZoom(); });",
                    "    document.getElementById('btnFitView').addEventListener('click', () => {",
                    "        const workspace = document.getElementById('workspace');",
                    "        const availableW = workspace.clientWidth - 80; const availableH = workspace.clientHeight - 80;",
                    "        const scaleW = availableW / els.canvasWrap.offsetWidth; const scaleH = availableH / els.canvasWrap.offsetHeight;",
                    "        currentViewScale = Math.max(0.1, Math.min(scaleW, scaleH, 3.0)); updateZoom();",
                    "    });",
                    "    els.workspace.addEventListener('wheel', (e) => {",
                    "        if (e.ctrlKey || e.metaKey) return;",
                    "        e.preventDefault();",
                    "        currentViewScale += e.deltaY * -0.001;",
                    "        currentViewScale = Math.max(0.1, Math.min(currentViewScale, 3.0));",
                    "        updateZoom();",
                    "    }, {passive: false});",
                    "    els.btnAutoScale.addEventListener('click', () => { calcAutoScale(); renderCanvas(); document.getElementById('btnFitView').click(); });",
                    "    els.paperSize.addEventListener('change', () => { renderCanvas(); document.getElementById('btnFitView').click(); });",
                    "    els.paperOrient.addEventListener('change', () => { renderCanvas(); document.getElementById('btnFitView').click(); });",
                    "    els.scale.addEventListener('change', () => { renderCanvas(); document.getElementById('btnFitView').click(); });",
                    "    els.tableWrap.addEventListener('change', renderCanvas);",
                    "    els.btnPrint.addEventListener('click', () => window.print());",
                    "    els.btnExport.addEventListener('click', exportHtmlFile);",
                    "    els.btnClose.addEventListener('click', () => window.close());",
                    "    calcAutoScale(); renderCanvas();",
                    "    setTimeout(() => document.getElementById('btnFitView').click(), 100);",
                    "    window.addEventListener('resize', () => { document.getElementById('btnFitView').click(); });",
                    "\n" +
                    "    const JGD2011_ZONES = [",
                    "        null,",
                    "        '+proj=tmerc +lat_0=33 +lon_0=129.5 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=33 +lon_0=131 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=132.1666666666667 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=33 +lon_0=133.5 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=134.3333333333333 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=136 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=137.1666666666667 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=138.5 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=36 +lon_0=139.8333333333333 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=40 +lon_0=140.8333333333333 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=44 +lon_0=140.25 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=44 +lon_0=142.25 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=44 +lon_0=144.25 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=26 +lon_0=142 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=26 +lon_0=127.5 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=26 +lon_0=124 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=26 +lon_0=131 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=20 +lon_0=136 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',",
                    "        '+proj=tmerc +lat_0=26 +lon_0=154 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs'",
                    "    ];",
                    "    class SimpleDxfWriter {",
                    "        constructor() {",
                    "            this.header = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$DWGCODEPAGE', '3', 'ANSI_932', '0', 'ENDSEC'];",
                    "            this.blocks = ['0', 'SECTION', '2', 'BLOCKS'];",
                    "            this.entities = ['0', 'SECTION', '2', 'ENTITIES'];",
                    "            this.currentSection = this.entities;",
                    "            this.blockCounter = 1;",
                    "            this.inBlock = false;",
                    "        }",
                    "        startGroup() {",
                    "            const blockName = 'GROUP_' + this.blockCounter++;",
                    "            this.blocks.push('0', 'BLOCK', '8', '0', '2', blockName, '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', blockName);",
                    "            this.currentSection = this.blocks;",
                    "            this.currentBlockName = blockName;",
                    "            this.inBlock = true;",
                    "        }",
                    "        endGroup() {",
                    "            if (!this.inBlock) return;",
                    "            this.blocks.push('0', 'ENDBLK', '8', '0');",
                    "            this.entities.push('0', 'INSERT', '8', '0', '2', this.currentBlockName, '10', '0.0', '20', '0.0', '30', '0.0');",
                    "            this.currentSection = this.entities;",
                    "            this.inBlock = false;",
                    "        }",
                    "        addLine(x1, y1, x2, y2, color=256) {",
                    "            this.currentSection.push('0', 'LINE', '8', '0', '62', color, '10', x1.toFixed(4), '20', y1.toFixed(4), '30', '0.0', '11', x2.toFixed(4), '21', y2.toFixed(4), '31', '0.0');",
                    "        }",
                    "        addPolyline(pts, closed, color=256) {",
                    "            if (pts.length < 2) return;",
                    "            for (let i=0; i<pts.length - 1; i++) {",
                    "                this.addLine(pts[i].x, pts[i].y, pts[i+1].x, pts[i+1].y, color);",
                    "            }",
                    "            if (closed && pts.length > 2) {",
                    "                this.addLine(pts[pts.length-1].x, pts[pts.length-1].y, pts[0].x, pts[0].y, color);",
                    "            }",
                    "        }",
                    "        addSolid(x1, y1, x2, y2, x3, y3, x4, y4, color=255) {",
                    "            this.currentSection.push('0', 'SOLID', '8', '0', '62', color,",
                    "                '10', x1.toFixed(4), '20', y1.toFixed(4), '30', '0.0',",
                    "                '11', x2.toFixed(4), '21', y2.toFixed(4), '31', '0.0',",
                    "                '12', x3.toFixed(4), '22', y3.toFixed(4), '32', '0.0',",
                    "                '13', x4.toFixed(4), '23', y4.toFixed(4), '33', '0.0');",
                    "        }",
                    "        addText(text, alignX, y, height, color=256, align='L', angle=0) {",
                    "            const safeText = String(text).replace(/[\\n\\r]/g, ' ');",
                    "            let baseX = alignX;",
                    "            if (align === 'C' || align === 'R') {",
                    "                let tw = 0;",
                    "                for(let i=0; i<safeText.length; i++) { tw += (safeText.charCodeAt(i) > 255) ? height : (height * 0.55); }",
                    "                if (align === 'C') baseX = alignX - tw / 2; else baseX = alignX - tw;",
                    "            }",
                    "            this.currentSection.push('0', 'TEXT', '8', '0', '62', color, '10', baseX.toFixed(4), '20', y.toFixed(4), '40', height.toFixed(4), '1', safeText);",
                    "            if (angle !== 0) this.currentSection.push('50', angle.toFixed(4));",
                    "            if (align === 'C') {",
                    "                this.currentSection.push('72', '1', '73', '0', '11', alignX.toFixed(4), '21', y.toFixed(4));",
                    "            } else if (align === 'R') {",
                    "                this.currentSection.push('72', '2', '73', '0', '11', alignX.toFixed(4), '21', y.toFixed(4));",
                    "            }",
                    "        }",
                    "        addCircle(x, y, radius, color=256) {",
                    "            this.currentSection.push('0', 'CIRCLE', '8', '0', '62', color, '10', x.toFixed(4), '20', y.toFixed(4), '30', '0.0', '40', radius.toFixed(4));",
                    "        }",
                    "        toString() {",
                    "            this.blocks.push('0', 'ENDSEC');",
                    "            this.entities.push('0', 'ENDSEC');",
                    "            return [...this.header, ...this.blocks, ...this.entities, '0', 'EOF'].join('\\r\\n');",
                    "        }",
                    "    }",
                    "    document.getElementById('btnExportDxf').addEventListener('click', () => {",
                    "        const zoneVal = document.getElementById('dxfZone').value;",
                    "        let minLat = Infinity, minLng = Infinity;",
                    "        const updateMin = (lat, lng) => { if (lat < minLat) minLat = lat; if (lng < minLng) minLng = lng; };",
                    "        if (APP_DATA.points) APP_DATA.points.forEach(p => updateMin(p.lat, p.lng));",
                    "        if (APP_DATA.customLines) APP_DATA.customLines.forEach(l => l.latlngs.forEach(c => updateMin(c[0] !== undefined ? c[0] : c.lat, c[1] !== undefined ? c[1] : c.lng)));",
                    "        if (APP_DATA.areas) APP_DATA.areas.forEach(a => a.coords.forEach(c => updateMin(c[0], c[1])));",
                    "        let p0 = {lat: 35, lng: 139};",
                    "        if (minLat !== Infinity) p0 = {lat: minLat, lng: minLng};",
                    "        let zoneIndex = 0;",
                    "        if (zoneVal === 'auto') {",
                    "            const lat = p0.lat, lng = p0.lng;",
                    "            if (lat < 30) {",
                    "                if (lng > 150) zoneIndex = 19; else if (lng > 140) zoneIndex = 14; else if (lng > 133) zoneIndex = 18; else if (lng > 129) zoneIndex = 17; else if (lng > 126) zoneIndex = 15; else zoneIndex = 16;",
                    "            } else if (lat < 33) {",
                    "                if (lng > 133) zoneIndex = 14; else if (lng > 131) zoneIndex = 3; else if (lng > 129) zoneIndex = 2; else zoneIndex = 1;",
                    "            } else if (lat < 36) {",
                    "                if (lng > 139) zoneIndex = 9; else if (lng > 137.5) zoneIndex = 8; else if (lng > 136) zoneIndex = 7; else if (lng > 134) zoneIndex = 6; else if (lng > 132.5) zoneIndex = 5; else zoneIndex = 4;",
                    "            } else if (lat < 40) {",
                    "                if (lng > 140.5) zoneIndex = 10; else if (lng > 139.5) zoneIndex = 9; else if (lng > 138.5) zoneIndex = 8; else zoneIndex = 7;",
                    "            } else if (lat < 44) {",
                    "                if (lng > 142.5) zoneIndex = 13; else if (lng > 141) zoneIndex = 12; else if (lng > 139.5) zoneIndex = 11; else zoneIndex = 10;",
                    "            } else {",
                    "                if (lng > 142.5) zoneIndex = 13; else if (lng > 141) zoneIndex = 12; else zoneIndex = 11;",
                    "            }",
                    "        } else {",
                    "            zoneIndex = parseInt(zoneVal);",
                    "        }",
                    "        const dxf = new SimpleDxfWriter();",
                    "        const LAT_DEG_PER_METER = 1 / 111111;",
                    "        const lonDegPerMeter = LAT_DEG_PER_METER / Math.cos(p0.lat * Math.PI / 180);",
                    "        const exportUnit = document.getElementById('dxfExportUnit') ? document.getElementById('dxfExportUnit').value : 'paper_mm';\n" +
                    "        const dxfScale = (exportUnit === 'mm') ? 1000 : 1;\n" +
                    "        const targetScale = parseFloat(document.getElementById('scale').value || 1000);",
                    "        const textScaleFactor = (exportUnit === 'paper_mm') ? 1 : ((targetScale / 1000) * 1.5 * dxfScale);\n" +
                    "        const paperSize = document.getElementById('paperSize').value;",
                    "        const paperOrient = document.getElementById('paperOrient').value;",
                    "        const paperDims = { 'A4': [210, 297], 'A3': [297, 420], 'A2': [420, 594], 'A1': [594, 841], 'A0': [841, 1189] };",
                    "        let [paperW_mm, paperH_mm] = paperDims[paperSize] || [210, 297];",
                    "        if (paperOrient === 'landscape') { const tmp = paperW_mm; paperW_mm = paperH_mm; paperH_mm = tmp; }",
                    "        const paperW_px = paperW_mm * 3.7795;",
                    "        const paperH_px = paperH_mm * 3.7795;",
                    "        ",
                    "        let minXHtml = Infinity, maxXHtml = -Infinity, minYHtml = Infinity, maxYHtml = -Infinity;",
                    "        const updateBoundsHtml = (lat, lng) => {",
                    "            const x = (lng - p0.lng) / lonDegPerMeter;",
                    "            const y = -(lat - p0.lat) / GeoUtils.LAT_DEG_PER_METER;",
                    "            if (x < minXHtml) minXHtml = x; if (x > maxXHtml) maxXHtml = x;",
                    "            if (y < minYHtml) minYHtml = y; if (y > maxYHtml) maxYHtml = y;",
                    "        };",
                    "        if (APP_DATA.points) APP_DATA.points.forEach(p => updateBoundsHtml(p.lat, p.lng));",
                    "        if (APP_DATA.customLines) APP_DATA.customLines.forEach(l => l.latlngs.forEach(c => updateBoundsHtml(c[0] !== undefined ? c[0] : c.lat, c[1] !== undefined ? c[1] : c.lng)));",
                    "        if (APP_DATA.areas) APP_DATA.areas.forEach(a => a.coords.forEach(c => updateBoundsHtml(c[0], c[1])));",
                    "        if (minXHtml === Infinity) { minXHtml = 0; maxXHtml = 10; minYHtml = 0; maxYHtml = 10; }",
                    "        const wHtml = maxXHtml - minXHtml || 10;",
                    "        const hHtml = maxYHtml - minYHtml || 10;",
                    "        const padHtml = Math.max(wHtml, hHtml) * 0.05;",
                    "        ",
                    "        const pxPerMeter = (1000 / targetScale) * 3.7795;",
                    "        const svgW_px = (wHtml + padHtml*2) * pxPerMeter;",
                    "        const svgH_px = (hHtml + padHtml*2) * pxPerMeter;",
                    "        ",
                    "        let scaleRatio = 1;",
                     "        if (svgW_px > paperW_px || svgH_px > paperH_px) {",
                     "            scaleRatio = Math.min(paperW_px / svgW_px, paperH_px / svgH_px);",
                     "        }",
                    "        const cx = paperW_px / 2 - (svgW_px * scaleRatio) / 2;",
                    "        const cy = paperH_px / 2 - (svgH_px * scaleRatio) / 2;",
                    "        const llToDxf = (lat, lng) => {\n" +
                    "            let px, py;\n" +
                    "            if (zoneIndex >= 1 && zoneIndex <= 19) {\n" +
                    "                const projDef = JGD2011_ZONES[zoneIndex];\n" +
                    "                const coords = proj4(projDef, [lng, lat]);\n" +
                    "                px = coords[0]; py = coords[1];\n" +
                    "            } else {\n" +
                    "                px = (lng - p0.lng) / lonDegPerMeter;\n" +
                    "                py = (lat - p0.lat) / LAT_DEG_PER_METER;\n" +
                    "            }\n" +
                    "            if (exportUnit === 'paper_mm') {\n" +
                    "                const cssPxX = (px - (minXHtml - padHtml)) * pxPerMeter;\n" +
                    "                const cssPxY = (-py - (minYHtml - padHtml)) * pxPerMeter;\n" +
                    "                const paper_x = cx + cssPxX * scaleRatio;\n" +
                    "                const paper_y = cy + cssPxY * scaleRatio;\n" +
                    "                return { x: paper_x / 3.7795, y: (paperH_px - paper_y) / 3.7795 };\n" +
                    "            }\n" +
                    "            return { x: px * dxfScale, y: py * dxfScale };\n" +
                    "        };\n" +

                    "        if (APP_DATA.areas) { APP_DATA.areas.forEach((area, i) => {",
                    "            const pts = area.coords.map(c => llToDxf(c[0], c[1]));",
                    "            dxf.addPolyline(pts, true, 3);",
"            if(area.center) {",
                    "                const ac = llToDxf(area.center.lat, area.center.lng);",
                    "                const t1 = '区画 ' + (i+1);",
                    "                const t2 = (Math.round(((area.netArea / 10000) + Number.EPSILON) * 10000) / 10000).toFixed(4) + ' ha';",
                    "                const th = 2.5 * textScaleFactor;",
                    "                dxf.addText(t1, ac.x, ac.y + th*1.0, th, 3, 'C');",
                    "                dxf.addText(t2, ac.x, ac.y - th*0.5, th, 3, 'C');",
                    "                const boxTop = ac.y + th * 2.2;",
                    "                const boxBottom = ac.y - th * 0.7;",
                    "                const boxHalfW = (Math.max(t1.length * 1.5, t2.length * 0.8) * th) / 2 + th * 0.5;",
                    "                const boxLeft = ac.x - boxHalfW;",
                    "                const boxRight = ac.x + boxHalfW;",
                    "                dxf.addPolyline([{x: boxLeft, y: boxTop}, {x: boxRight, y: boxTop}, {x: boxRight, y: boxBottom}, {x: boxLeft, y: boxBottom}], true, 3);",
                    "            }",
"            if (area.holes) { area.holes.forEach((hole, j) => {",
                    "                const hpts = hole.coords.map(c => llToDxf(c[0], c[1]));",
                    "                dxf.addPolyline(hpts, true, 3);",
                    "                if (hole.center) {",
                    "                    const hc = llToDxf(hole.center.lat, hole.center.lng);",
                    "                    const ht1 = '(内 除地' + (j+1) + ')';",
                    "                    const ht2 = (Math.round(((hole.area / 10000) + Number.EPSILON) * 10000) / 10000).toFixed(4) + ' ha';",
                    "                    const th = 2.5 * textScaleFactor;",
                    "                    dxf.addText(ht1, hc.x, hc.y + th*1.0, th, 1, 'C');",
                    "                    dxf.addText(ht2, hc.x, hc.y - th*0.5, th, 1, 'C');",
                    "                    const boxTop = hc.y + th * 2.2;",
                    "                    const boxBottom = hc.y - th * 0.7;",
                    "                    const boxHalfW = (Math.max(ht1.length * 1.2, ht2.length * 0.8) * th) / 2 + th * 0.5;",
                    "                    const boxLeft = hc.x - boxHalfW;",
                    "                    const boxRight = hc.x + boxHalfW;",
                    "                    dxf.addPolyline([{x: boxLeft, y: boxTop}, {x: boxRight, y: boxTop}, {x: boxRight, y: boxBottom}, {x: boxLeft, y: boxBottom}], true, 1);",
                    "                }",
                    "            }); }",
                    "        }); }",
                    "        if (APP_DATA.edges) { APP_DATA.edges.forEach(edge => {",
                    "            const p1 = APP_DATA.points.find(p => p.id === edge.from);",
                    "            const p2 = APP_DATA.points.find(p => p.id === edge.to);",
                    "            if (p1 && p2) {",
                    "                const dp1 = llToDxf(p1.lat, p1.lng);",
                    "                const dp2 = llToDxf(p2.lat, p2.lng);",
                    "                dxf.addLine(dp1.x, dp1.y, dp2.x, dp2.y, 7);",
                    "            }",
                    "        }); }",
                    "        if (APP_DATA.customLines) { APP_DATA.customLines.forEach(line => {",
                    "            const pts = line.latlngs.map(c => llToDxf(c[0] !== undefined ? c[0] : c.lat, c[1] !== undefined ? c[1] : c.lng));",
                    "            dxf.addPolyline(pts, false, 7);",
                    "        }); }",
                    "        const radius_m = 1.0 * textScaleFactor;",
                    "        if (APP_DATA.points) { APP_DATA.points.forEach(p => {",
                    "            const dp = llToDxf(p.lat, p.lng);",
                    "            dxf.addCircle(dp.x, dp.y, radius_m, 1);",
                    "            const th = 2.5 * textScaleFactor;",
                    "            const text_x_m = dp.x + radius_m * 1.5;",
                    "            const text_y_m = dp.y + radius_m * 1.5;",
                    "            const bw = String(p.name).length * th * 0.9;",
                    "            dxf.addText(p.name, text_x_m, text_y_m, th, 7);",
                    "        }); }",
                    "        if (APP_DATA.customTexts) { APP_DATA.customTexts.forEach(t => {",
                    "            const dp = llToDxf(t.lat, t.lng);",
                    "            const angle = parseFloat(t.rotation) || 0;",
                    "            const th = (parseInt(t.fontSize) || 16) * textScaleFactor * 0.15;",
                    "            dxf.addText(t.text, dp.x, dp.y, th, 7, 'L', angle);",
                    "        }); }",
                    "",
                    "        ",
                    "        const pxToDxfMap = (px, py) => {\n" +
                    "            if (exportUnit === 'paper_mm') {\n" +
                    "                return { x: px / 3.7795, y: (paperH_px - py) / 3.7795 };\n" +
                    "            }\n" +
                    "            const svgPx = (px - cx) / scaleRatio;\n" +
                    "            const svgPy = (py - cy) / scaleRatio;\n" +
                    "            const vx = minXHtml - padHtml + svgPx / pxPerMeter;\n" +
                    "            const vy = minYHtml - padHtml + svgPy / pxPerMeter;\n" +
                    "            const lat = p0.lat - vy * GeoUtils.LAT_DEG_PER_METER;\n" +
                    "            const lng = p0.lng + vx * lonDegPerMeter;\n" +
                    "            return llToDxf(lat, lng);\n" +
                    "        };\n" +
                    "",
                    "        const canvasWrapEl = document.getElementById('canvasWrap');",
                    "        if (canvasWrapEl) {",
"            const oldTransition = canvasWrapEl.style.transition;",
                    "            const oldTransform = canvasWrapEl.style.transform;",
                    "            canvasWrapEl.style.transition = 'none';",
                    "            canvasWrapEl.style.transform = 'none';",
                    "            void canvasWrapEl.offsetHeight;",
                    "            const canvasRect = canvasWrapEl.getBoundingClientRect();",
                    "            ",
                    "            // Draw Paper Boundary (color 8 = dark grey)",
                    "            const pTopLeft = pxToDxfMap(0, 0);",
                    "            const pTopRight = pxToDxfMap(paperW_px, 0);",
                    "            const pBottomRight = pxToDxfMap(paperW_px, paperH_px);",
                    "            const pBottomLeft = pxToDxfMap(0, paperH_px);",
                    "            dxf.addPolyline([pTopLeft, pTopRight, pBottomRight, pBottomLeft], true, 8);",
                    "            ",
                    "            const drawHtmlElement = (el, color, drawBox = true) => {",
                    "                const rect = el.getBoundingClientRect();",
                    "                const pxLeft = rect.left - canvasRect.left;",
                    "                const pxTop = rect.top - canvasRect.top;",
                    "                const pxRight = rect.right - canvasRect.left;",
                    "                const pxBottom = rect.bottom - canvasRect.top;",
                    "                ",
                    "                if (drawBox) {",
                    "                    const p1 = pxToDxfMap(pxLeft, pxTop);",
                    "                    const p2 = pxToDxfMap(pxRight, pxTop);",
                    "                    const p3 = pxToDxfMap(pxRight, pxBottom);",
                    "                    const p4 = pxToDxfMap(pxLeft, pxBottom);",
                    "                    dxf.addPolyline([p1, p2, p3, p4], true, color);",
                    "                }",
                    "                ",
                    "                if (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3) {",
                    "                    const text = el.innerText.trim();",
                    "                    if (text) {",
                    "                        const compStyle = window.getComputedStyle(el);",
                    "                        const fontSizePx = parseFloat(compStyle.fontSize);",
                    "                        const fontSizeMeters = (exportUnit === 'paper_mm') ? (fontSizePx / 3.7795) : ((fontSizePx / scaleRatio) / pxPerMeter * dxfScale);\n" +
                    "                        const textPxY = pxTop + (rect.height / 2); ",
                    "                        const textPxX = pxLeft + (rect.width / 2);",
                    "                        const tp = pxToDxfMap(textPxX, textPxY);",
                    "                        const textAlign = el.style.textAlign || compStyle.textAlign; let textX = tp.x; let alignFlag = 'C'; if (textAlign === 'left' || textAlign === 'start') { textX = pxToDxfMap(pxLeft + (parseFloat(compStyle.paddingLeft) || 0), textPxY).x; alignFlag = 'L'; } else if (textAlign === 'right' || textAlign === 'end') { textX = pxToDxfMap(pxRight - (parseFloat(compStyle.paddingRight) || 0), textPxY).x; alignFlag = 'R'; }",
                    "                        dxf.addText(text, textX, tp.y - fontSizeMeters * dxfScale * 0.35, fontSizeMeters * dxfScale, color, alignFlag);",
                    "                    }",
                    "                }",
                    "            };",
                    "",
            "            ['pl-attr', 'pl-area', 'pl-survey'].forEach(id => {",
            "                const elWrap = document.getElementById(id);",
            "                if (elWrap && elWrap.style.display !== 'none') {",
            "                    elWrap.querySelectorAll('.pl-table-title').forEach(el => drawHtmlElement(el, 7));",
            "                    elWrap.querySelectorAll('th, td').forEach(el => drawHtmlElement(el, 7));",
            "                }",
            "            });",
            "            const summaryWrap = document.getElementById('pl-summary');",
            "            if (summaryWrap && summaryWrap.style.display !== 'none') {",
                    "                const inner = summaryWrap.querySelector('.pl-summary-text'); if (inner) drawHtmlElement(inner, 7, false);",
            "            }",
                    "            ",
                    "            const compass = document.getElementById('pl-compass');",
                    "            if (compass && compass.style.display !== 'none') {",
                    "                const rect = compass.getBoundingClientRect();",
                    "                const pxLeft = rect.left - canvasRect.left;",
                    "                const pxTop = rect.top - canvasRect.top;",
                    "                const pxRight = rect.right - canvasRect.left;",
                    "                const pxBottom = rect.bottom - canvasRect.top;",
                    "                ",
                    "                const p1 = pxToDxfMap(pxLeft, pxBottom);",
                    "                const p2 = pxToDxfMap(pxRight, pxBottom);",
                    "                const pMidTop = pxToDxfMap((pxLeft + pxRight)/2, pxTop + 24);",
                    "                const pMidBottom = pxToDxfMap((pxLeft + pxRight)/2, pxBottom - 15);",
                    "                ",
                    "                dxf.addLine(p1.x, p1.y, pMidTop.x, pMidTop.y, 7);",
                    "                dxf.addLine(p2.x, p2.y, pMidTop.x, pMidTop.y, 7);",
                    "                dxf.addLine(p1.x, p1.y, pMidBottom.x, pMidBottom.y, 7);",
                    "                dxf.addLine(p2.x, p2.y, pMidBottom.x, pMidBottom.y, 7);",
                    "                ",
                    "                const textTp = pxToDxfMap((pxLeft + pxRight)/2, pxTop + 12);",
                    "                const fontSizeMeters = (exportUnit === 'paper_mm') ? (18 / 3.7795) : ((18 / scaleRatio) / pxPerMeter * dxfScale);\n" +
                    "                dxf.addText('N', textTp.x - fontSizeMeters*0.3, textTp.y, fontSizeMeters, 7);",
                    "            }",
                    "            ",
"            canvasWrapEl.style.transform = oldTransform;",
                    "            void canvasWrapEl.offsetHeight;",
                    "            canvasWrapEl.style.transition = oldTransition;",
                    "        }",
                    "",

                    "        const dxfStr = dxf.toString();",
                    "        const sjisArray = Encoding.convert(Encoding.stringToCode(dxfStr), { to: 'SJIS', from: 'UNICODE', type: 'array' });",
                    "        const blob = new Blob([new Uint8Array(sjisArray)], { type: 'application/dxf' });",
                    "        const url = URL.createObjectURL(blob);",
                    "        const a = document.createElement('a'); a.href = url;",
                    "        const fname = document.getElementById('filename') ? document.getElementById('filename').value : 'export';",
                    "        a.download = fname + '.dxf';",
                    "        a.click(); URL.revokeObjectURL(url);",
                    "    });",
                    "    ",
                    sEnd
                ].join('\n');


                win.document.write(htmlStr);
                win.document.close();
            }

}
