import { APP_CONFIG } from '../config/constants.js';

export const LIMITS = Object.freeze({
    MAX_FILES: 100,
    MAX_FILE_SIZE_BYTES: 10 * 1024 * 1024,
    MAX_DIR_DEPTH: 5,
    MAX_POINTS: 50000,
    MAX_EDGES: 100000,
    MAX_ATTRIBUTES: 500,
    MAX_CUSTOM_LINES: 5000,
    MAX_LINE_VERTICES: 10000,
    MAX_CUSTOM_TEXTS: 5000,
    MAX_NAME_LEN: 200,
    MAX_ATTR_LEN: 500,
    MAX_TEXT_LEN: 2000,
    MAX_FILENAME_LEN: 100
});

export const ALLOWED_TILE_URLS = new Set([
    APP_CONFIG.MAP.TILE_STD,
    APP_CONFIG.MAP.TILE_PHOTO,
    APP_CONFIG.MAP.TILE_PALE
]);

export const ALLOWED_PAPER_SIZES = new Set(['A4', 'A3', 'A2', 'A1', 'A0']);
export const ALLOWED_PAPER_ORIENTS = new Set(['landscape', 'portrait']);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const DASH_ARRAY_RE = /^\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?)*$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const BIDI_AND_CTRL_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\x00-\x1f\x7f]/g;
const CTRL_KEEP_NEWLINE_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const PLAIN_NUMBER_RE = /^[+-]?\d+(?:\.\d+)?$/;

export function isForbiddenKey(key) {
    return typeof key !== 'string' || FORBIDDEN_KEYS.has(key);
}

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => {
        switch (ch) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&#39;';
            default: return ch;
        }
    });
}

export function escapeScriptJson(data, replacer = null) {
    const serialized = JSON.stringify(data, replacer);
    const json = serialized === undefined ? 'null' : serialized;
    return json
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

export function sanitizeNumber(value, { min = -Infinity, max = Infinity, fallback = 0 } = {}) {
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
}

export function isValidLatLng(lat, lng) {
    return (
        typeof lat === 'number' &&
        typeof lng === 'number' &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
    );
}

export function sanitizeHexColor(value, fallback = '#000000') {
    if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
        return value.trim();
    }
    return fallback;
}

export function sanitizeDashArray(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 32) return '';
    return DASH_ARRAY_RE.test(trimmed) ? trimmed : '';
}

export function sanitizeTileUrl(value) {
    if (typeof value === 'string' && ALLOWED_TILE_URLS.has(value)) {
        return value;
    }
    return APP_CONFIG.MAP.TILE_STD;
}

export function sanitizePaperSize(value) {
    if (typeof value === 'string' && ALLOWED_PAPER_SIZES.has(value)) {
        return value;
    }
    return 'A4';
}

export function sanitizePaperOrient(value) {
    if (typeof value === 'string' && ALLOWED_PAPER_ORIENTS.has(value)) {
        return value;
    }
    return 'landscape';
}

export function sanitizeId(value, fallback = 'id_0') {
    if (typeof value === 'string' && SAFE_ID_RE.test(value)) {
        return value;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const str = String(value);
        if (SAFE_ID_RE.test(str)) return str;
    }
    return fallback;
}

export function sanitizeString(value, maxLen = 500, { singleLine = false } = {}) {
    let s = String(value ?? '').replace(CTRL_KEEP_NEWLINE_RE, '');
    if (singleLine) {
        s = s.replace(/[\r\n]+/g, ' ');
    }
    if (s.length > maxLen) {
        s = s.slice(0, maxLen);
    }
    return s;
}

export function sanitizeFilename(value, fallback = 'GNSStoGIS_Export') {
    let s = String(value ?? '')
        .replace(BIDI_AND_CTRL_RE, '')
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .replace(/\.{2,}/g, '_')
        .slice(0, LIMITS.MAX_FILENAME_LEN)
        .replace(/^[.\s]+|[.\s]+$/g, '');
    if (!s) return fallback;
    if (WINDOWS_RESERVED_RE.test(s)) {
        s = '_' + s;
    }
    return s.slice(0, LIMITS.MAX_FILENAME_LEN);
}

export function sanitizeTsvCell(value) {
    const s = String(value ?? '')
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
        .replace(/[\r\n\t]+/g, ' ');
    if (/^[=@]/.test(s) || (/^[+-]/.test(s) && !PLAIN_NUMBER_RE.test(s))) {
        return "'" + s;
    }
    return s;
}

export function safeLocalStorageGet(key) {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) return null;
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function safeLocalStorageSet(key, value) {
    try {
        if (typeof localStorage === 'undefined' || !localStorage) return false;
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function makeUniqueId(candidate, usedIds, prefix) {
    let id = sanitizeId(candidate, `${prefix}_1`);
    if (!usedIds.has(id)) {
        usedIds.add(id);
        return id;
    }
    let suffix = 1;
    while (true) {
        const suffixStr = `_${suffix++}`;
        const base = id.slice(0, Math.max(1, 64 - suffixStr.length));
        const nextId = base + suffixStr;
        if (!usedIds.has(nextId)) {
            usedIds.add(nextId);
            return nextId;
        }
    }
}

function normalizeLatLngList(rawList) {
    if (!Array.isArray(rawList)) return [];
    const result = [];
    const max = Math.min(rawList.length, LIMITS.MAX_LINE_VERTICES);
    for (let i = 0; i < max; i++) {
        const entry = rawList[i];
        let lat, lng;
        if (Array.isArray(entry) && entry.length >= 2) {
            lat = entry[0];
            lng = entry[1];
        } else if (isPlainObject(entry)) {
            lat = entry.lat;
            lng = entry.lng;
        } else {
            continue;
        }
        if (isValidLatLng(lat, lng)) {
            result.push([lat, lng]);
        }
    }
    return result;
}

export function sanitizeAppData(raw, defaultAttributes = APP_CONFIG.DEFAULT_ATTRIBUTES) {
    if (!isPlainObject(raw) || !Array.isArray(raw.points) || !Array.isArray(raw.edges)) {
        return null;
    }

    const usedPointIds = new Set();
    const idMap = new Map();
    const points = [];
    const pointLimit = Math.min(raw.points.length, LIMITS.MAX_POINTS);

    for (let i = 0; i < pointLimit; i++) {
        const p = raw.points[i];
        if (!isPlainObject(p) || !isValidLatLng(p.lat, p.lng)) continue;
        const rawKey = (typeof p.id === 'string' || typeof p.id === 'number') ? String(p.id) : '';
        if (rawKey && idMap.has(rawKey)) continue;
        const safeId = makeUniqueId(p.id, usedPointIds, `p${points.length + 1}`);
        if (rawKey) {
            idMap.set(rawKey, safeId);
        }
        points.push({
            id: safeId,
            name: sanitizeString(p.name ?? '', LIMITS.MAX_NAME_LEN, { singleLine: true }),
            lat: p.lat,
            lng: p.lng
        });
    }

    const seenEdges = new Set();
    const edges = [];
    const edgeLimit = Math.min(raw.edges.length, LIMITS.MAX_EDGES);

    for (let i = 0; i < edgeLimit; i++) {
        const e = raw.edges[i];
        if (!isPlainObject(e)) continue;
        const rawFrom = (typeof e.from === 'string' || typeof e.from === 'number') ? String(e.from) : '';
        const rawTo = (typeof e.to === 'string' || typeof e.to === 'number') ? String(e.to) : '';
        const from = idMap.get(rawFrom);
        const to = idMap.get(rawTo);
        if (!from || !to || from === to) continue;
        const edgeKey = from < to ? `${from}|${to}` : `${to}|${from}`;
        if (seenEdges.has(edgeKey)) continue;
        seenEdges.add(edgeKey);
        edges.push({ from, to });
    }

    let attributes;
    if (Array.isArray(raw.attributes)) {
        attributes = [];
        const attrLimit = Math.min(raw.attributes.length, LIMITS.MAX_ATTRIBUTES);
        for (let i = 0; i < attrLimit; i++) {
            const a = raw.attributes[i];
            if (!isPlainObject(a)) continue;
            attributes.push({
                name: sanitizeString(a.name ?? '', LIMITS.MAX_ATTR_LEN, { singleLine: true }),
                value: sanitizeString(a.value ?? '', LIMITS.MAX_ATTR_LEN, { singleLine: true })
            });
        }
    } else {
        attributes = (Array.isArray(defaultAttributes) ? defaultAttributes : []).map(a => ({
            name: sanitizeString(a?.name ?? '', LIMITS.MAX_ATTR_LEN, { singleLine: true }),
            value: sanitizeString(a?.value ?? '', LIMITS.MAX_ATTR_LEN, { singleLine: true })
        }));
    }

    const customLines = [];
    if (Array.isArray(raw.customLines)) {
        const usedLineIds = new Set();
        const lineLimit = Math.min(raw.customLines.length, LIMITS.MAX_CUSTOM_LINES);
        for (let i = 0; i < lineLimit; i++) {
            const l = raw.customLines[i];
            if (!isPlainObject(l)) continue;
            const latlngs = normalizeLatLngList(l.latlngs);
            if (latlngs.length < 2) continue;
            const baseCandidate = normalizeLatLngList(l.baseLatLngs);
            const baseLatLngs = baseCandidate.length >= 2
                ? baseCandidate
                : latlngs.map(([lat, lng]) => [lat, lng]);
            customLines.push({
                id: makeUniqueId(l.id, usedLineIds, `cline_${customLines.length + 1}`),
                latlngs,
                baseLatLngs,
                weight: sanitizeNumber(l.weight, { min: 1, max: 20, fallback: 2 }),
                color: sanitizeHexColor(l.color, '#333333'),
                dashArray: sanitizeDashArray(l.dashArray),
                rotation: sanitizeNumber(l.rotation, { min: -360, max: 360, fallback: 0 })
            });
        }
    }

    const customTexts = [];
    if (Array.isArray(raw.customTexts)) {
        const usedTextIds = new Set();
        const textLimit = Math.min(raw.customTexts.length, LIMITS.MAX_CUSTOM_TEXTS);
        for (let i = 0; i < textLimit; i++) {
            const t = raw.customTexts[i];
            if (!isPlainObject(t) || !isValidLatLng(t.lat, t.lng)) continue;
            customTexts.push({
                id: makeUniqueId(t.id, usedTextIds, `ctext_${customTexts.length + 1}`),
                text: sanitizeString(t.text ?? '', LIMITS.MAX_TEXT_LEN),
                lat: t.lat,
                lng: t.lng,
                fontSize: sanitizeNumber(t.fontSize, { min: 6, max: 200, fallback: 16 }),
                color: sanitizeHexColor(t.color, '#000000'),
                rotation: sanitizeNumber(t.rotation, { min: -360, max: 360, fallback: 0 })
            });
        }
    }

    const minCounter = points.length + 1;
    const rawCounter = Number(raw.pointIdCounter);
    const pointIdCounter = Number.isSafeInteger(rawCounter) && rawCounter >= minCounter && rawCounter <= 1000000000
        ? rawCounter
        : minCounter;

    return {
        points,
        edges,
        attributes,
        customTexts,
        customLines,
        pointIdCounter
    };
}
