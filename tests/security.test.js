import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {
    LIMITS,
    escapeHtml,
    escapeScriptJson,
    isForbiddenKey,
    isValidLatLng,
    sanitizeDashArray,
    sanitizeFilename,
    sanitizeHexColor,
    sanitizeId,
    sanitizeNumber,
    sanitizePaperOrient,
    sanitizePaperSize,
    sanitizeString,
    sanitizeTileUrl,
    sanitizeTsvCell,
    sanitizeAppData
} from '../src/utils/SecurityUtils.js';
import { APP_CONFIG } from '../src/config/constants.js';
import { GeoUtils } from '../src/utils/GeoUtils.js';
import { PolygonDetector } from '../src/utils/PolygonDetector.js';
import {
    buildGeoJsonFeatureCollection,
    buildPreviewSVG,
    buildPrintLayoutHtml
} from '../src/utils/PrintExportBuilder.js';

test('escapeHtml escapes all HTML special characters', () => {
    assert.equal(
        escapeHtml(`<script>alert("x" & 'y')</script>`),
        '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
    );
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
});

test('escapeScriptJson prevents script tag breakout and line separator injection', () => {
    const payload = { text: '</script><script>alert(1)</script>&\u2028\u2029' };
    const escaped = escapeScriptJson(payload);
    assert.equal(escaped.includes('<'), false);
    assert.equal(escaped.includes('>'), false);
    assert.equal(escaped.includes('&'), false);
    assert.equal(escaped.includes('\u2028'), false);
    assert.equal(escaped.includes('\u2029'), false);
    assert.deepEqual(JSON.parse(escaped), payload);
});

test('sanitizeHexColor and sanitizeDashArray block CSS/SVG attribute injection', () => {
    assert.equal(sanitizeHexColor('#abc'), '#abc');
    assert.equal(sanitizeHexColor('#1a2B3c'), '#1a2B3c');
    assert.equal(sanitizeHexColor('red" onload="alert(1)', '#000000'), '#000000');
    assert.equal(sanitizeHexColor('javascript:alert(1)', '#333333'), '#333333');

    assert.equal(sanitizeDashArray('5, 5'), '5, 5');
    assert.equal(sanitizeDashArray('15, 5, 2, 5'), '15, 5, 2, 5');
    assert.equal(sanitizeDashArray('5" onload="alert(1)'), '');
    assert.equal(sanitizeDashArray('1,'.repeat(25)), '');
});

test('sanitizeFilename blocks path traversal, control/BiDi chars, and Windows reserved names', () => {
    const traversed = sanitizeFilename('../../etc/passwd');
    assert.equal(traversed, '___etc_passwd');
    assert.equal(traversed.includes('..'), false);
    assert.equal(traversed.includes('/'), false);
    assert.equal(traversed.includes('\\'), false);
    assert.equal(sanitizeFilename('file\u202Etxt\x00.json'), 'filetxt.json');
    assert.equal(sanitizeFilename('CON'), '_CON');
    assert.equal(sanitizeFilename('nul.txt'), '_nul.txt');
    assert.equal(sanitizeFilename('lpt1'), '_lpt1');
    assert.equal(sanitizeFilename('...   ...'), 'GNSStoGIS_Export');
    assert.equal(sanitizeFilename('a'.repeat(200)).length, LIMITS.MAX_FILENAME_LEN);
    assert.equal(sanitizeFilename('令和8年度_テスト'), '令和8年度_テスト');
});

test('allowlist sanitizers reject unexpected tile URLs, paper sizes, and orientations', () => {
    assert.equal(sanitizeTileUrl(APP_CONFIG.MAP.TILE_PHOTO), APP_CONFIG.MAP.TILE_PHOTO);
    assert.equal(sanitizeTileUrl('https://evil.example/{z}/{x}/{y}.png'), APP_CONFIG.MAP.TILE_STD);
    assert.equal(sanitizeTileUrl('javascript:alert(1)'), APP_CONFIG.MAP.TILE_STD);

    assert.equal(sanitizePaperSize('A3'), 'A3');
    assert.equal(sanitizePaperSize('A4; } body { background: url(https://evil) }'), 'A4');

    assert.equal(sanitizePaperOrient('portrait'), 'portrait');
    assert.equal(sanitizePaperOrient('landscape; background:red'), 'landscape');
});

test('sanitizeTsvCell strips control/tab/newline chars and neutralizes formula injection', () => {
    assert.equal(sanitizeTsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeTsvCell('@cmd'), "'@cmd");
    assert.equal(sanitizeTsvCell('+cmd|calc!A0'), "'+cmd|calc!A0");
    assert.equal(sanitizeTsvCell('-1+2'), "'-1+2");
    assert.equal(sanitizeTsvCell('-12.34'), '-12.34');
    assert.equal(sanitizeTsvCell('+35.123'), '+35.123');
    assert.equal(sanitizeTsvCell('a\tb\nc\r\nd'), 'a b c d');
});

test('sanitizeNumber, isValidLatLng, sanitizeId, sanitizeString, isForbiddenKey behave securely', () => {
    assert.equal(sanitizeNumber('15', { min: 1, max: 20, fallback: 2 }), 15);
    assert.equal(sanitizeNumber(999, { min: 1, max: 20, fallback: 2 }), 20);
    assert.equal(sanitizeNumber(NaN, { min: 1, max: 20, fallback: 2 }), 2);
    assert.equal(sanitizeNumber(Infinity, { min: 1, max: 20, fallback: 2 }), 2);

    assert.equal(isValidLatLng(0, 0), true);
    assert.equal(isValidLatLng(35.0, 139.0), true);
    assert.equal(isValidLatLng(91, 139), false);
    assert.equal(isValidLatLng(35, 181), false);
    assert.equal(isValidLatLng(NaN, 139), false);

    assert.equal(sanitizeId('point_1-a', 'fb'), 'point_1-a');
    assert.equal(sanitizeId('"><img src=x>', 'fb'), 'fb');
    assert.equal(sanitizeString('hi\x00there\nline2', 100, { singleLine: true }), 'hithere line2');

    assert.equal(isForbiddenKey('__proto__'), true);
    assert.equal(isForbiddenKey('constructor'), true);
    assert.equal(isForbiddenKey('prototype'), true);
    assert.equal(isForbiddenKey('所有者名'), false);
});

test('sanitizeAppData validates schema, remaps unsafe IDs, deduplicates edges, and enforces bounds', () => {
    assert.equal(sanitizeAppData(null), null);
    assert.equal(sanitizeAppData([]), null);
    assert.equal(sanitizeAppData({ points: 'bad', edges: [] }), null);

    const malicious = {
        points: [
            { id: 'bad"id>1', name: '<b>P1</b>\nX', lat: 34.1, lng: 135.5 },
            { id: 'p2', name: 'P2', lat: 34.2, lng: 135.6 },
            { id: 'p3', name: 'InvalidLat', lat: 999, lng: 135.6 },
            { id: 'p4', name: 'NaN', lat: NaN, lng: 135.6 }
        ],
        edges: [
            { from: 'bad"id>1', to: 'p2' },
            { from: 'p2', to: 'bad"id>1' }, // duplicate undirected
            { from: 'p2', to: 'p2' }, // self-loop
            { from: 'p2', to: 'p3' } // missing endpoint
        ],
        attributes: [
            { name: 'ok\nkey', value: 'val\x00ue' }
        ],
        customLines: [
            {
                id: 'bad"line',
                latlngs: [[34.1, 135.5], { lat: 34.2, lng: 135.6 }, [999, 0]],
                weight: 999,
                color: 'red" onclick="alert(1)',
                dashArray: '5" onclick="alert(1)',
                rotation: 1000
            },
            {
                id: 'too_short',
                latlngs: [[34.1, 135.5]]
            }
        ],
        customTexts: [
            {
                id: 'bad"text',
                text: '<img src=x onerror=alert(1)>',
                lat: 34.1,
                lng: 135.5,
                fontSize: 500,
                color: 'url(javascript:alert(1))',
                rotation: -999
            },
            {
                id: 'bad_coord',
                text: 'skip',
                lat: 100,
                lng: 135.5
            }
        ],
        pointIdCounter: 1
    };

    const clean = sanitizeAppData(malicious);
    assert.equal(clean.points.length, 2);
    assert.equal(clean.points[0].id, 'p1_1');
    assert.equal(clean.points[0].name, '<b>P1</b> X');
    assert.equal(clean.edges.length, 1);
    assert.deepEqual(clean.edges[0], { from: 'p1_1', to: 'p2' });
    assert.equal(clean.attributes[0].name, 'ok key');
    assert.equal(clean.attributes[0].value, 'value');
    assert.equal(clean.customLines.length, 1);
    assert.equal(clean.customLines[0].id, 'cline_1_1');
    assert.equal(clean.customLines[0].latlngs.length, 2);
    assert.equal(clean.customLines[0].weight, 20);
    assert.equal(clean.customLines[0].color, '#333333');
    assert.equal(clean.customLines[0].dashArray, '');
    assert.equal(clean.customLines[0].rotation, 360);
    assert.equal(clean.customTexts.length, 1);
    assert.equal(clean.customTexts[0].id, 'ctext_1_1');
    assert.equal(clean.customTexts[0].fontSize, 200);
    assert.equal(clean.customTexts[0].color, '#000000');
    assert.equal(clean.customTexts[0].rotation, -360);
    assert.equal(clean.pointIdCounter, 3);
});

test('sanitizeAppData caps oversized arrays', () => {
    const tooManyPoints = Array.from({ length: LIMITS.MAX_POINTS + 10 }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
        lat: 35.0,
        lng: 139.0
    }));
    const clean = sanitizeAppData({ points: tooManyPoints, edges: [] });
    assert.equal(clean.points.length, LIMITS.MAX_POINTS);
});

test('GeoUtils.getLonDegPerMeter stays finite at poles', () => {
    assert.equal(Number.isFinite(GeoUtils.getLonDegPerMeter(90)), true);
    assert.equal(Number.isFinite(GeoUtils.getLonDegPerMeter(-90)), true);
    assert.ok(GeoUtils.getLonDegPerMeter(90) > 0);
});

test('PolygonDetector skips self-loops and duplicate edges', () => {
    const points = [
        { id: 'p1', name: '1', lat: 34.133, lng: 135.501 },
        { id: 'p2', name: '2', lat: 34.133, lng: 135.502 },
        { id: 'p3', name: '3', lat: 34.134, lng: 135.502 },
        { id: 'p4', name: '4', lat: 34.134, lng: 135.501 }
    ];
    const edges = [
        { from: 'p1', to: 'p1' },
        { from: 'p1', to: 'p2' },
        { from: 'p2', to: 'p1' },
        { from: 'p2', to: 'p3' },
        { from: 'p3', to: 'p4' },
        { from: 'p4', to: 'p1' }
    ];
    const areas = new PolygonDetector(points, edges).detect();
    assert.equal(areas.length, 1);
    assert.ok(Number.isFinite(areas[0].netArea) && areas[0].netArea > 1000);
});

test('buildPreviewSVG escapes malicious text and neutralizes color/dashArray injection', () => {
    const svg = buildPreviewSVG(
        [
            { id: 'p1', name: '1', lat: 34.133, lng: 135.501 },
            { id: 'p2', name: '2', lat: 34.134, lng: 135.502 }
        ],
        [{ from: 'p1', to: 'p2' }],
        [],
        {
            customLines: [{
                latlngs: [[34.133, 135.501], [34.134, 135.502]],
                weight: 99,
                color: 'red" onclick="alert(1)',
                dashArray: '5" onclick="alert(1)'
            }],
            customTexts: [{
                text: '<script>alert(1)</script>\n<b>safe</b>',
                lat: 34.1335,
                lng: 135.5015,
                fontSize: 16,
                color: 'green" onload="alert(1)',
                rotation: 10
            }]
        }
    );
    assert.equal(svg.includes('<script>'), false);
    assert.equal(svg.includes('onclick='), false);
    assert.equal(svg.includes('onload='), false);
    assert.equal(svg.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
    assert.equal(svg.includes('&lt;b&gt;safe&lt;/b&gt;'), true);
    assert.equal(svg.includes('stroke="#333333"'), true);
    assert.equal(svg.includes('fill="#000000"'), true);
});

test('buildGeoJsonFeatureCollection blocks prototype pollution keys', () => {
    const fc = buildGeoJsonFeatureCollection({
        points: [{ id: 'p1', name: '1', lat: 34.133, lng: 135.501 }],
        edges: [],
        areas: [],
        customLines: [],
        customTexts: [],
        attributes: [
            { name: '__proto__', value: '{"polluted":true}' },
            { name: 'constructor', value: 'bad' },
            { name: 'prototype', value: 'bad' },
            { name: '所有者名', value: '山田太郎' }
        ]
    });
    assert.equal(({}).polluted, undefined);
    const props = fc.features[0].properties;
    assert.equal(Object.prototype.hasOwnProperty.call(props, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(props, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(props, 'prototype'), false);
    assert.equal(props['所有者名'], '山田太郎');
});

test('buildPrintLayoutHtml emits CSP, escapes inputs, generates valid JS, and secures exported static HTML', () => {
    const html = buildPrintLayoutHtml(
        {
            points: [{ id: 'p"1', name: '<img src=x onerror=alert(1)>', lat: 34.133, lng: 135.501 }],
            edges: [],
            areas: [],
            customLines: [{
                id: 'l1',
                latlngs: [[34.133, 135.501], [34.134, 135.502]],
                weight: 2,
                color: 'red" onclick="alert(1)',
                dashArray: '5" onclick="alert(1)'
            }],
            customTexts: [{
                id: 't"1',
                text: '</script><script>alert(1)</script>',
                lat: 34.1335,
                lng: 135.5015,
                fontSize: 16,
                color: '#000000',
                rotation: 0
            }],
            attributes: [{ name: '<b>k</b>', value: '<script>v</script>' }],
            filename: `' onclick='alert(1)`,
            bgMapUrl: 'https://evil.example/{z}/{x}/{y}.png',
            isMapView: true
        },
        {
            leafletCss: '.leaflet-container{} </style><script>bad()</script>',
            leafletJs: '/* leaflet </script> */',
            encodingJs: '/* encoding </script> */',
            proj4Js: '/* proj4 </script> */'
        }
    );

    assert.equal(html.includes('http-equiv=\'Content-Security-Policy\''), true);
    assert.equal(html.includes("name='referrer' content='no-referrer'"), true);
    assert.equal(html.includes("id='leafletCssStyle'"), true);
    assert.equal(html.includes('</style><script>bad()'), false);
    assert.equal(html.includes('/* leaflet </script> */'), false);
    assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
    assert.equal(html.includes('</script><script>alert(1)</script>'), false);
    assert.equal(html.includes('https://evil.example'), false);

    // Check title and input escaped properly
    assert.equal(html.includes("value='&#39; onclick=&#39;alert(1)'"), true);

    // Strip style blocks before extracting real <script> elements
    const withoutStyles = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
    const matches = [...withoutStyles.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(matches.length, 4);
    const appScript = matches[3][1];
    assert.doesNotThrow(() => new vm.Script(appScript, { filename: 'popup.js' }));

    // Check static HTML export template is script-free and reads #leafletCssStyle
    assert.equal(html.includes("script-src 'none'"), true);
    assert.equal(html.includes("document.getElementById('leafletCssStyle')"), true);
    assert.equal(html.includes("'<script>' + leafletJs"), false);
    assert.equal(html.includes("'<style>' + leafletCss"), false);
});
