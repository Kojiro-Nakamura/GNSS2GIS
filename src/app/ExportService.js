import L from 'leaflet';
import leafletCss from 'leaflet/dist/leaflet.css?raw';
import leafletJs from 'leaflet/dist/leaflet.js?raw';
import encodingJs from 'encoding-japanese/encoding.min.js?raw';
import proj4Js from 'proj4/dist/proj4.js?raw';
import { GeoUtils } from '../utils/GeoUtils.js';
import { PolygonDetector } from '../utils/PolygonDetector.js';
import { APP_CONFIG } from '../config/constants.js';
import {
    LIMITS,
    sanitizeAppData,
    sanitizeFilename,
    sanitizeTileUrl
} from '../utils/SecurityUtils.js';
import {
    buildGeoJsonFeatureCollection,
    buildPreviewSVG,
    buildPrintLayoutHtml
} from '../utils/PrintExportBuilder.js';

export class ExportService {
    constructor(app) {
        this.app = app;
    }

    executeSaveJson() {
        const inputEl = document.getElementById('exportJsonFilename');
        const filename = sanitizeFilename(inputEl ? inputEl.value : '', this.app.getDefaultFilename());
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
            for (let i = 0; i < dataTransfer.items.length && files.length < LIMITS.MAX_FILES; i++) {
                const item = dataTransfer.items[i];
                if (item.kind === 'file') {
                    const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                    if (entry) {
                        promises.push(this.traverseFileTree(entry, files, 0));
                    } else {
                        const f = item.getAsFile();
                        if (f) files.push(f);
                    }
                }
            }
            await Promise.all(promises);
        } else if (dataTransfer.files) {
            for (let i = 0; i < dataTransfer.files.length && files.length < LIMITS.MAX_FILES; i++) {
                files.push(dataTransfer.files[i]);
            }
        }
        return files.slice(0, LIMITS.MAX_FILES);
    }

    traverseFileTree(item, files, depth = 0) {
        return new Promise((resolve) => {
            if (!item || depth > LIMITS.MAX_DIR_DEPTH || files.length >= LIMITS.MAX_FILES) {
                resolve();
                return;
            }
            if (item.isFile) {
                item.file(
                    (file) => {
                        if (files.length < LIMITS.MAX_FILES) {
                            files.push(file);
                        }
                        resolve();
                    },
                    () => resolve()
                );
            } else if (item.isDirectory) {
                const dirReader = item.createReader();
                const readAllEntries = () => {
                    if (files.length >= LIMITS.MAX_FILES) {
                        resolve();
                        return;
                    }
                    dirReader.readEntries(
                        async (entries) => {
                            if (!entries || entries.length === 0) {
                                resolve();
                            } else {
                                const promises = entries.map(entry => this.traverseFileTree(entry, files, depth + 1));
                                await Promise.all(promises);
                                readAllEntries();
                            }
                        },
                        () => resolve()
                    );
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
        const allJsonFiles = Array.from(files).filter(f => f && typeof f.name === 'string' && f.name.toLowerCase().endsWith('.json'));

        if (allJsonFiles.length === 0) {
            this.app.showToast('JSONファイルが含まれていません。');
            return;
        }

        const limitedFiles = allJsonFiles.slice(0, LIMITS.MAX_FILES);
        const oversizedCount = limitedFiles.filter(f => f.size > LIMITS.MAX_FILE_SIZE_BYTES).length;
        const jsonFiles = limitedFiles.filter(f => f.size <= LIMITS.MAX_FILE_SIZE_BYTES);

        if (jsonFiles.length === 0) {
            this.app.showToast('ファイルサイズが上限（10MB）を超えています。');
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
                    const parsed = JSON.parse(res.content);
                    const sanitized = sanitizeAppData(parsed);
                    if (sanitized) {
                        this.app.loadedFilesData.push({
                            filename: res.name,
                            ...sanitized
                        });
                    }
                } catch (e) {
                    console.error(`JSON parse error for ${res.name}:`, e);
                }
            });

            if (oversizedCount > 0) {
                this.app.showToast(`${oversizedCount}件のファイルがサイズ上限（10MB）を超えたためスキップされました。`);
            }

            if (this.app.loadedFilesData.length > 0) {
                this.showLoadPreviewModal();
            } else {
                this.app.showToast('有効なデータを含むファイルがありませんでした。');
            }
        } catch (error) {
            console.error('File reading error:', error);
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
        if (!data) return;
        this.app.pendingLoadData = data;

        const detector = new PolygonDetector(data.points, data.edges);
        const areas = detector.detect();

        this.app.els.previewMapContainer.innerHTML = this.generatePreviewSVG(data.points, data.edges, areas, data);

        let totalArea = 0;
        areas.forEach(a => totalArea += GeoUtils.m2ToHa(a.netArea));

        const infoEl = this.app.els.previewInfo;
        infoEl.innerHTML = '';

        const titleEl = document.createElement('div');
        titleEl.className = 'preview-meta-title';
        titleEl.textContent = data.filename;
        infoEl.appendChild(titleEl);

        const pillsEl = document.createElement('div');
        pillsEl.className = 'preview-meta-pills';

        const pillLabels = [
            `測点 ${data.points.length}点`,
            `結線 ${data.edges.length}本`,
            `区画 ${areas.length}件 (${totalArea.toFixed(4)} ha)`
        ];
        pillLabels.forEach(label => {
            const span = document.createElement('span');
            span.className = 'preview-pill';
            span.textContent = label;
            pillsEl.appendChild(span);
        });
        infoEl.appendChild(pillsEl);

        if (data.attributes && data.attributes.length > 0) {
            const validAttrs = data.attributes.filter(a => a.name || a.value);
            if (validAttrs.length > 0) {
                const attrStr = validAttrs.map(a => `${a.name}: ${a.value}`).join(' / ');
                const attrEl = document.createElement('div');
                attrEl.className = 'preview-meta-attrs';
                attrEl.title = attrStr;
                attrEl.textContent = `属性: ${attrStr}`;
                infoEl.appendChild(attrEl);
            }
        }
    }

    generatePreviewSVG(points, edges, areas, data = null) {
        return buildPreviewSVG(points, edges, areas, data);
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
        const inputEl = document.getElementById('exportGeoJsonFilename');
        const filename = sanitizeFilename(inputEl ? inputEl.value : '', this.app.getDefaultFilename());
        const geojson = buildGeoJsonFeatureCollection(this.app.state);

        const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${filename}.geojson`;
        a.click();
        URL.revokeObjectURL(url);
        this.app.showToast('GeoJSONを出力しました。');
    }

    openPrintLayoutWindow() {
        if (this.app.state.points.length === 0) return this.app.showToast('出力するデータがありません。');

        const win = window.open('', '_blank');
        if (!win) return this.app.showToast('ポップアップブロックを解除して、もう一度お試しください。');
        try {
            win.opener = null;
        } catch (_) {}

        const filename = sanitizeFilename(this.app.getDefaultFilename(), 'GNSStoGIS_Export');

        let currentTileUrl = APP_CONFIG.MAP.TILE_STD;
        if (this.app.map) {
            this.app.map.eachLayer(layer => {
                if (layer instanceof L.TileLayer && layer._url) {
                    currentTileUrl = layer._url;
                }
            });
        }
        currentTileUrl = sanitizeTileUrl(currentTileUrl);

        const exportData = {
            points: this.app.state.points,
            edges: this.app.state.edges,
            areas: this.app.state.areas,
            customTexts: this.app.state.customTexts,
            customLines: this.app.state.customLines,
            attributes: this.app.state.attributes,
            filename,
            bgMapUrl: currentTileUrl,
            isMapView: this.app.state.isMapView
        };

        const htmlStr = buildPrintLayoutHtml(exportData, {
            leafletCss,
            leafletJs,
            encodingJs,
            proj4Js
        });

        win.document.write(htmlStr);
        win.document.close();
    }
}
