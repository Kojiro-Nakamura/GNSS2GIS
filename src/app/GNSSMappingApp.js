import L from 'leaflet';
import { APP_CONFIG } from '../config/constants.js';
import { GeoUtils } from '../utils/GeoUtils.js';
import { PolygonDetector } from '../utils/PolygonDetector.js';
import { TableRenderer } from './TableRenderer.js';
import { ExportService } from './ExportService.js';
import { StateHistoryManager } from './StateHistoryManager.js';
import {
    escapeHtml,
    isValidLatLng,
    LIMITS,
    safeLocalStorageGet,
    safeLocalStorageSet,
    sanitizeDashArray,
    sanitizeFilename,
    sanitizeHexColor,
    sanitizeNumber,
    sanitizeString,
    sanitizeTsvCell
} from '../utils/SecurityUtils.js';

export class GNSSMappingApp {
            constructor() {
                // 前回設定値をロード
                this.defaultLineWeight = sanitizeNumber(safeLocalStorageGet('defaultLineWeight'), { min: 1, max: 20, fallback: 2 });
                this.defaultLineColor = sanitizeHexColor(safeLocalStorageGet('defaultLineColor'), '#333333');
                this.defaultLineStyle = sanitizeDashArray(safeLocalStorageGet('defaultLineStyle'));
                this.defaultTextFontSize = sanitizeNumber(safeLocalStorageGet('defaultTextFontSize'), { min: 10, max: 100, fallback: 16 });
                this.defaultTextColor = sanitizeHexColor(safeLocalStorageGet('defaultTextColor'), '#000000');

                this.tableRenderer = new TableRenderer(this);
                this.exportService = new ExportService(this);
                this.stateManager = new StateHistoryManager(this);
                this.state = {
                    points: [],
                    edges: [],
                    areas: [],
                    customLines: [],
                    customTexts: [],
                    mode: APP_CONFIG.MODES.LINE, // デフォルトモード
                    selectedPointId: null,
                    selectedItem: null, 
                    attributes: JSON.parse(JSON.stringify(APP_CONFIG.DEFAULT_ATTRIBUTES)),
                    isMapView: true,
                    activeTileLayer: null,
                    labelDisplay: 'all'
                };
                this.pointIdCounter = 1;
                this.map = null;
                this.layers = { 
                    polygons: L.featureGroup(), 
                    edges: L.featureGroup(), 
                    points: L.featureGroup(), 
                    customLines: L.featureGroup(),
                    customTexts: L.featureGroup(),
                    rubberBandBg: null,
                    rubberBand: null,
                    tempDrawLineBg: null,
                    tempDrawLine: null
                };
                this.pendingLoadData = null;
                this.loadedFilesData = [];

                this.history = [];
                this.historyIndex = -1;
                this.isUndoRedoing = false;

                // 各種ドラッグ・回転用
                this.isDraggingCustomLine = false;
                this.dragLineId = null;
                this.dragLineStartLatLng = null;
                this.dragLineOriginalLatLngs = null;

                this.isRotating = false;
                this.rotatingType = null;
                this.rotatingItem = null;
                this.rotatingStartAngle = 0;
                this.rotatingStartRotation = 0;
                this.rotatingLineOriginalLatLngs = null;
                this.rotatingCenter = null;
                this.rotatingCenterPx = null;

                this.isScalingCustomLine = false;
                this.scalingLineId = null;
                this.scalingCorner = null;
                this.scalingStartMouse = null;
                this.scalingCenter = null;
                this.scalingCenterPx = null;
                this.scalingOriginalLatLngs = null;
                this.scalingOriginalBaseLatLngs = null;

                this.hoveredPoint = null; // 吸着対象ポイント
                this.hoverHighlightMarker = null;

                // 右クリックでの画面ドラッグ用
                this.isRightDragging = false;
                this.rightDragMoved = false;
                this.rightDragStart = null;

                this.initDOM();
                this.initMap();
                this.initEvents();
                this.loadState(); 
            }

            initDOM() {
                const get = id => document.getElementById(id);
                this.els = {
                    sidebar: get('sidebar'),
                    btnToggleSidebar: get('btnToggleSidebar'),
                    btnSaveJson: get('btnSaveJson'),
                    btnLoadJson: get('btnLoadJson'), btnSurvey: get('btnSurvey'),
                    btnUndo: get('btnUndo'), btnRedo: get('btnRedo'),
                    btnFitBounds: get('btnFitBounds'), btnViewToggle: get('btnViewToggle'),
                    fileInputJson: get('fileInputJson'),
                    modeSelect: get('modeSelect'), modeAdd: get('modeAdd'), modeLine: get('modeLine'),
                    modeDrawLine: get('modeDrawLine'), modeAddText: get('modeAddText'),
                    btnPasteSurvey: get('btnPasteSurvey'), btnClear: get('btnClear'), btnDemoData: get('btnDemoData'), btnLocation: get('btnLocation'),
                    btnExport: get('btnExport'), btnExportHtml: get('btnExportHtml'), labelDisplaySelect: get('labelDisplaySelect'),
                    tableBody: get('tableBody'), areaResults: get('areaResults'), attrTableBody: get('attrTableBody'),
                    btnPasteAttr: get('btnPasteAttr'), btnCopyAttr: get('btnCopyAttr'),
                    attrPasteModal: get('attrPasteModal'), attrPasteArea: get('attrPasteArea'),
                    btnCancelAttrPaste: get('btnCancelAttrPaste'), btnApplyAttrPaste: get('btnApplyAttrPaste'),
                    surveyPasteModal: get('surveyPasteModal'), surveyPasteArea: get('surveyPasteArea'),
                    chkPastePolygon: get('chkPastePolygon'),
                    btnCancelSurveyPaste: get('btnCancelSurveyPaste'), btnApplySurveyPaste: get('btnApplySurveyPaste'),
                    btnCopySurvey: get('btnCopySurvey'),
                    loadPreviewModal: get('loadPreviewModal'), previewMapContainer: get('previewMapContainer'),
                    previewInfo: get('previewInfo'), previewFileList: get('previewFileList'), btnCancelLoad: get('btnCancelLoad'), btnApplyLoad: get('btnApplyLoad'),
                    exportJsonModal: get('exportJsonModal'), btnCancelExportJson: get('btnCancelExportJson'), btnApplyExportJson: get('btnApplyExportJson'),
                    exportGeoJsonModal: get('exportGeoJsonModal'), btnCancelExportGeoJson: get('btnCancelExportGeoJson'), btnApplyExportGeoJson: get('btnApplyExportGeoJson'),
                    addTextModal: get('addTextModal'), addTextArea: get('addTextArea'),
                    btnCancelAddText: get('btnCancelAddText'), btnApplyAddText: get('btnApplyAddText'),
                    editPanel: get('editPanel'), btnDeleteSelected: get('btnDeleteSelected'),
                    editPropText: get('editPropText'), editTextInput: get('editTextInput'),
                    editFontSize: get('editFontSize'), editFontSizeVal: get('editFontSizeVal'),
                    editTextColor: get('editTextColor'), editTextRotation: get('editTextRotation'), editTextRotationVal: get('editTextRotationVal'),
                    editPropLine: get('editPropLine'), editLineWeight: get('editLineWeight'), editLineWeightVal: get('editLineWeightVal'),
                    editLineColor: get('editLineColor'), editLineStyle: get('editLineStyle'), editLineRotation: get('editLineRotation'), editLineRotationVal: get('editLineRotationVal'),
                    modeInstructions: get('modeInstructions')
                };
            }

            initMap() {
                const customRenderer = L.canvas({ tolerance: 15 });
                
                let initialCenter = APP_CONFIG.MAP.DEFAULT_CENTER;
                const saved = safeLocalStorageGet(APP_CONFIG.STORAGE_KEY);
                if (saved) {
                    try {
                        const data = JSON.parse(saved);
                        if (data && Array.isArray(data.points) && data.points.length > 0) {
                            let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                            let validCount = 0;
                            data.points.forEach(p => {
                                if (!p || !isValidLatLng(p.lat, p.lng)) return;
                                validCount++;
                                if (p.lat < minLat) minLat = p.lat;
                                if (p.lat > maxLat) maxLat = p.lat;
                                if (p.lng < minLng) minLng = p.lng;
                                if (p.lng > maxLng) maxLng = p.lng;
                            });
                            if (validCount > 0) {
                                const cLat = (minLat + maxLat) / 2;
                                const cLng = (minLng + maxLng) / 2;
                                if (isValidLatLng(cLat, cLng)) {
                                    initialCenter = [cLat, cLng];
                                }
                            }
                        }
                    } catch (e) {}
                }

                this.map = L.map('mapContainer', { doubleClickZoom: false, maxZoom: 24, renderer: customRenderer })
                            .setView(initialCenter, APP_CONFIG.MAP.DEFAULT_ZOOM);
                
                const layers = {
                    "標準地図": L.tileLayer(APP_CONFIG.MAP.TILE_STD, { attribution: APP_CONFIG.MAP.ATTRIBUTION, maxNativeZoom: 18, maxZoom: 24 }),
                    "写真（オルソ）": L.tileLayer(APP_CONFIG.MAP.TILE_PHOTO, { attribution: APP_CONFIG.MAP.ATTRIBUTION, maxNativeZoom: 18, maxZoom: 24 }),
                    "淡色地図": L.tileLayer(APP_CONFIG.MAP.TILE_PALE, { attribution: APP_CONFIG.MAP.ATTRIBUTION, maxNativeZoom: 18, maxZoom: 24 })
                };
                
                layers["標準地図"].addTo(this.map);
                this.state.activeTileLayer = layers["標準地図"];
                L.control.layers(layers).addTo(this.map);
                
                this.map.on('baselayerchange', (e) => { if (this.state.isMapView) this.state.activeTileLayer = e.layer; });
                
                this.layers.polygons.addTo(this.map);
                this.layers.edges.addTo(this.map);
                this.layers.points.addTo(this.map);
                this.layers.customLines.addTo(this.map);
                this.layers.customTexts.addTo(this.map);
            }

            initEvents() {
                this._setupMapEvents();
                this._setupKeyboardEvents();
                this._setupToolbarEvents();
                this._setupModalEvents();
                this._setupDragAndDropEvents();
                this._setupEditPanelEvents();
                this.setMode(this.state.mode);
            }

            _setupMapEvents() {
                this.isMapDragging = false;
                this.isPointDragging = false;
                this.hasPointMoved = false; 
                this.isDrawingCustomLine = false;
                this.currentCustomLineLatLngs = [];
                
                this.map.on('dragstart', () => { this.isMapDragging = true; });
                this.map.on('dragend', () => { setTimeout(() => { this.isMapDragging = false; }, 100); });
                this.map.on('zoomend', () => { if (this.state.selectedItem) this._updateCustomItemsDrawings(); });

                // 右クリックドラッグによる画面移動
                const mapContainer = this.map.getContainer();
                mapContainer.addEventListener('contextmenu', e => {
                    if (this.isRightDragging || this.rightDragMoved) e.preventDefault();
                });

                mapContainer.addEventListener('mousedown', e => {
                    if (e.button === 2) {
                        this.isRightDragging = true;
                        this.rightDragMoved = false;
                        this.rightDragStart = { x: e.clientX, y: e.clientY };
                        mapContainer.style.cursor = 'grabbing';
                    } else if (e.target.classList.contains('rotation-handle')) {
                        // 回転ハンドルのドラッグ処理
                        e.stopPropagation();
                        e.preventDefault();
                        
                        const id = e.target.getAttribute('data-id');
                        const type = e.target.getAttribute('data-type');
                        
                        this.isRotating = true;
                        this.rotatingType = type;
                        this.map.dragging.disable();
                        
                        if (type === 'text') {
                            this.rotatingItem = this.state.customTexts.find(t => t.id === id);
                            if (this.rotatingItem) {
                                const centerLatLng = L.latLng(this.rotatingItem.lat, this.rotatingItem.lng);
                                this.rotatingCenterPx = this.map.latLngToContainerPoint(centerLatLng);
                            }
                        } else if (type === 'line') {
                            this.rotatingItem = this.state.customLines.find(l => l.id === id);
                            if (this.rotatingItem) {
                                if (!this.rotatingItem.baseLatLngs) {
                                    this.rotatingItem.baseLatLngs = JSON.parse(JSON.stringify(this.rotatingItem.latlngs));
                                }
                                let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                                this.rotatingItem.baseLatLngs.forEach(ll => {
                                    if (ll[0] < minLat) minLat = ll[0];
                                    if (ll[0] > maxLat) maxLat = ll[0];
                                    if (ll[1] < minLng) minLng = ll[1];
                                    if (ll[1] > maxLng) maxLng = ll[1];
                                });
                                const centerLat = (minLat + maxLat) / 2;
                                const centerLng = (minLng + maxLng) / 2;
                                this.rotatingCenter = { lat: centerLat, lng: centerLng };
                                
                                const centerLatLng = L.latLng(centerLat, centerLng);
                                this.rotatingCenterPx = this.map.latLngToContainerPoint(centerLatLng);
                            }
                        }
                    } else if (e.target.classList.contains('scale-handle')) {
                        // 拡縮ハンドルのドラッグ処理
                        e.stopPropagation();
                        e.preventDefault();

                        const id = e.target.getAttribute('data-id');
                        const corner = e.target.getAttribute('data-corner');
                        const item = this.state.customLines.find(l => l.id === id);
                        if (item) {
                            this.isScalingCustomLine = true;
                            this.scalingLineId = id;
                            this.scalingCorner = corner;
                            this.hasPointMoved = false;
                            this.map.dragging.disable();

                            if (!item.baseLatLngs) {
                                item.baseLatLngs = JSON.parse(JSON.stringify(item.latlngs));
                            }
                            this.scalingOriginalBaseLatLngs = JSON.parse(JSON.stringify(item.baseLatLngs));
                            this.scalingOriginalLatLngs = JSON.parse(JSON.stringify(item.latlngs));

                            let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                            item.baseLatLngs.forEach(ll => {
                                if (ll[0] < minLat) minLat = ll[0];
                                if (ll[0] > maxLat) maxLat = ll[0];
                                if (ll[1] < minLng) minLng = ll[1];
                                if (ll[1] > maxLng) maxLng = ll[1];
                            });
                            const centerLat = (minLat + maxLat) / 2;
                            const centerLng = (minLng + maxLng) / 2;
                            this.scalingCenter = { lat: centerLat, lng: centerLng };
                            const cPoint = this.map.latLngToContainerPoint(L.latLng(centerLat, centerLng));
                            const rect = mapContainer.getBoundingClientRect();
                            this.scalingCenterPx = { x: cPoint.x + rect.left, y: cPoint.y + rect.top };
                            this.scalingStartMouse = { x: e.clientX, y: e.clientY };
                        }
                    }
                });

                window.addEventListener('mousemove', (e) => {
                    if (this.isRightDragging) {
                        const dx = e.clientX - this.rightDragStart.x;
                        const dy = e.clientY - this.rightDragStart.y;
                        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.rightDragMoved = true;
                        this.map.panBy([-dx, -dy], { animate: false });
                        this.rightDragStart = { x: e.clientX, y: e.clientY };
                        return;
                    }

                    if (this.isRotating && this.rotatingItem) {
                        const rect = this.map.getContainer().getBoundingClientRect();
                        const mousePx = {
                            x: e.clientX - rect.left,
                            y: e.clientY - rect.top
                        };
                        const dx = mousePx.x - this.rotatingCenterPx.x;
                        const dy = mousePx.y - this.rotatingCenterPx.y;
                        let angle = Math.atan2(dy, dx) * 180 / Math.PI + 90;
                        if (angle < 0) angle += 360;

                        if (this.rotatingType === 'text') {
                            this.rotatingItem.rotation = Math.round(angle);
                            this.updateEditPanel();
                            this._updateCustomItemsDrawings();
                        } else if (this.rotatingType === 'line') {
                            const rotVal = Math.round(angle) % 360;
                            this.rotatingItem.rotation = rotVal;
                            this.rotatingItem.latlngs = this.rotatingItem.baseLatLngs.map(ll => {
                                return GeoUtils.rotatePoint(ll[0], ll[1], this.rotatingCenter.lat, this.rotatingCenter.lng, rotVal);
                            });
                            if (this.els.editLineRotation) {
                                this.els.editLineRotation.value = rotVal;
                                this.els.editLineRotationVal.textContent = rotVal;
                            }
                            this._updateCustomItemsDrawings();
                        }
                        return;
                    }

                    if (this.isScalingCustomLine && this.scalingLineId) {
                        const item = this.state.customLines.find(l => l.id === this.scalingLineId);
                        if (item && this.scalingOriginalBaseLatLngs && this.scalingCenter && this.scalingCenterPx && this.scalingStartMouse) {
                            const dx = e.clientX - this.scalingStartMouse.x;
                            const dy = e.clientY - this.scalingStartMouse.y;
                            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
                                this.hasPointMoved = true;
                            }
                            if (this.hasPointMoved) {
                                const cPx = this.scalingCenterPx.x;
                                const cPy = this.scalingCenterPx.y;
                                const rotRad = (item.rotation || 0) * Math.PI / 180;
                                const cos = Math.cos(-rotRad);
                                const sin = Math.sin(-rotRad);

                                const curDx = e.clientX - cPx;
                                const curDy = e.clientY - cPy;
                                const curLocalX = curDx * cos - curDy * sin;
                                const curLocalY = curDx * sin + curDy * cos;

                                const startDx = this.scalingStartMouse.x - cPx;
                                const startDy = this.scalingStartMouse.y - cPy;
                                const startLocalX = startDx * cos - startDy * sin;
                                const startLocalY = startDx * sin + startDy * cos;

                                let scaleX = Math.abs(startLocalX) > 2 ? Math.abs(curLocalX / startLocalX) : 1;
                                let scaleY = Math.abs(startLocalY) > 2 ? Math.abs(curLocalY / startLocalY) : 1;

                                if (e.shiftKey) {
                                    const s = Math.max(scaleX, scaleY);
                                    scaleX = s;
                                    scaleY = s;
                                }

                                const cLat = this.scalingCenter.lat;
                                const cLng = this.scalingCenter.lng;
                                item.baseLatLngs = this.scalingOriginalBaseLatLngs.map(ll => [
                                    cLat + (ll[0] - cLat) * scaleY,
                                    cLng + (ll[1] - cLng) * scaleX
                                ]);
                                const rot = item.rotation || 0;
                                item.latlngs = item.baseLatLngs.map(ll => {
                                    return GeoUtils.rotatePoint(ll[0], ll[1], cLat, cLng, rot);
                                });
                                this._updateCustomItemsDrawings();
                            }
                        }
                        return;
                    }
                });

                window.addEventListener('mouseup', (e) => {
                    if (e.button === 2 && this.isRightDragging) {
                        this.isRightDragging = false;
                        this.map.getContainer().style.cursor = '';
                        setTimeout(() => this.rightDragMoved = false, 50);
                    }

                    if (this.isRotating) {
                        this.isRotating = false;
                        this.rotatingItem = null;
                        this.map.dragging.enable();
                        this.saveState();
                        this._updateCustomItemsDrawings();
                    }

                    if (this.isScalingCustomLine) {
                        this.isScalingCustomLine = false;
                        this.scalingLineId = null;
                        this.map.dragging.enable();
                        if (this.hasPointMoved) this.saveState();
                        setTimeout(() => { this.hasPointMoved = false; }, 50);
                        this._updateCustomItemsDrawings();
                    }
                });
                
                this.map.on('mouseup', (e) => {
                    if (this.isPointDragging) {
                        this.isPointDragging = false;
                        this.draggedPointId = null;
                        this.map.dragging.enable();
                        document.body.classList.remove('is-dragging-point');
                        
                        if (this.hasPointMoved) this.saveState(); 
                        setTimeout(() => { this.hasPointMoved = false; }, 50);
                    }

                    if (this.isDraggingCustomLine) {
                        this.isDraggingCustomLine = false;
                        this.dragLineId = null;
                        this.map.dragging.enable();
                        if (this.hasPointMoved) this.saveState();
                        setTimeout(() => { this.hasPointMoved = false; }, 50);
                    }
                });

                this.map.on('click', (e) => this.handleMapClick(e));
                this.map.on('mousemove', (e) => this.handleMapMouseMove(e));
                
                this.map.on('contextmenu', (e) => {
                    if (this.rightDragMoved) {
                        L.DomEvent.stopPropagation(e);
                        return;
                    }
                    L.DomEvent.stopPropagation(e);
                    if (this.state.mode === APP_CONFIG.MODES.LINE) {
                        this.cancelLineDrawing();
                    } else if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE) {
                        this.finishCustomLineDrawing();
                    }
                });

                this.map.on('dblclick', (e) => {
                    if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE) {
                        L.DomEvent.stopPropagation(e);
                        this.finishCustomLineDrawing();
                    }
                });
            }

            _setupKeyboardEvents() {
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
                        if (activeTag === 'input' || activeTag === 'textarea') return;
                        
                        if (this.state.mode === APP_CONFIG.MODES.SELECT && this.state.selectedItem) {
                            e.preventDefault();
                            this.deleteSelectedItem();
                        }
                        return;
                    }

                    if (e.key === 'Escape' || e.key === 'Esc') {
                        let modalClosed = false;
                        const modals = [
                            document.getElementById('confirmModal'), this.els.attrPasteModal, this.els.surveyPasteModal,
                            this.els.loadPreviewModal, this.els.exportJsonModal, this.els.exportGeoJsonModal,
                            this.els.addTextModal
                        ];
                        
                        modals.forEach(modal => {
                            if (modal && modal.style.display === 'flex') {
                                this._closeModal(modal);
                                modalClosed = true;
                            }
                        });

                        if (modalClosed) {
                            this.pendingLoadData = null;
                        } else {
                            this.cancelLineDrawing();
                            this.finishCustomLineDrawing();
                            this.clearSelection();
                        }

                    } else if (e.key === 'Enter') {
                        if (this.els.exportJsonModal.style.display === 'flex') {
                            e.preventDefault(); this._closeModal(this.els.exportJsonModal); this.executeSaveJson();
                        } else if (this.els.exportGeoJsonModal.style.display === 'flex') {
                            e.preventDefault(); this._closeModal(this.els.exportGeoJsonModal); this.executeExportGeoJSON();
                        }
                    } else if (e.ctrlKey || e.metaKey) {
                        if (e.key === 'z' || e.key === 'Z') {
                            e.preventDefault();
                            if (e.shiftKey) this.redo();
                            else this.undo();
                        } else if (e.key === 'y' || e.key === 'Y') {
                            e.preventDefault(); this.redo();
                        }
                    }
                });
            }

            _setupToolbarEvents() {
                if (this.els.btnToggleSidebar && this.els.sidebar) {
                    this.els.btnToggleSidebar.addEventListener('click', () => {
                        const isCollapsed = this.els.sidebar.classList.toggle('collapsed');
                        this.els.btnToggleSidebar.classList.toggle('is-collapsed', isCollapsed);
                        setTimeout(() => { if (this.map) this.map.invalidateSize(); }, 260);
                    });
                }
                this.els.btnUndo.addEventListener('click', () => this.undo());
                this.els.btnRedo.addEventListener('click', () => this.redo());
                this.els.modeSelect.addEventListener('click', () => this.setMode(APP_CONFIG.MODES.SELECT));
                this.els.modeAdd.addEventListener('click', () => this.setMode(APP_CONFIG.MODES.ADD));
                this.els.modeLine.addEventListener('click', () => this.setMode(APP_CONFIG.MODES.LINE));
                this.els.modeDrawLine.addEventListener('click', () => this.setMode(APP_CONFIG.MODES.DRAW_LINE));
                this.els.modeAddText.addEventListener('click', () => this.setMode(APP_CONFIG.MODES.ADD_TEXT));
                this.els.btnViewToggle.addEventListener('click', () => this.toggleViewMode());
                this.els.btnClear.addEventListener('click', () => this.clearAllData());
                this.els.btnLocation.addEventListener('click', () => this.moveToCurrentLocation());
                this.els.btnFitBounds.addEventListener('click', () => this.fitBoundsToPoints());
                this.els.labelDisplaySelect.addEventListener('change', (e) => { this.state.labelDisplay = e.target.value; this.updateMapDrawings(); });
                this.els.btnSurvey.addEventListener('click', () => window.open('https://docs.google.com/forms/d/e/1FAIpQLSdInwIRMNnxbnaV5ropZq4IrxQyvNKdZdBasoVlKk8HJnHWRA/viewform?usp=publish-editor', '_blank', 'noopener,noreferrer'));
                this.els.btnDemoData.addEventListener('click', () => this.showConfirm('現在のデータが上書きされます。デモデータを読み込みますか？', () => this.addDemoData()));
            }

            _setupModalEvents() {
                const setupExportModal = (btnOpen, btnCancel, btnApply, modal, inputEl, execFunc) => {
                    btnOpen.addEventListener('click', () => {
                        if (btnOpen === this.els.btnExport) {
                            if (this.state.points.length === 0) return this.showToast('出力するデータがありません。');
                        }
                        this._openModal(modal, inputEl);
                        inputEl.value = this.getDefaultFilename();
                        setTimeout(() => inputEl.select(), 150);
                    });
                    btnCancel.addEventListener('click', () => this._closeModal(modal));
                    btnApply.addEventListener('click', () => { this._closeModal(modal); execFunc(); });
                };

                setupExportModal(this.els.btnSaveJson, this.els.btnCancelExportJson, this.els.btnApplyExportJson, this.els.exportJsonModal, document.getElementById('exportJsonFilename'), () => this.executeSaveJson());
                setupExportModal(this.els.btnExport, this.els.btnCancelExportGeoJson, this.els.btnApplyExportGeoJson, this.els.exportGeoJsonModal, document.getElementById('exportGeoJsonFilename'), () => this.executeExportGeoJSON());

                this.els.btnExportHtml.addEventListener('click', () => this.openPrintLayoutWindow());

                this.els.btnPasteAttr.addEventListener('click', () => this._openModal(this.els.attrPasteModal, this.els.attrPasteArea));
                this.els.btnCancelAttrPaste.addEventListener('click', () => this._closeModal(this.els.attrPasteModal));
                this.els.btnApplyAttrPaste.addEventListener('click', () => this.applyAttrPasteModal());

                this.els.btnPasteSurvey.addEventListener('click', () => this._openModal(this.els.surveyPasteModal, this.els.surveyPasteArea));
                this.els.btnCancelSurveyPaste.addEventListener('click', () => this._closeModal(this.els.surveyPasteModal));
                this.els.btnApplySurveyPaste.addEventListener('click', () => this.applySurveyPasteModal());

                this.els.btnCopyAttr.addEventListener('click', () => this.copyAttrToClipboard());
                this.els.btnCopySurvey.addEventListener('click', () => this.copySurveyToClipboard());

                this.els.btnLoadJson.addEventListener('click', () => this.els.fileInputJson.click());
                this.els.fileInputJson.addEventListener('change', (e) => this.loadJsonFromFile(e));
                this.els.btnCancelLoad.addEventListener('click', () => { this.pendingLoadData = null; this._closeModal(this.els.loadPreviewModal); });
                this.els.btnApplyLoad.addEventListener('click', () => this.applyLoadData());

                this.els.btnCancelAddText.addEventListener('click', () => {
                    this._closeModal(this.els.addTextModal);
                    this.pendingTextAction = null;
                });
                this.els.btnApplyAddText.addEventListener('click', () => {
                    if (this.pendingTextAction) {
                        this.pendingTextAction(this.els.addTextArea.value);
                        this.pendingTextAction = null;
                    }
                    this._closeModal(this.els.addTextModal);
                });

                [
                    document.getElementById('confirmModal'),
                    this.els.attrPasteModal,
                    this.els.surveyPasteModal,
                    this.els.loadPreviewModal,
                    this.els.exportJsonModal,
                    this.els.exportGeoJsonModal,
                    this.els.addTextModal
                ].forEach(modal => {
                    if (!modal) return;
                    modal.addEventListener('click', (e) => {
                        if (e.target === modal) {
                            this._closeModal(modal);
                            if (modal === this.els.loadPreviewModal) this.pendingLoadData = null;
                            if (modal === this.els.addTextModal) this.pendingTextAction = null;
                        }
                    });
                });
            }

            _setupEditPanelEvents() {
                this.els.editTextInput.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { item.text = sanitizeString(e.target.value, LIMITS.MAX_TEXT_LEN); this._updateCustomItemsDrawings(); }
                });
                this.els.editFontSize.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { 
                        item.fontSize = sanitizeNumber(e.target.value, { min: 10, max: 100, fallback: 16 }); 
                        this.els.editFontSizeVal.textContent = item.fontSize; 
                        this.defaultTextFontSize = item.fontSize;
                        safeLocalStorageSet('defaultTextFontSize', String(item.fontSize));
                        this._updateCustomItemsDrawings(); 
                    }
                });
                this.els.editTextColor.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { 
                        item.color = sanitizeHexColor(e.target.value, '#000000'); 
                        this.defaultTextColor = item.color;
                        safeLocalStorageSet('defaultTextColor', item.color);
                        this._updateCustomItemsDrawings(); 
                    }
                });
                this.els.editTextRotation.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { item.rotation = sanitizeNumber(e.target.value, { min: 0, max: 360, fallback: 0 }); this.els.editTextRotationVal.textContent = item.rotation; this._updateCustomItemsDrawings(); }
                });

                [this.els.editTextInput, this.els.editFontSize, this.els.editTextColor, this.els.editTextRotation].forEach(el => {
                    el.addEventListener('change', () => this.saveState());
                });

                this.els.editLineWeight.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { 
                        item.weight = sanitizeNumber(e.target.value, { min: 1, max: 20, fallback: 2 }); 
                        this.els.editLineWeightVal.textContent = item.weight; 
                        this.defaultLineWeight = item.weight;
                        safeLocalStorageSet('defaultLineWeight', String(item.weight));
                        this._updateCustomItemsDrawings(); 
                    }
                });
                this.els.editLineColor.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { 
                        item.color = sanitizeHexColor(e.target.value, '#333333'); 
                        this.defaultLineColor = item.color;
                        safeLocalStorageSet('defaultLineColor', item.color);
                        this._updateCustomItemsDrawings(); 
                    }
                });
                this.els.editLineStyle.addEventListener('change', (e) => {
                    const item = this.getSelectedItemData();
                    if(item) { 
                        item.dashArray = sanitizeDashArray(e.target.value); 
                        this.defaultLineStyle = item.dashArray;
                        safeLocalStorageSet('defaultLineStyle', item.dashArray);
                        this._updateCustomItemsDrawings(); 
                        this.saveState(); 
                    }
                });
                [this.els.editLineWeight, this.els.editLineColor].forEach(el => {
                    el.addEventListener('change', () => this.saveState());
                });

                this.els.editLineRotation.addEventListener('mousedown', () => {
                    const item = this.getSelectedItemData();
                    if (item && this.state.selectedItem.type === 'line') {
                        if (!item.baseLatLngs) {
                            item.baseLatLngs = JSON.parse(JSON.stringify(item.latlngs));
                        }
                        let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                        item.baseLatLngs.forEach(ll => {
                            if (ll[0] < minLat) minLat = ll[0];
                            if (ll[0] > maxLat) maxLat = ll[0];
                            if (ll[1] < minLng) minLng = ll[1];
                            if (ll[1] > maxLng) maxLng = ll[1];
                        });
                        this.rotatingLineCenter = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
                    }
                });

                this.els.editLineRotation.addEventListener('input', (e) => {
                    const item = this.getSelectedItemData();
                    if (item && this.state.selectedItem.type === 'line') {
                        if (!item.baseLatLngs) {
                            item.baseLatLngs = JSON.parse(JSON.stringify(item.latlngs));
                        }
                        if (!this.rotatingLineCenter) {
                            let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                            item.baseLatLngs.forEach(ll => {
                                if (ll[0] < minLat) minLat = ll[0];
                                if (ll[0] > maxLat) maxLat = ll[0];
                                if (ll[1] < minLng) minLng = ll[1];
                                if (ll[1] > maxLng) maxLng = ll[1];
                            });
                            this.rotatingLineCenter = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
                        }
                        const angle = sanitizeNumber(e.target.value, { min: 0, max: 360, fallback: 0 });
                        item.rotation = angle;
                        this.els.editLineRotationVal.textContent = angle;
                        item.latlngs = item.baseLatLngs.map(ll => {
                            return GeoUtils.rotatePoint(ll[0], ll[1], this.rotatingLineCenter.lat, this.rotatingLineCenter.lng, angle);
                        });
                        this._updateCustomItemsDrawings();
                    }
                });

                this.els.editLineRotation.addEventListener('change', () => {
                    this.saveState();
                });

                this.els.btnDeleteSelected.addEventListener('click', () => this.deleteSelectedItem());
            }

            _setupDragAndDropEvents() {
                const overlay = document.getElementById('dropOverlay');
                document.body.addEventListener('dragover', (e) => {
                    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; overlay.style.display = 'flex';
                });
                document.body.addEventListener('dragleave', (e) => {
                    e.preventDefault();
                    if (!e.relatedTarget || e.relatedTarget.nodeName === "HTML") overlay.style.display = 'none';
                });
                document.body.addEventListener('drop', async (e) => {
                    e.preventDefault(); overlay.style.display = 'none';
                    const files = await this.getAllFilesFromDataTransfer(e.dataTransfer);
                    if (files.length > 0) this.handleFiles(files);
                    else this.showToast('読み込めるファイルが見つかりませんでした。');
                });
            }


            saveState() { this.stateManager.saveState(); }
            pushToHistory(data) { this.stateManager.pushToHistory(data); }
            undo() { this.stateManager.undo(); }
            redo() { this.stateManager.redo(); }
            restoreSnapshot(snapshot) { this.stateManager.restoreSnapshot(snapshot); }
            updateUndoRedoButtons() { this.stateManager.updateUndoRedoButtons(); }
            loadState() { this.stateManager.loadState(); }

            setMode(mode) {
                if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE && mode !== APP_CONFIG.MODES.DRAW_LINE) {
                    this.cancelCustomLineDrawing();
                }

                this.state.mode = mode;
                if (mode !== APP_CONFIG.MODES.SELECT) {
                    this.clearSelection();
                }
                this.state.selectedPointId = null;
                document.body.classList.remove('is-hovering-point');
                
                this.els.modeSelect.classList.toggle('active', mode === APP_CONFIG.MODES.SELECT);
                this.els.modeAdd.classList.toggle('active', mode === APP_CONFIG.MODES.ADD);
                this.els.modeLine.classList.toggle('active', mode === APP_CONFIG.MODES.LINE);
                this.els.modeDrawLine.classList.toggle('active', mode === APP_CONFIG.MODES.DRAW_LINE);
                this.els.modeAddText.classList.toggle('active', mode === APP_CONFIG.MODES.ADD_TEXT);
                
                const mapEl = this.map.getContainer();
                mapEl.classList.remove('map-mode-select', 'map-mode-add', 'map-mode-line', 'map-mode-drawline', 'map-mode-addtext');
                
                if (mode === APP_CONFIG.MODES.SELECT) mapEl.classList.add('map-mode-select');
                else if (mode === APP_CONFIG.MODES.ADD) mapEl.classList.add('map-mode-add');
                else if (mode === APP_CONFIG.MODES.LINE) mapEl.classList.add('map-mode-line');
                else if (mode === APP_CONFIG.MODES.DRAW_LINE) mapEl.classList.add('map-mode-drawline');
                else if (mode === APP_CONFIG.MODES.ADD_TEXT) mapEl.classList.add('map-mode-addtext');

                this.els.modeInstructions.style.display = 'block';
                if (mode === APP_CONFIG.MODES.SELECT) {
                    this.els.modeInstructions.innerHTML = '<span class="mode-pill-label">選択・編集</span> 文字や線をクリックで選択・移動・編集';
                } else if (mode === APP_CONFIG.MODES.ADD) {
                    this.els.modeInstructions.innerHTML = '<span class="mode-pill-label">測点</span> 地図クリックで追加・ドラッグで移動・右クリックで削除';
                } else if (mode === APP_CONFIG.MODES.LINE) {
                    this.els.modeInstructions.innerHTML = '<span class="mode-pill-label">測線</span> ポイントを順にクリックして結線・線上で右クリック削除';
                } else if (mode === APP_CONFIG.MODES.DRAW_LINE) {
                    this.els.modeInstructions.innerHTML = '<span class="mode-pill-label">自由線</span> 地図クリックで連続線を描画・ダブルクリックで完了';
                } else if (mode === APP_CONFIG.MODES.ADD_TEXT) {
                    this.els.modeInstructions.innerHTML = '<span class="mode-pill-label">文字</span> 地図クリックで追加・ドラッグで移動・ダブルクリックで編集';
                }

                this.updateMapDrawings();
            }

            toggleViewMode() {
                this.state.isMapView = !this.state.isMapView;
                const mapEl = this.map.getContainer();
                if (this.state.isMapView) {
                    this.els.btnViewToggle.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg><span>図面ビュー</span>';
                    this.els.btnViewToggle.title = '背景地図を隠して図面のみ表示します';
                    this.els.btnViewToggle.classList.remove('is-active');
                    mapEl.classList.remove('map-bg-grid');
                    if (this.state.activeTileLayer) this.map.addLayer(this.state.activeTileLayer);
                } else {
                    this.els.btnViewToggle.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/></svg><span>地図ビュー</span>';
                    this.els.btnViewToggle.title = '背景に地図を表示します';
                    this.els.btnViewToggle.classList.add('is-active');
                    mapEl.classList.add('map-bg-grid');
                    this.map.eachLayer(layer => { if (layer instanceof L.TileLayer) this.map.removeLayer(layer); });
                }
            }
            
            fitBoundsToPoints(silent = false) {
                if (this.layers.points.getBounds().isValid()) {
                    this.map.invalidateSize();
                    this.map.fitBounds(this.layers.points.getBounds(), { padding: [50, 50] });
                } else if (!silent) {
                    this.showToast('表示するポイントがありません。');
                }
            }

            moveToCurrentLocation() {
                if (!navigator.geolocation) {
                    this.showToast('お使いのブラウザは現在地取得に対応していません。');
                    return;
                }
                this.showToast('現在地を取得中...');
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        const lat = position.coords.latitude;
                        const lng = position.coords.longitude;
                        this.map.setView([lat, lng], 18);
                        this.showToast('現在地に移動しました。');
                    },
                    (error) => {
                        let errMsg = error.message ? error.message : "詳細不明のエラー";
                        console.warn("Geolocation warning code:", error.code, "message:", errMsg);
                        
                        let msg = '現在地の取得に失敗しました。';
                        if (errMsg.includes('permissions policy')) {
                            msg = 'プレビュー環境では位置情報の取得が制限されています。';
                        } else if (error.code === 1 || error.code === error.PERMISSION_DENIED) {
                            msg = '位置情報の利用が許可されていません。設定をご確認ください。';
                        } else if (error.code === 2 || error.code === error.POSITION_UNAVAILABLE) {
                            msg = '現在地を取得できませんでした。電波状況をご確認ください。';
                        } else if (error.code === 3 || error.code === error.TIMEOUT) {
                            msg = '現在地の取得がタイムアウトしました。';
                        }
                        this.showToast(msg);
                    },
                    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
                );
            }

            _openModal(modalEl, focusEl) {
                focusEl.value = '';
                modalEl.style.display = 'flex';
                setTimeout(() => focusEl.focus(), 100);
            }
            
            _closeModal(modalEl) {
                modalEl.style.display = 'none';
            }

            showConfirm(message, onConfirm, title = '確認') {
                const modal = document.getElementById('confirmModal');
                document.getElementById('confirmTitle').textContent = title;
                document.getElementById('confirmMessage').textContent = message;
                document.getElementById('btnCancelConfirm').onclick = () => this._closeModal(modal);
                document.getElementById('btnApplyConfirm').onclick = () => { this._closeModal(modal); onConfirm(); };
                modal.style.display = 'flex';
            }

            showToast(msg) {
                const toast = document.getElementById('toast');
                toast.textContent = msg;
                toast.classList.add('show');
                setTimeout(() => toast.classList.remove('show'), 3000);
            }

            _copyTextToClipboard(text, successMsg) {
                if (navigator.clipboard && window.isSecureContext) {
                    navigator.clipboard.writeText(text)
                        .then(() => this.showToast(successMsg))
                        .catch(() => this._legacyCopyTextToClipboard(text, successMsg));
                    return;
                }
                this._legacyCopyTextToClipboard(text, successMsg);
            }

            _legacyCopyTextToClipboard(text, successMsg) {
                const textArea = document.createElement("textarea");
                textArea.value = text;
                Object.assign(textArea.style, { position: 'fixed', left: '-9999px' });
                document.body.appendChild(textArea);
                textArea.select();
                try {
                    document.execCommand('copy') ? this.showToast(successMsg) : this.showToast('コピーに失敗しました。');
                } catch (err) { this.showToast('コピーに失敗しました。'); }
                document.body.removeChild(textArea);
            }

            handleMapClick(e) {
                if (this.isMapDragging || this.rightDragMoved) return;
                
                if (this.state.mode === APP_CONFIG.MODES.SELECT) {
                    this.clearSelection();
                } else if (this.state.mode === APP_CONFIG.MODES.ADD) {
                    this.addPoint(e.latlng.lat, e.latlng.lng);
                } else if (this.state.mode === APP_CONFIG.MODES.LINE) {
                    this.cancelLineDrawing();
                } else if (this.state.mode === APP_CONFIG.MODES.ADD_TEXT) {
                    this.pendingTextAction = (text) => {
                        if (text && text.trim() !== '') {
                            this.addCustomText(text, e.latlng.lat, e.latlng.lng);
                        }
                    };
                    this._openModal(this.els.addTextModal, this.els.addTextArea);
                } else if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE) {
                    if (!this.isDrawingCustomLine) {
                        this.isDrawingCustomLine = true;
                        this.currentCustomLineLatLngs = [[e.latlng.lat, e.latlng.lng]];
                    } else {
                        const lastPt = this.currentCustomLineLatLngs[this.currentCustomLineLatLngs.length - 1];
                        if (Math.abs(lastPt[0] - e.latlng.lat) > 0.000001 || Math.abs(lastPt[1] - e.latlng.lng) > 0.000001) {
                            this.currentCustomLineLatLngs.push([e.latlng.lat, e.latlng.lng]);
                        }
                    }
                    this._updateTempDrawLine(e.latlng);
                }
            }

            handleMapMouseMove(e) {
                if (this.state.mode === APP_CONFIG.MODES.ADD && this.isPointDragging && this.draggedPointId) {
                    const p = this.getPoint(this.draggedPointId);
                    if (p) {
                        p.lat = e.latlng.lat;
                        p.lng = e.latlng.lng;
                        this.hasPointMoved = true;
                        this.updateAll();
                    }
                } else if (this.state.mode === APP_CONFIG.MODES.LINE && this.state.selectedPointId) {
                    const p1 = this.getPoint(this.state.selectedPointId);
                    if (p1) {
                        let targetLatLng = e.latlng;
                        if (this.hoveredPoint) {
                            targetLatLng = L.latLng(this.hoveredPoint.lat, this.hoveredPoint.lng);
                        }
                        if (!this.layers.rubberBand) {
                            this.layers.rubberBandBg = L.polyline([[p1.lat, p1.lng], targetLatLng], {
                                color: '#ffffff', weight: 6, interactive: false
                            }).addTo(this.map);
                            this.layers.rubberBand = L.polyline([[p1.lat, p1.lng], targetLatLng], {
                                color: APP_CONFIG.COLORS.rubberBand, weight: 2, dashArray: '5, 5', interactive: false
                            }).addTo(this.map);
                        } else {
                            this.layers.rubberBandBg.setLatLngs([[p1.lat, p1.lng], targetLatLng]);
                            this.layers.rubberBand.setLatLngs([[p1.lat, p1.lng], targetLatLng]);
                        }
                    }
                } else if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE && this.isDrawingCustomLine) {
                    this._updateTempDrawLine(e.latlng);
                } else if (this.state.mode === APP_CONFIG.MODES.SELECT && this.isDraggingCustomLine && this.dragLineId) {
                    const item = this.state.customLines.find(l => l.id === this.dragLineId);
                    if (item && this.dragLineStartLatLng && this.dragLineOriginalLatLngs) {
                        const dLat = e.latlng.lat - this.dragLineStartLatLng.lat;
                        const dLng = e.latlng.lng - this.dragLineStartLatLng.lng;
                        item.latlngs = this.dragLineOriginalLatLngs.map(ll => [ll[0] + dLat, ll[1] + dLng]);
                        if (this.dragLineOriginalBaseLatLngs) {
                            item.baseLatLngs = this.dragLineOriginalBaseLatLngs.map(ll => [ll[0] + dLat, ll[1] + dLng]);
                        }
                        this.hasPointMoved = true;
                        this._updateCustomItemsDrawings();
                    }
                }
            }

            _updateTempDrawLine(currentLatLng) {
                const latlngs = [...this.currentCustomLineLatLngs, [currentLatLng.lat, currentLatLng.lng]];
                if (!this.layers.tempDrawLine) {
                    this.layers.tempDrawLineBg = L.polyline(latlngs, {
                        color: '#ffffff', weight: this.defaultLineWeight + 4, interactive: false
                    }).addTo(this.map);
                    this.layers.tempDrawLine = L.polyline(latlngs, {
                        color: this.defaultLineColor, weight: this.defaultLineWeight, dashArray: this.defaultLineStyle, interactive: false
                    }).addTo(this.map);
                } else {
                    this.layers.tempDrawLineBg.setLatLngs(latlngs);
                    this.layers.tempDrawLine.setLatLngs(latlngs);
                }
            }
            
            finishCustomLineDrawing() {
                if (this.isDrawingCustomLine) {
                    if (this.currentCustomLineLatLngs.length >= 2) {
                        this.addCustomLine(this.currentCustomLineLatLngs);
                    }
                    this.cancelCustomLineDrawing();
                }
            }

            cancelCustomLineDrawing() {
                this.isDrawingCustomLine = false;
                this.currentCustomLineLatLngs = [];
                if (this.layers.tempDrawLine) {
                    this.layers.tempDrawLine.remove();
                    this.layers.tempDrawLine = null;
                    if (this.layers.tempDrawLineBg) {
                        this.layers.tempDrawLineBg.remove();
                        this.layers.tempDrawLineBg = null;
                    }
                }
            }

            cancelLineDrawing() {
                if (this.state.mode === APP_CONFIG.MODES.LINE && this.state.selectedPointId) {
                    this.state.selectedPointId = null;
                    if (this.layers.rubberBand) {
                        this.layers.rubberBand.remove();
                        this.layers.rubberBand = null;
                        if (this.layers.rubberBandBg) {
                            this.layers.rubberBandBg.remove();
                            this.layers.rubberBandBg = null;
                        }
                    }
                    this.updateAll();
                }
            }

            selectItem(type, id) {
                if (this.state.selectedItem && this.state.selectedItem.type === type && this.state.selectedItem.id === id) {
                    this.showEditPanel();
                    return;
                }
                this.state.selectedItem = { type, id };
                this.updateMapDrawings();
                this.showEditPanel();
            }

            clearSelection() {
                this.state.selectedItem = null;
                this.updateMapDrawings();
                this.hideEditPanel();
            }

            getSelectedItemData() {
                if (!this.state.selectedItem) return null;
                if (this.state.selectedItem.type === 'text') return this.state.customTexts.find(t => t.id === this.state.selectedItem.id);
                if (this.state.selectedItem.type === 'line') return this.state.customLines.find(l => l.id === this.state.selectedItem.id);
                return null;
            }

            deleteSelectedItem() {
                if (!this.state.selectedItem) return;
                const { type, id } = this.state.selectedItem;
                if (type === 'text') this.state.customTexts = this.state.customTexts.filter(t => t.id !== id);
                else if (type === 'line') this.state.customLines = this.state.customLines.filter(l => l.id !== id);
                this.clearSelection();
                this.updateAll();
                this.showToast('要素を削除しました');
            }

            showEditPanel() {
                if (!this.state.selectedItem) return;
                this.els.editPanel.style.display = 'block';
                this.updateEditPanel();
            }

            hideEditPanel() {
                this.els.editPanel.style.display = 'none';
            }

            updateEditPanel() {
                const item = this.getSelectedItemData();
                if (!item) return;

                if (this.state.selectedItem.type === 'text') {
                    this.els.editPropText.style.display = 'flex';
                    this.els.editPropLine.style.display = 'none';
                    
                    this.els.editTextInput.value = item.text || '';
                    this.els.editFontSize.value = item.fontSize || 16;
                    this.els.editFontSizeVal.textContent = item.fontSize || 16;
                    this.els.editTextColor.value = item.color || '#000000';
                    this.els.editTextRotation.value = item.rotation || 0;
                    this.els.editTextRotationVal.textContent = item.rotation || 0;
                } else if (this.state.selectedItem.type === 'line') {
                    this.els.editPropText.style.display = 'none';
                    this.els.editPropLine.style.display = 'flex';
                    
                    this.els.editLineWeight.value = item.weight || 2;
                    this.els.editLineWeightVal.textContent = item.weight || 2;
                    this.els.editLineColor.value = item.color || '#333333';
                    this.els.editLineStyle.value = item.dashArray || '';
                    
                    const rot = item.rotation || 0;
                    this.els.editLineRotation.value = rot;
                    this.els.editLineRotationVal.textContent = rot;
                }
            }

            addPoint(lat, lng, name = null) {
                const id = 'p' + this.pointIdCounter++;
                let newName = name;
                if (!newName) {
                    let maxNum = 0;
                    for (const p of this.state.points) {
                        const num = parseInt(p.name, 10);
                        if (!isNaN(num) && num > maxNum) {
                            maxNum = num;
                        }
                    }
                    newName = `${maxNum + 1}`;
                }
                const newPoint = { id, name: newName, lat, lng };
                this.state.points.push(newPoint);
                this.updateAll();
                return newPoint;
            }

            getPoint(id) { return this.state.points.find(p => p.id === id); }

            deletePoint(id) {
                this.state.points = this.state.points.filter(p => p.id !== id);
                this.state.edges = this.state.edges.filter(e => e.from !== id && e.to !== id);
                if (this.state.selectedPointId === id) this.state.selectedPointId = null;
                this.updateAll();
            }

            toggleEdge(id1, id2) {
                if (id1 === id2) return;
                const idx = this.state.edges.findIndex(e => (e.from === id1 && e.to === id2) || (e.from === id2 && e.to === id1));
                if (idx >= 0) this.state.edges.splice(idx, 1);
                else this.state.edges.push({ from: id1, to: id2 });
            }

            removeEdge(edgeObj) {
                this.state.edges = this.state.edges.filter(e => e !== edgeObj);
                if (this.state.mode === APP_CONFIG.MODES.LINE) this.state.selectedPointId = null;
                this.updateAll();
                this.showToast('結線を削除しました');
            }

            removePolygonEdges(targetArea) {
                const paths = [targetArea.path, ...targetArea.holes.map(h => h.path)];
                const sharedEdges = new Set();
                
                this.state.areas.forEach(area => {
                    if (area === targetArea) return;
                    [area.path, ...area.holes.map(h => h.path)].forEach(p => {
                        for (let i = 0; i < p.length; i++) sharedEdges.add([p[i], p[(i + 1) % p.length]].sort().join('-'));
                    });
                });

                const edgesToRemove = [];
                paths.forEach(path => {
                    for (let i = 0; i < path.length; i++) {
                        const edgeKey = [path[i], path[(i + 1) % path.length]].sort().join('-');
                        if (sharedEdges.has(edgeKey)) continue;
                        
                        const edge = this.state.edges.find(e => 
                            (e.from === path[i] && e.to === path[(i + 1) % path.length]) || 
                            (e.from === path[(i + 1) % path.length] && e.to === path[i])
                        );
                        if (edge && !edgesToRemove.includes(edge)) edgesToRemove.push(edge);
                    }
                });

                if (edgesToRemove.length > 0) {
                    this.state.edges = this.state.edges.filter(e => !edgesToRemove.includes(e));
                    if (this.state.mode === APP_CONFIG.MODES.LINE) this.state.selectedPointId = null;
                    this.updateAll();
                    this.showToast('区画を削除しました（隣接地の境界線は保持しました）');
                } else {
                    this.showToast('削除できる結線がありません（すべて隣接区画と共有しています）');
                }
            }
            
            addCustomLine(latlngs) {
                const id = 'cline_' + Date.now() + Math.floor(Math.random() * 1000);
                this.state.customLines.push({ 
                    id, 
                    latlngs: JSON.parse(JSON.stringify(latlngs)), 
                    baseLatLngs: JSON.parse(JSON.stringify(latlngs)),
                    rotation: 0,
                    weight: this.defaultLineWeight, 
                    color: this.defaultLineColor,
                    dashArray: this.defaultLineStyle
                });
                this.updateAll();
                this.selectItem('line', id);
            }

            addCustomText(text, lat, lng) {
                const id = 'ctext_' + Date.now() + Math.floor(Math.random() * 1000);
                this.state.customTexts.push({ 
                    id, text, lat, lng, 
                    fontSize: this.defaultTextFontSize, 
                    color: this.defaultTextColor, 
                    rotation: 0 
                });
                this.updateAll();
                this.selectItem('text', id);
            }

            clearAllData() {
                this.showConfirm('すべてのポイント、結線、文字、自由線を削除しますか？', () => {
                    this.state.points = [];
                    this.state.edges = [];
                    this.state.customTexts = [];
                    this.state.customLines = [];
                    this.pointIdCounter = 1;
                    this.clearSelection();
                    this.updateAll();
                });
            }

            updateAll() {
                const detector = new PolygonDetector(this.state.points, this.state.edges);
                this.state.areas = detector.detect();
                
                this.renderAttrTable();
                this.renderTable();
                this.renderAreaResults();
                this.updateMapDrawings();
                this.saveState(); 
            }

            updateMapDrawings() {
                this.layers.polygons.clearLayers();
                this.layers.edges.clearLayers();
                this.layers.points.clearLayers();
                this.layers.customLines.clearLayers();
                this.layers.customTexts.clearLayers();

                this._drawPolygons();
                this._drawEdges();
                this._drawPoints();
                this._drawCustomItems();
            }

            _updateCustomItemsDrawings() {
                this.layers.customLines.clearLayers();
                this.layers.customTexts.clearLayers();
                this._drawCustomItems();
            }

            _drawPolygons() {
                this.state.areas.forEach((area, i) => {
                    const coords = [area.coords, ...area.holes.map(h => h.coords)];
                    // 白フチを追加
                    const polyOutline = L.polygon(coords, { color: '#ffffff', weight: 4, fill: false, interactive: false }).addTo(this.layers.polygons);
                    const poly = L.polygon(coords, { color: APP_CONFIG.COLORS.polyBorder, weight: 2, fillColor: APP_CONFIG.COLORS.polyFill, fillOpacity: 0.3 }).addTo(this.layers.polygons);
                    
                    const createLabelMarker = (text, cls, center) => {
                        const icon = L.divIcon({ className: 'area-label-container', html: `<div class="area-label ${cls}">${text}</div>`, iconSize: [0, 0] });
                        L.marker([center.lat, center.lng], { icon, interactive: false }).addTo(this.layers.polygons);
                    };
                    
                    createLabelMarker(`区画${i+1}<br>${GeoUtils.m2ToHa(area.netArea).toFixed(4)} ha`, '', area.center);
                    area.holes.forEach((hole, j) => createLabelMarker(`除地${j+1}<br>${GeoUtils.m2ToHa(hole.area).toFixed(4)} ha`, 'hole-label', hole.center));

                    poly.on('click', (e) => {
                        if (this.state.mode !== APP_CONFIG.MODES.LINE) return;
                        L.DomEvent.stopPropagation(e);
                        this.removePolygonEdges(area);
                    });
                });
            }

            _drawEdges() {
                this.state.edges.forEach(edge => {
                    const p1 = this.getPoint(edge.from), p2 = this.getPoint(edge.to);
                    if (!p1 || !p2) return;
                    // 白フチを追加
                    const lineBg = L.polyline([[p1.lat, p1.lng], [p2.lat, p2.lng]], { color: '#ffffff', weight: 5, interactive: false }).addTo(this.layers.edges);
                    const line = L.polyline([[p1.lat, p1.lng], [p2.lat, p2.lng]], { color: APP_CONFIG.COLORS.line, weight: 3 }).addTo(this.layers.edges);
                    
                    line.on('contextmenu', (e) => {
                        if (this.state.mode !== APP_CONFIG.MODES.LINE) return;
                        L.DomEvent.stopPropagation(e);
                        this.removeEdge(edge);
                    });
                });
            }

            _drawPoints() {
                if (!this.hoverHighlightMarker) {
                    this.hoverHighlightMarker = L.circleMarker([0, 0], {
                        radius: 14,
                        fillColor: '#fef08a',
                        color: '#eab308',
                        weight: 2,
                        fillOpacity: 0.6,
                        opacity: 0.8,
                        interactive: false
                    });
                }

                this.state.points.forEach((p, i) => {
                    const isSelected = this.state.selectedPointId === p.id;
                    const marker = L.circleMarker([p.lat, p.lng], {
                        radius: 6,
                        fillColor: isSelected ? APP_CONFIG.COLORS.pointSelected : APP_CONFIG.COLORS.pointFill,
                        color: isSelected ? APP_CONFIG.COLORS.pointBorderSelected : APP_CONFIG.COLORS.pointBorder,
                        weight: 2, opacity: 1, fillOpacity: 1
                    }).addTo(this.layers.points);

                    let showLabel = false;
                    if (this.state.labelDisplay === 'all') showLabel = true;
                    else if (this.state.labelDisplay !== 'none') {
                        const step = parseInt(this.state.labelDisplay, 10);
                        if ((i + 1) % step === 0 || i === 0 || i === this.state.points.length - 1) showLabel = true;
                    }

                    if (showLabel) {
                        const icon = L.divIcon({ className: 'map-label', html: escapeHtml(p.name), iconSize: null, iconAnchor: [-8, 8] });
                        L.marker([p.lat, p.lng], { icon, interactive: false }).addTo(this.layers.points);
                    }

                    marker.on('mousedown', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.ADD) {
                            this.isPointDragging = true;
                            this.hasPointMoved = false; 
                            this.draggedPointId = p.id;
                            this.map.dragging.disable();
                            document.body.classList.add('is-dragging-point');
                        }
                    });
                    marker.on('click', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.LINE) {
                            if (this.state.selectedPointId) {
                                if (this.state.selectedPointId === p.id) {
                                    this.state.selectedPointId = null;
                                } else {
                                    this.toggleEdge(this.state.selectedPointId, p.id);
                                    this.state.selectedPointId = p.id;
                                }
                                if (this.layers.rubberBand) { 
                                    this.layers.rubberBand.remove(); 
                                    this.layers.rubberBand = null; 
                                    if (this.layers.rubberBandBg) {
                                        this.layers.rubberBandBg.remove();
                                        this.layers.rubberBandBg = null;
                                    }
                                }
                            } else {
                                this.state.selectedPointId = p.id;
                            }
                            this.updateAll();
                        }
                    });
                    marker.on('contextmenu', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.ADD) {
                            this.deletePoint(p.id);
                        }
                    });
                    
                    marker.on('mouseover', () => {
                        this.hoveredPoint = p; // 線の吸着判定用
                        if (this.state.mode === APP_CONFIG.MODES.ADD || this.state.mode === APP_CONFIG.MODES.LINE) {
                            this.hoverHighlightMarker.setLatLng([p.lat, p.lng]).addTo(this.map);
                        }
                        document.body.classList.add('is-hovering-point');
                    });
                    
                    marker.on('mouseout', () => {
                        this.hoveredPoint = null; // 吸着解除
                        if (this.hoverHighlightMarker && this.map.hasLayer(this.hoverHighlightMarker)) {
                            this.hoverHighlightMarker.remove();
                        }
                        document.body.classList.remove('is-hovering-point');
                    });
                });
            }

            _drawCustomItems() {
                this.state.customLines.forEach(lineData => {
                    const weight = sanitizeNumber(lineData.weight, { min: 1, max: 20, fallback: 2 });
                    const color = sanitizeHexColor(lineData.color, '#333333');
                    const dashArray = sanitizeDashArray(lineData.dashArray);
                    const safeLineId = escapeHtml(lineData.id);
                    const isSelected = this.state.selectedItem && this.state.selectedItem.type === 'line' && this.state.selectedItem.id === lineData.id;

                    // 白フチを追加
                    const bgLine = L.polyline(lineData.latlngs, { color: '#ffffff', weight: weight + 2, interactive: false }).addTo(this.layers.customLines);
                    
                    const line = L.polyline(lineData.latlngs, { 
                        color: color, 
                        weight: weight,
                        dashArray: dashArray || null
                    }).addTo(this.layers.customLines);
                    
                    if (isSelected) {
                        if (!lineData.baseLatLngs) {
                            lineData.baseLatLngs = JSON.parse(JSON.stringify(lineData.latlngs));
                        }
                        let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
                        lineData.baseLatLngs.forEach(ll => {
                            if (ll[0] < minLat) minLat = ll[0];
                            if (ll[0] > maxLat) maxLat = ll[0];
                            if (ll[1] < minLng) minLng = ll[1];
                            if (ll[1] > maxLng) maxLng = ll[1];
                        });
                        const centerLat = (minLat + maxLat) / 2;
                        const centerLng = (minLng + maxLng) / 2;
                        const rot = sanitizeNumber(lineData.rotation, { min: -360, max: 360, fallback: 0 });

                        const tl = GeoUtils.rotatePoint(maxLat, minLng, centerLat, centerLng, rot);
                        const tr = GeoUtils.rotatePoint(maxLat, maxLng, centerLat, centerLng, rot);
                        const br = GeoUtils.rotatePoint(minLat, maxLng, centerLat, centerLng, rot);
                        const bl = GeoUtils.rotatePoint(minLat, minLng, centerLat, centerLng, rot);

                        // 四角い点線の枠
                        L.polyline([tl, tr, br, bl, tl], {
                            color: '#1668dc',
                            weight: 1.5,
                            dashArray: '5, 5',
                            opacity: 0.85,
                            interactive: false
                        }).addTo(this.layers.customLines);

                        // 上辺中央と回転ドングル（20px上）の座標計算
                        const topEdgeLatLng = GeoUtils.rotatePoint(maxLat, centerLng, centerLat, centerLng, rot);
                        const cPt = this.map.project(L.latLng(centerLat, centerLng));
                        const cPtOffset = this.map.unproject(cPt.add([0, -20]));
                        const latOffset = Math.abs(cPtOffset.lat - centerLat);
                        const topHandleLatLng = GeoUtils.rotatePoint(maxLat + latOffset, centerLng, centerLat, centerLng, rot);

                        // 枠からドングルへの線
                        L.polyline([topEdgeLatLng, topHandleLatLng], {
                            color: '#1668dc',
                            weight: 2,
                            interactive: false
                        }).addTo(this.layers.customLines);

                        // 回転ドングル
                        const handleIcon = L.divIcon({
                            className: 'custom-line-rotator',
                            html: `<div class="rotation-handle" data-id="${safeLineId}" data-type="line" style="position:relative; left:0; top:0; width:12px; height:12px; background:#fff; border:2px solid #1668dc; border-radius:50%; cursor:grab; margin:-6px 0 0 -6px; pointer-events:auto;"></div>`,
                            iconSize: [0, 0]
                        });
                        L.marker(topHandleLatLng, { icon: handleIcon, interactive: true, zIndexOffset: 1000 }).addTo(this.layers.customLines);

                        // 四隅の拡縮ハンドル
                        const corners = [
                            { pos: tl, id: 'tl' },
                            { pos: tr, id: 'tr' },
                            { pos: br, id: 'br' },
                            { pos: bl, id: 'bl' }
                        ];
                        corners.forEach(c => {
                            const scaleIcon = L.divIcon({
                                className: 'custom-line-scaler',
                                html: `<div class="scale-handle" data-id="${safeLineId}" data-corner="${c.id}" style="width:8px; height:8px; background:#fff; border:1px solid #000; margin:-4px 0 0 -4px; cursor:crosshair; pointer-events:auto;"></div>`,
                                iconSize: [0, 0]
                            });
                            L.marker(c.pos, { icon: scaleIcon, interactive: true, zIndexOffset: 1000 }).addTo(this.layers.customLines);
                        });
                    }

                    line.on('mousedown', (e) => {
                        if (this.state.mode === APP_CONFIG.MODES.SELECT) {
                            L.DomEvent.stopPropagation(e);
                            this.isDraggingCustomLine = true;
                            this.dragLineId = lineData.id;
                            this.dragLineStartLatLng = e.latlng;
                            this.dragLineOriginalLatLngs = JSON.parse(JSON.stringify(lineData.latlngs));
                            if (!lineData.baseLatLngs) {
                                lineData.baseLatLngs = JSON.parse(JSON.stringify(lineData.latlngs));
                            }
                            this.dragLineOriginalBaseLatLngs = JSON.parse(JSON.stringify(lineData.baseLatLngs));
                            this.map.dragging.disable();
                        }
                    });

                    line.on('click', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.SELECT) {
                            this.selectItem('line', lineData.id);
                        }
                    });
                    line.on('contextmenu', (e) => {
                        if (this.state.mode === APP_CONFIG.MODES.DRAW_LINE) {
                            L.DomEvent.stopPropagation(e);
                            this.state.customLines = this.state.customLines.filter(l => l.id !== lineData.id);
                            this.updateAll();
                        }
                    });
                });

                this.state.customTexts.forEach(textData => {
                    const fontSize = sanitizeNumber(textData.fontSize, { min: 6, max: 200, fallback: 16 });
                    const color = sanitizeHexColor(textData.color, '#000000');
                    const rotation = sanitizeNumber(textData.rotation, { min: -360, max: 360, fallback: 0 });
                    const safeTextId = escapeHtml(textData.id);
                    const safeTextHtml = escapeHtml(String(textData.text ?? '')).replace(/\r?\n/g, '<br>');
                    const isSelected = this.state.selectedItem && this.state.selectedItem.type === 'text' && this.state.selectedItem.id === textData.id;

                    let handleHtml = '';
                    let highlightStyle = 'outline: 2px dashed transparent;';
                    if (isSelected) {
                        highlightStyle = 'outline: 2px dashed #1668dc; outline-offset: 2px; background-color: rgba(22, 104, 220, 0.14); border-radius: 4px;';
                        handleHtml = `
                            <div class="rotation-handle-wrapper" style="top: 0; left: 50%; transform: translateX(-50%);">
                                <div class="rotation-line" style="bottom: 100%;"></div>
                                <div class="rotation-handle" data-id="${safeTextId}" data-type="text" style="bottom: calc(100% + 20px);"></div>
                            </div>
                        `;
                    }

                    const htmlContent = `
                        <div style="position:absolute; left:0; top:0; transform: translate(-50%, -50%) rotate(${rotation}deg); white-space: nowrap; width: max-content; pointer-events: none;">
                            <div style="position:relative; font-size: ${fontSize}px; color: ${color}; padding: 2px 4px; transition: outline-color 0.2s; ${highlightStyle} pointer-events: auto;">
                                ${handleHtml}
                                ${safeTextHtml}
                            </div>
                        </div>
                    `;
                    
                    const icon = L.divIcon({ className: 'custom-text-marker', html: htmlContent, iconSize: [0,0] });
                    const isDraggable = this.state.mode === APP_CONFIG.MODES.SELECT || this.state.mode === APP_CONFIG.MODES.ADD_TEXT;
                    const marker = L.marker([textData.lat, textData.lng], { icon, draggable: isDraggable }).addTo(this.layers.customTexts);
                    
                    marker.on('mousedown', (e) => {
                        if (this.state.mode === APP_CONFIG.MODES.SELECT) {
                            this.selectItem('text', textData.id);
                        }
                    });

                    marker.on('dragstart', () => {
                        if (this.state.mode === APP_CONFIG.MODES.SELECT) this.selectItem('text', textData.id);
                    });

                    marker.on('dragend', (e) => {
                        const newPos = e.target.getLatLng();
                        textData.lat = newPos.lat;
                        textData.lng = newPos.lng;
                        if (this.state.mode === APP_CONFIG.MODES.SELECT) {
                            this.selectItem('text', textData.id);
                        }
                        this.saveState();
                    });

                    marker.on('contextmenu', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.SELECT || this.state.mode === APP_CONFIG.MODES.ADD_TEXT) {
                            this.state.customTexts = this.state.customTexts.filter(t => t.id !== textData.id);
                            if (this.state.selectedItem && this.state.selectedItem.id === textData.id) this.clearSelection();
                            this.updateAll();
                        }
                    });

                    marker.on('dblclick', (e) => {
                        L.DomEvent.stopPropagation(e);
                        if (this.state.mode === APP_CONFIG.MODES.SELECT || this.state.mode === APP_CONFIG.MODES.ADD_TEXT) {
                            this.pendingTextAction = (newText) => {
                                if (newText.trim() === '') {
                                    this.state.customTexts = this.state.customTexts.filter(t => t.id !== textData.id);
                                    if (this.state.selectedItem && this.state.selectedItem.id === textData.id) this.clearSelection();
                                } else {
                                    textData.text = newText;
                                    if (this.state.selectedItem && this.state.selectedItem.id === textData.id) this.updateEditPanel();
                                }
                                this.updateAll();
                            };
                            this.els.addTextArea.value = textData.text;
                            this._openModal(this.els.addTextModal, this.els.addTextArea);
                        }
                    });
                });
            }

            _createIconButton(text, title, typeClass, onClick) {
                const btn = document.createElement('button');
                btn.className = `btn-icon ${typeClass}`;
                btn.textContent = text;
                btn.title = title;
                btn.addEventListener('click', onClick);
                return btn;
            }

            getDefaultFilename() {
                let filename = '';
                const nendo = this.state.attributes.find(a => a.name === '年度')?.value || '';
                const jigyo = this.state.attributes.find(a => a.name === '事業名')?.value || '';
                const owner = this.state.attributes.find(a => a.name === '所有者名')?.value || '';
                const biko = this.state.attributes.find(a => a.name === '備考')?.value || '';
                
                if (nendo) filename += nendo + '_';
                if (jigyo) filename += jigyo + '_';
                if (owner) filename += owner + '_';
                if (biko) filename += biko;
                
                return sanitizeFilename(filename.replace(/_+$/, '') || 'GNSStoGIS_Export', 'GNSStoGIS_Export');
            }

            applyAttrPasteModal() {
                const text = this.els.attrPasteArea.value;
                if (!text.trim()) return this.showToast('データが入力されていません。');
                
                const lines = text.split(/\r?\n/).filter(line => line.trim()).slice(0, LIMITS.MAX_ATTRIBUTES);
                const isSingleCol = lines.every(line => line.split(/\t|,/).length === 1);
                
                if (isSingleCol) {
                    lines.forEach((line, i) => {
                        if (i < this.state.attributes.length) {
                            this.state.attributes[i].value = sanitizeString(line.trim(), LIMITS.MAX_ATTR_LEN, { singleLine: true });
                        }
                    });
                } else {
                    this.state.attributes = [];
                    lines.forEach(line => {
                        const parts = line.split(/\t|,/).map(s => s.trim());
                        this.state.attributes.push({
                            name: sanitizeString(parts[0] || '', LIMITS.MAX_ATTR_LEN, { singleLine: true }),
                            value: sanitizeString(parts[1] || '', LIMITS.MAX_ATTR_LEN, { singleLine: true })
                        });
                    });
                }
                
                this.updateAll();
                this.showToast('属性データを反映しました。');
                this._closeModal(this.els.attrPasteModal);
            }

            copyAttrToClipboard() {
                if (this.state.attributes.length === 0) return this.showToast('コピーするデータがありません。');
                let text = "";
                this.state.attributes.forEach(a => {
                    text += `${sanitizeTsvCell(a.name)}\t${sanitizeTsvCell(a.value)}\n`;
                });
                this._copyTextToClipboard(text.trimEnd(), '属性データをクリップボードにコピーしました。');
            }

            applySurveyPasteModal() {
                const text = this.els.surveyPasteArea.value;
                if (!text.trim()) return this.showToast('データが入力されていません。');
                
                const remaining = LIMITS.MAX_POINTS - this.state.points.length;
                if (remaining <= 0) {
                    return this.showToast(`測点は最大${LIMITS.MAX_POINTS}点までです。`);
                }

                const lines = text.split(/\r?\n/).filter(line => line.trim());
                let addedCount = 0;
                const newPointIds = [];
                
                for (const line of lines) {
                    if (addedCount >= remaining) break;
                    const parts = line.split(/\t|,/).map(s => s.trim());
                    if (parts.length >= 2) {
                        let name, lat, lng;
                        if (parts.length === 2) {
                            lat = Number(parts[0]);
                            lng = Number(parts[1]);
                            name = `${this.pointIdCounter}`;
                        } else {
                            name = sanitizeString(parts[0], LIMITS.MAX_NAME_LEN, { singleLine: true });
                            lat = Number(parts[1]);
                            lng = Number(parts[2]);
                        }
                        if (isValidLatLng(lat, lng)) {
                            const id = 'p' + this.pointIdCounter++;
                            this.state.points.push({ id, name, lat, lng });
                            newPointIds.push(id);
                            addedCount++;
                        }
                    }
                }
                
                if (addedCount > 0) {
                    let msg = `${addedCount}件の測点データを追加しました。`;
                    
                    if (this.els.chkPastePolygon.checked && newPointIds.length >= 3) {
                        for (let i = 0; i < newPointIds.length; i++) {
                            const id1 = newPointIds[i];
                            const id2 = newPointIds[(i + 1) % newPointIds.length];
                            const exists = this.state.edges.some(e => (e.from === id1 && e.to === id2) || (e.from === id2 && e.to === id1));
                            if (!exists) {
                                this.state.edges.push({ from: id1, to: id2 });
                            }
                        }
                        msg = `${addedCount}件の測点データを追加し、ポリゴンとして結線しました。`;
                    }

                    this.updateAll();
                    setTimeout(() => this.fitBoundsToPoints(true), 250);
                    this.showToast(msg);
                    this._closeModal(this.els.surveyPasteModal);
                } else {
                    this.showToast('有効なデータが見つかりませんでした。形式を確認してください。');
                }
            }

            copySurveyToClipboard() {
                if (this.state.points.length === 0) return this.showToast('コピーするデータがありません。');
                let text = "測点名\t緯度\t経度\n";
                this.state.points.forEach(p => {
                    text += `${sanitizeTsvCell(p.name)}\t${p.lat.toFixed(8)}\t${p.lng.toFixed(8)}\n`;
                });
                this._copyTextToClipboard(text, '測量データをクリップボードにコピーしました。');
            }


            renderAttrTable() { this.tableRenderer.renderAttrTable(); }
            renderTable() { this.tableRenderer.renderTable(); }
            renderAreaResults() { this.tableRenderer.renderAreaResults(); }
            copyAreaToClipboard() { this.tableRenderer.copyAreaToClipboard(); }


            executeSaveJson() { this.exportService.executeSaveJson(); }
            getAllFilesFromDataTransfer(dataTransfer) { return this.exportService.getAllFilesFromDataTransfer(dataTransfer); }
            traverseFileTree(item, files) { return this.exportService.traverseFileTree(item, files); }
            loadJsonFromFile(event) { return this.exportService.loadJsonFromFile(event); }
            handleFiles(files) { return this.exportService.handleFiles(files); }
            showLoadPreviewModal() { this.exportService.showLoadPreviewModal(); }
            selectPreviewFile(index) { this.exportService.selectPreviewFile(index); }
            generatePreviewSVG(points, edges, areas, data = null) { return this.exportService.generatePreviewSVG(points, edges, areas, data); }
            applyLoadData() { this.exportService.applyLoadData(); }
            executeExportGeoJSON() { this.exportService.executeExportGeoJSON(); }
            openPrintLayoutWindow() { this.exportService.openPrintLayoutWindow(); }

            addDemoData() {
                const defaultData = {
                  "points": [
                    {"id": "p1", "name": "1", "lat": 34.13404829, "lng": 135.5017165},
                    {"id": "p2", "name": "2", "lat": 34.13433871, "lng": 135.5018832},
                    {"id": "p3", "name": "3", "lat": 34.13418358, "lng": 135.5022936},
                    {"id": "p4", "name": "4", "lat": 34.13405929, "lng": 135.5025381},
                    {"id": "p5", "name": "5", "lat": 34.13400244, "lng": 135.5026457},
                    {"id": "p6", "name": "6", "lat": 34.13376205, "lng": 135.5028236},
                    {"id": "p7", "name": "7", "lat": 34.13341211, "lng": 135.5030163},
                    {"id": "p8", "name": "8", "lat": 34.13321849, "lng": 135.5032157},
                    {"id": "p9", "name": "9", "lat": 34.13311732, "lng": 135.5032452},
                    {"id": "p10", "name": "10", "lat": 34.13292034, "lng": 135.503339},
                    {"id": "p11", "name": "11", "lat": 34.13273933, "lng": 135.5034836},
                    {"id": "p12", "name": "12", "lat": 34.1326124, "lng": 135.5035013},
                    {"id": "p13", "name": "13", "lat": 34.13254633, "lng": 135.5033672},
                    {"id": "p14", "name": "14", "lat": 34.13241911, "lng": 135.503195},
                    {"id": "p15", "name": "15", "lat": 34.13242275, "lng": 135.5030156},
                    {"id": "p16", "name": "16", "lat": 34.13240737, "lng": 135.5027221},
                    {"id": "p17", "name": "17", "lat": 34.1323301, "lng": 135.5023658},
                    {"id": "p18", "name": "18", "lat": 34.13224491, "lng": 135.5021522},
                    {"id": "p19", "name": "19", "lat": 34.13218441, "lng": 135.5019085},
                    {"id": "p20", "name": "20", "lat": 34.13234878, "lng": 135.5016766},
                    {"id": "p21", "name": "21", "lat": 34.13247685, "lng": 135.5014894},
                    {"id": "p22", "name": "22", "lat": 34.13253097, "lng": 135.5015774},
                    {"id": "p23", "name": "23", "lat": 34.13260999, "lng": 135.5016615},
                    {"id": "p24", "name": "24", "lat": 34.13267637, "lng": 135.5017693},
                    {"id": "p25", "name": "25", "lat": 34.13276028, "lng": 135.5018834},
                    {"id": "p26", "name": "26", "lat": 34.13285292, "lng": 135.5019102},
                    {"id": "p27", "name": "27", "lat": 34.13295731, "lng": 135.5019728},
                    {"id": "p28", "name": "28", "lat": 34.13312587, "lng": 135.5020486},
                    {"id": "p29", "name": "29", "lat": 34.13329049, "lng": 135.5020538},
                    {"id": "p30", "name": "30", "lat": 34.13348977, "lng": 135.5019688},
                    {"id": "p31", "name": "31", "lat": 34.13370562, "lng": 135.5018919},
                    {"id": "p32", "name": "32", "lat": 34.13382126, "lng": 135.501866},
                    {"id": "p33", "name": "33", "lat": 34.13392602, "lng": 135.5017583},
                    {"id": "p34", "name": "34", "lat": 34.13400221, "lng": 135.5017623},
                    {"id": "p35", "name": "35", "lat": 34.13324823, "lng": 135.50239081},
                    {"id": "p36", "name": "36", "lat": 34.13346581, "lng": 135.50275019},
                    {"id": "p37", "name": "37", "lat": 34.13306627, "lng": 135.50301302},
                    {"id": "p38", "name": "38", "lat": 34.13302183, "lng": 135.502423},
                    {"id": "p39", "name": "39", "lat": 34.134438, "lng": 135.50216017},
                    {"id": "p40", "name": "40", "lat": 34.13444688, "lng": 135.50249273},
                    {"id": "p41", "name": "41", "lat": 34.13474875, "lng": 135.50250345},
                    {"id": "p42", "name": "42", "lat": 34.13477983, "lng": 135.50300766},
                    {"id": "p43", "name": "43", "lat": 34.13448684, "lng": 135.50302911},
                    {"id": "p44", "name": "45", "lat": 34.13370109, "lng": 135.50160233},
                    {"id": "p45", "name": "46", "lat": 34.13359898, "lng": 135.50132877},
                    {"id": "p46", "name": "47", "lat": 34.13341254, "lng": 135.5011464}
                  ],
                  "edges": [
                    {"from": "p1", "to": "p2"}, {"from": "p2", "to": "p3"}, {"from": "p3", "to": "p4"}, {"from": "p4", "to": "p5"},
                    {"from": "p5", "to": "p6"}, {"from": "p6", "to": "p7"}, {"from": "p7", "to": "p8"}, {"from": "p8", "to": "p9"},
                    {"from": "p9", "to": "p10"}, {"from": "p10", "to": "p11"}, {"from": "p11", "to": "p12"}, {"from": "p12", "to": "p13"},
                    {"from": "p13", "to": "p14"}, {"from": "p14", "to": "p15"}, {"from": "p15", "to": "p16"}, {"from": "p16", "to": "p17"},
                    {"from": "p17", "to": "p18"}, {"from": "p18", "to": "p19"}, {"from": "p19", "to": "p20"}, {"from": "p20", "to": "p21"},
                    {"from": "p21", "to": "p22"}, {"from": "p22", "to": "p23"}, {"from": "p23", "to": "p24"}, {"from": "p24", "to": "p25"},
                    {"from": "p25", "to": "p26"}, {"from": "p26", "to": "p27"}, {"from": "p27", "to": "p28"}, {"from": "p28", "to": "p29"},
                    {"from": "p29", "to": "p30"}, {"from": "p30", "to": "p31"}, {"from": "p31", "to": "p32"}, {"from": "p32", "to": "p33"},
                    {"from": "p33", "to": "p34"}, {"from": "p34", "to": "p1"}, {"from": "p35", "to": "p36"}, {"from": "p36", "to": "p37"},
                    {"from": "p37", "to": "p38"}, {"from": "p38", "to": "p35"}, {"from": "p39", "to": "p40"}, {"from": "p40", "to": "p41"},
                    {"from": "p41", "to": "p42"}, {"from": "p42", "to": "p43"}, {"from": "p44", "to": "p45"}, {"from": "p45", "to": "p46"},
                    {"from": "p44", "to": "p32"}, {"from": "p2", "to": "p39"}, {"from": "p40", "to": "p43"}, {"from": "p29", "to": "p6"}
                  ],
                  "customTexts": [],
                  "customLines": [],
                  "attributes": [
                    { "name": "年度", "value": "令和8年度" },
                    { "name": "事業名", "value": "育成複層林整備" },
                    { "name": "所有者名", "value": "山田太郎" },
                    { "name": "備考", "value": "No.10" }
                  ],
                  "pointIdCounter": 47
                };

                this.state.points = defaultData.points;
                this.state.edges = defaultData.edges;
                this.state.attributes = defaultData.attributes;
                this.state.customTexts = defaultData.customTexts;
                this.state.customLines = defaultData.customLines;
                this.pointIdCounter = defaultData.pointIdCounter;

                this.updateAll();
                setTimeout(() => this.fitBoundsToPoints(true), 250);
            }
        }