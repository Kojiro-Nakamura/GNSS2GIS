import 'leaflet/dist/leaflet.css';
import './style.css';
import { GNSSMappingApp } from './app/GNSSMappingApp.js';

function showErrorBanner(message) {
    if (!document.body) return;
    let banner = document.getElementById('appErrorBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'appErrorBanner';
        banner.setAttribute('role', 'alert');
        Object.assign(banner.style, {
            position: 'fixed',
            top: '0',
            left: '0',
            right: '0',
            background: '#dc2626',
            color: '#ffffff',
            zIndex: '9999',
            padding: '10px 14px',
            fontFamily: 'sans-serif',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
        });

        const textSpan = document.createElement('span');
        textSpan.id = 'appErrorBannerText';
        banner.appendChild(textSpan);

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = '閉じる';
        Object.assign(closeBtn.style, {
            background: 'rgba(255,255,255,0.2)',
            color: '#ffffff',
            border: '1px solid rgba(255,255,255,0.4)',
            borderRadius: '4px',
            padding: '2px 8px',
            cursor: 'pointer',
            height: 'auto',
            fontSize: '12px'
        });
        closeBtn.addEventListener('click', () => banner.remove());
        banner.appendChild(closeBtn);

        document.body.appendChild(banner);
    }
    const textEl = document.getElementById('appErrorBannerText');
    if (textEl) textEl.textContent = message;
}

window.addEventListener('error', (event) => {
    console.error('Unhandled error:', event.error || event.message);
    const detail = event.message ? `エラーが発生しました: ${event.message}` : '予期しないエラーが発生しました。';
    showErrorBanner(detail);
});

window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled rejection:', event.reason);
    showErrorBanner('処理中に予期しないエラーが発生しました。');
});

window.onload = () => new GNSSMappingApp();
