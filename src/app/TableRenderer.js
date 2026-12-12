import { GeoUtils } from '../utils/GeoUtils.js';
export class TableRenderer {
    constructor(app) {
        this.app = app;
    }

            renderAttrTable() {
                this.app.els.attrTableBody.innerHTML = '';
                this.app.state.attributes.forEach((attr, index) => {
                    const tr = document.createElement('tr');
                    
                    const createInputTd = (val, placeholder, onChange) => {
                        const td = document.createElement('td');
                        const inp = document.createElement('input');
                        inp.type = 'text'; inp.value = val; inp.placeholder = placeholder;
                        inp.addEventListener('input', onChange);
                        td.appendChild(inp);
                        return td;
                    };
                    
                    tr.appendChild(createInputTd(attr.name, '項目名', e => this.app.state.attributes[index].name = e.target.value));
                    tr.appendChild(createInputTd(attr.value, '値', e => this.app.state.attributes[index].value = e.target.value));
                    
                    const tdAction = document.createElement('td');
                    tdAction.appendChild(this.app._createIconButton('＋', '下に行を挿入', 'primary', () => {
                        this.app.state.attributes.splice(index + 1, 0, { name: '', value: '' });
                        this.app.renderAttrTable();
                    }));
                    tdAction.appendChild(this.app._createIconButton('－', 'この行を削除', 'danger', () => {
                        this.app.state.attributes.splice(index, 1);
                        this.app.renderAttrTable();
                    }));
                    
                    tr.appendChild(tdAction);
                    this.app.els.attrTableBody.appendChild(tr);
                });
            }

            renderTable() {
                this.app.els.tableBody.innerHTML = '';
                const badge = document.getElementById('pointCountBadge');
                if (badge) badge.textContent = `${this.app.state.points.length}点`;

                if (this.app.state.points.length === 0) {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `<td colspan="4" class="empty-table-cell">測量データがありません<br>「貼付け」または地図クリックで追加できます</td>`;
                    this.app.els.tableBody.appendChild(tr);
                    return;
                }

                this.app.state.points.forEach((p, index) => {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td><input type="text" value="${p.name}" data-field="name"></td>
                        <td><input type="number" step="any" value="${p.lat.toFixed(6)}" data-field="lat"></td>
                        <td><input type="number" step="any" value="${p.lng.toFixed(6)}" data-field="lng"></td>
                        <td></td>
                    `;
                    
                    const tdAction = tr.querySelector('td:last-child');
                    tdAction.appendChild(this.app._createIconButton('＋', '下にポイントを複製して挿入', 'primary', () => {
                        const newPoint = { id: 'p' + this.app.pointIdCounter++, name: `${this.app.pointIdCounter - 1}`, lat: p.lat, lng: p.lng };
                        this.app.state.points.splice(index + 1, 0, newPoint);
                        this.app.updateAll();
                    }));
                    tdAction.appendChild(this.app._createIconButton('－', 'このポイントを削除', 'danger', () => {
                        this.app.deletePoint(p.id);
                    }));
                    
                    tr.querySelectorAll('input').forEach(inp => {
                        inp.addEventListener('change', (e) => {
                            const field = e.target.dataset.field;
                            p[field] = field === 'name' ? e.target.value : parseFloat(e.target.value) || p[field];
                            this.app.updateAll();
                        });
                    });

                    tr.addEventListener('click', (e) => {
                        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') this.app.map.panTo([p.lat, p.lng]);
                    });

                    this.app.els.tableBody.appendChild(tr);
                });
            }

            renderAreaResults() {
                if (this.app.state.areas.length === 0) {
                    this.app.els.areaResults.style.display = 'none';
                    return;
                }
                
                this.app.els.areaResults.style.display = 'block';
                let html = `
                    <div class="area-header">
                        <div class="area-title">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                            </svg>
                            <span>区画ごとの面積</span>
                        </div>
                        <button id="btnCopyArea" class="btn-soft-slate btn-xs" title="面積結果をクリップボードにコピー">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
                                <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
                            </svg>
                            <span>コピー</span>
                        </button>
                    </div>
                    <div class="area-list">
                `;
                let total = 0;
                
                this.app.state.areas.forEach((a, i) => {
                    const ha = GeoUtils.m2ToHa(a.netArea);
                    total += ha;
                    let holeTxt = '';
                    if (a.holes.length > 0) {
                        const holeDetails = a.holes.map((h, j) => `除地${j + 1}: ${GeoUtils.m2ToHa(h.area).toFixed(4)}ha`).join(', ');
                        holeTxt = `<span class="area-hole-badge">内 ${holeDetails}</span>`;
                    }
                    html += `
                        <div class="area-item">
                            <span class="area-item-name">区画 ${i+1}</span>
                            <div class="area-item-value"><strong>${ha.toFixed(4)} ha</strong>${holeTxt}</div>
                        </div>`;
                });
                
                if (this.app.state.areas.length > 1) {
                    html += `<div class="area-item area-item-total"><span class="area-item-name">合計</span><div class="area-item-value"><strong>${total.toFixed(4)} ha</strong></div></div>`;
                }
                html += `</div>`;
                this.app.els.areaResults.innerHTML = html;

                document.getElementById('btnCopyArea').addEventListener('click', () => this.app.copyAreaToClipboard());
            }

            copyAreaToClipboard() {
                if (this.app.state.areas.length === 0) return this.app.showToast('コピーするデータがありません。');
                
                let text = "区画名\t面積(ha)\n";
                let total = 0;
                this.app.state.areas.forEach((a, i) => {
                    const ha = GeoUtils.m2ToHa(a.netArea);
                    total += ha;
                    text += `区画 ${i+1}\t${ha.toFixed(4)}\n`;
                    a.holes.forEach((h, j) => {
                        text += `(内 除地${j+1})\t${GeoUtils.m2ToHa(h.area).toFixed(4)}\n`;
                    });
                });
                if (this.app.state.areas.length > 1) {
                    text += `合計\t${total.toFixed(4)}\n`;
                }

                this.app._copyTextToClipboard(text, '面積結果をクリップボードにコピーしました。');
            }

}
