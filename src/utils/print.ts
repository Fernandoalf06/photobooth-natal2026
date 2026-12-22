import type { AppSettings, FrameDefinition } from '../types';
import type { PrintResult } from '../global';

export type { PrintResult };

export interface PrintJob {
  kind: '4r' | 'a4';
  title: string;
  subtitle: string;
  html: string;
  previewImageUrl?: string;
  orientation: 'portrait' | 'landscape';
  fileName: string;
  sessionId?: string;
  isStrip?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolvePrintableUrl(src: string): string {
  if (src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://')) {
    return src;
  }
  if (typeof window !== 'undefined') {
    return new URL(src, window.location.origin).href;
  }
  return src;
}

export function build4RPrintHtml(
  dataUrl: string,
  orientation: 'portrait' | 'landscape',
  fitMode: 'cover' | 'contain' = 'cover'
): string {
  const pageSize = orientation === 'landscape' ? '6in 4in' : '4in 6in';
  const safeSrc = resolvePrintableUrl(dataUrl);
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Cetak 4R Photobooth Natal 2026</title>
  <style>
    @page { size: ${pageSize}; margin: 0 !important; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background: #ffffff;
    }
    img {
      position: fixed;
      inset: 0;
      display: block;
      width: 100vw;
      height: 100vh;
      object-fit: ${fitMode};
      object-position: center;
    }
  </style>
</head>
<body>
  <img src="${safeSrc}" alt="Cetak Photobooth 4R" />
</body>
</html>`;
}

export function buildCatalogPrintHtml(
  items: Array<{ frame: FrameDefinition; dataUrl: string }>,
  settings: AppSettings
): string {
  const singleItems = items.filter((item) => item.frame.category === 'single');
  const stripItems = items.filter((item) => item.frame.category === 'strip');

  const renderCard = (item: { frame: FrameDefinition; dataUrl: string }) => `
    <div class="catalog-card">
      <div class="card-head">
        <span class="num">#${item.frame.number}</span>
        <span class="title">${escapeHtml(item.frame.name)}</span>
      </div>
      <div class="thumb-wrap ${item.frame.orientation}">
        <img src="${resolvePrintableUrl(item.dataUrl)}" alt="Bingkai #${item.frame.number} ${escapeHtml(item.frame.name)}" />
      </div>
      <div class="card-meta">${escapeHtml(item.frame.layoutBadge)}</div>
    </div>
  `;

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Katalog Bingkai Natal 2026 - ${escapeHtml(settings.churchName)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", Arial, sans-serif;
      color: #172B59;
      background: #ffffff;
      font-size: 11px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #172B59;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .header h1 { font-size: 16px; margin-bottom: 2px; }
    .header p { font-size: 11px; color: #4A5162; }
    .section-title {
      font-size: 12px;
      font-weight: 700;
      margin: 10px 0 6px;
      color: #B92B27;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
    }
    .catalog-card {
      border: 1px solid #DDD7CC;
      border-radius: 6px;
      padding: 6px;
      background: #FAF8F4;
      break-inside: avoid;
    }
    .card-head {
      display: flex;
      align-items: baseline;
      gap: 4px;
      margin-bottom: 5px;
    }
    .num {
      font-weight: 800;
      font-size: 12px;
      color: #B92B27;
    }
    .title {
      font-weight: 700;
      font-size: 10px;
      color: #172B59;
      line-height: 1.2;
    }
    .thumb-wrap {
      width: 100%;
      height: 118px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      border: 1px solid #E8E2D7;
      border-radius: 4px;
      overflow: hidden;
    }
    .thumb-wrap img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .card-meta {
      margin-top: 4px;
      font-size: 9px;
      color: #4A5162;
      text-align: center;
    }
    .footer-note {
      margin-top: 12px;
      padding-top: 6px;
      border-top: 1px solid #DDD7CC;
      font-size: 10px;
      color: #4A5162;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Katalog Pilihan Bingkai Photobooth Natal 2026</h1>
      <p>${escapeHtml(settings.churchName)} | "${escapeHtml(settings.themeTitle)}" (${escapeHtml(settings.bibleVerse)})</p>
    </div>
    <p>${escapeHtml(settings.eventDate)}</p>
  </div>
  <div class="section-title">A. Bingkai 1 Foto Besar (Kertas 4R Utuh)</div>
  <div class="grid">${singleItems.map(renderCard).join('')}</div>
  <div class="section-title">B. Kolase Potong Tengah (1 Lembar 4R Jadi 2 Strip Foto)</div>
  <div class="grid">${stripItems.map(renderCard).join('')}</div>
  <div class="footer-note">
    <span>Sebutkan nomor bingkai (#1 s/d #10) kepada operator sebelum sesi foto.</span>
    <span>Cetakan 4R Glossy | Panitia HBG 2026</span>
  </div>
</body>
</html>`;
}

async function triggerIframePrint(html: string): Promise<PrintResult> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '102mm';
  iframe.style.height = '152mm';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!doc || !win) {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
    return { success: false, error: 'Gagal membuat jendela cetak.' };
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const images = Array.from(doc.images);
  await Promise.all(
    images.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      }
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => {});
      }
    })
  );

  return new Promise<PrintResult>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      win.removeEventListener('afterprint', finish);
      window.removeEventListener('afterprint', finish);
      setTimeout(cleanup, 300);
      resolve({ success: true });
    };

    win.addEventListener('afterprint', finish, { once: true });
    window.addEventListener('afterprint', finish, { once: true });
    setTimeout(finish, 60000);

    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch (err) {
        cleanup();
        if (!settled) {
          settled = true;
          resolve({
            success: false,
            error: err instanceof Error ? err.message : 'Gagal membuka dialog cetak browser.',
          });
        }
      }
    }, 120);
  });
}

export async function executePrintJob(
  job: PrintJob,
  options: { silent: boolean; deviceName?: string; copies: number }
): Promise<PrintResult> {
  if (typeof window !== 'undefined' && window.electronAPI?.printHtml) {
    return window.electronAPI.printHtml({
      html: job.html,
      orientation: job.orientation,
      silent: options.silent,
      deviceName: options.deviceName,
      copies: options.copies,
      paperKind: job.kind,
    });
  }
  return triggerIframePrint(job.html);
}

export async function openPrintJobAsPdf(job: PrintJob): Promise<PrintResult> {
  if (typeof window !== 'undefined' && window.electronAPI?.printPdfPreview) {
    const pdfName = job.fileName.replace(/\.(png|jpg|jpeg|webp)$/i, '') + '.pdf';
    return window.electronAPI.printPdfPreview({
      html: job.html,
      fileName: pdfName,
      paperKind: job.kind,
      landscape: job.orientation === 'landscape',
    });
  }
  return {
    success: false,
    error: 'Preview PDF tersedia pada aplikasi desktop Electron.',
  };
}
