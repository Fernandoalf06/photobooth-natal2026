import type { AppState, OrderRecord, SessionRecord } from '../types';

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatDateTimeId(iso?: string): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function makeFileStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function orderStatusLabel(status: OrderRecord['status']): string {
  switch (status) {
    case 'unpaid': return 'Belum Bayar';
    case 'queued': return 'Menunggu Foto';
    case 'in_progress': return 'Sedang Diproses';
    case 'completed': return 'Selesai';
    case 'cancelled': return 'Dibatalkan';
  }
}

function getSessionPrice(session: SessionRecord, appState: AppState): number {
  if (typeof session.price === 'number') return session.price;
  return session.packageType === 'print_softfile'
    ? appState.settings.priceWithSoftfile
    : appState.settings.pricePrintOnly;
}

export function resolveOrderDriveUrl(order: OrderRecord, sessions: SessionRecord[]): string {
  if (order.driveFolderUrl) return order.driveFolderUrl;
  const linked = sessions.find(
    (s) => (order.sessionId && s.id === order.sessionId) || s.orderId === order.id
  );
  return linked?.driveFolderUrl || '';
}

export interface ReportSummary {
  paidOrders: OrderRecord[];
  qrisOrders: OrderRecord[];
  cashOrders: OrderRecord[];
  totalQris: number;
  totalCash: number;
  totalKasirRevenue: number;
  directSessions: SessionRecord[];
  directRevenue: number;
  totalAllRevenue: number;
  printOnlyCount: number;
  softfileCount: number;
  usedSheets: number;
  totalQuota: number;
  remainingSheets: number;
}

export function computeReportSummary(appState: AppState): ReportSummary {
  const { settings, orders, sessions, usedSheets } = appState;
  const paidOrders = orders
    .filter((o) => o.status === 'queued' || o.status === 'in_progress' || o.status === 'completed')
    .sort((a, b) => a.orderNumber - b.orderNumber);
  const qrisOrders = paidOrders.filter((o) => o.paymentMethod === 'qris');
  const cashOrders = paidOrders.filter((o) => o.paymentMethod === 'cash');
  const totalQris = qrisOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const totalCash = cashOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const totalKasirRevenue = totalQris + totalCash;

  const directSessions = sessions
    .filter((s) => !s.orderId)
    .sort((a, b) => a.sessionNumber - b.sessionNumber);
  const directRevenue = directSessions.reduce((sum, s) => sum + getSessionPrice(s, appState), 0);

  const printOnlyCount =
    paidOrders.filter((o) => o.packageType !== 'print_softfile').length +
    directSessions.filter((s) => s.packageType !== 'print_softfile').length;
  const softfileCount =
    paidOrders.filter((o) => o.packageType === 'print_softfile').length +
    directSessions.filter((s) => s.packageType === 'print_softfile').length;

  const remainingSheets = Math.max(0, settings.totalQuota - usedSheets);

  return {
    paidOrders,
    qrisOrders,
    cashOrders,
    totalQris,
    totalCash,
    totalKasirRevenue,
    directSessions,
    directRevenue,
    totalAllRevenue: totalKasirRevenue + directRevenue,
    printOnlyCount,
    softfileCount,
    usedSheets,
    totalQuota: settings.totalQuota,
    remainingSheets,
  };
}

function triggerFileDownload(content: string, mimeType: string, fileName: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCashierCsvReport(appState: AppState): string {
  const { settings, orders, sessions } = appState;
  const summary = computeReportSummary(appState);
  const lines: string[] = [];

  lines.push(['LAPORAN REKAP KAS & CUSTOMER PHOTOBOOTH NATAL 2026', settings.churchName].map(escapeCsvCell).join(','));
  lines.push(['Tema', settings.themeTitle].map(escapeCsvCell).join(','));
  lines.push(['Tanggal Acara', settings.eventDate].map(escapeCsvCell).join(','));
  lines.push(['Waktu Ekspor', formatDateTimeId(new Date().toISOString())].map(escapeCsvCell).join(','));
  lines.push('');

  lines.push('RINGKASAN REKAP KAS & KUOTA');
  lines.push(['Keterangan', 'Jumlah', 'Nominal (Rp)'].map(escapeCsvCell).join(','));
  lines.push(['Total Pembayaran QRIS (Kasir)', summary.qrisOrders.length, summary.totalQris].map(escapeCsvCell).join(','));
  lines.push(['Total Pembayaran Cash (Kasir)', summary.cashOrders.length, summary.totalCash].map(escapeCsvCell).join(','));
  lines.push(['Total Pemasukan Kasir Lunas', summary.paidOrders.length, summary.totalKasirRevenue].map(escapeCsvCell).join(','));
  if (summary.directSessions.length > 0) {
    lines.push(['Sesi Langsung Studio (Tanpa Order Kasir)', summary.directSessions.length, summary.directRevenue].map(escapeCsvCell).join(','));
  }
  lines.push(['TOTAL PEMASUKAN KESELURUHAN', summary.paidOrders.length + summary.directSessions.length, summary.totalAllRevenue].map(escapeCsvCell).join(','));
  lines.push(['Paket Cetak Saja', summary.printOnlyCount, ''].map(escapeCsvCell).join(','));
  lines.push(['Paket Cetak + Softfile QR', summary.softfileCount, ''].map(escapeCsvCell).join(','));
  lines.push(['Kertas 4R Terpakai', summary.usedSheets, ''].map(escapeCsvCell).join(','));
  lines.push(['Sisa Kertas 4R', summary.remainingSheets, ''].map(escapeCsvCell).join(','));
  lines.push('');

  lines.push('DAFTAR CUSTOMER & PESANAN (/kasir)');
  lines.push(
    [
      'No',
      'Kode Order',
      'Nama Pelanggan',
      'Catatan',
      'Waktu Order',
      'Waktu Bayar',
      'Paket',
      'Bingkai',
      'Metode Bayar',
      'Nominal (Rp)',
      'Status',
      'Link Google Drive',
    ].map(escapeCsvCell).join(',')
  );

  const sortedOrders = [...orders].sort((a, b) => a.orderNumber - b.orderNumber);
  sortedOrders.forEach((order, idx) => {
    const driveUrl = resolveOrderDriveUrl(order, sessions);
    lines.push(
      [
        idx + 1,
        order.orderCode,
        order.customerName,
        order.customerNote || '',
        formatDateTimeId(order.createdAt),
        order.paidAt ? formatDateTimeId(order.paidAt) : '-',
        order.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R',
        `#${order.frameNumber} ${order.frameName}`,
        order.paymentMethod === 'qris' ? 'QRIS' : 'Cash',
        order.price || 0,
        orderStatusLabel(order.status),
        driveUrl,
      ].map(escapeCsvCell).join(',')
    );
  });

  if (summary.directSessions.length > 0) {
    lines.push('');
    lines.push('SESI LANGSUNG STUDIO (TANPA ORDER KASIR)');
    lines.push(
      ['No', 'Sesi', 'Waktu', 'Bingkai', 'Paket', 'Jumlah Cetak', 'Nominal (Rp)', 'Link Google Drive']
        .map(escapeCsvCell)
        .join(',')
    );
    summary.directSessions.forEach((session, idx) => {
      lines.push(
        [
          idx + 1,
          `Sesi #${session.sessionNumber}`,
          formatDateTimeId(session.createdAt),
          `#${session.frameNumber} ${session.frameName}`,
          session.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R',
          session.printCount || 0,
          getSessionPrice(session, appState),
          session.driveFolderUrl || '',
        ].map(escapeCsvCell).join(',')
      );
    });
  }

  const fileName = `Laporan-Photobooth-Natal-2026_${makeFileStamp()}.csv`;
  const csvWithBom = `\uFEFF${lines.join('\r\n')}`;
  triggerFileDownload(csvWithBom, 'text/csv;charset=utf-8;', fileName);
  return fileName;
}

export function buildPrintableReportHtml(appState: AppState, autoPrint = false): string {
  const { settings, orders, sessions } = appState;
  const summary = computeReportSummary(appState);
  const exportedAt = formatDateTimeId(new Date().toISOString());
  const sortedOrders = [...orders].sort((a, b) => a.orderNumber - b.orderNumber);

  const orderRowsHtml =
    sortedOrders.length === 0
      ? `<tr><td colspan="7" class="empty-cell">Belum ada data pesanan dari halaman pelayan (/kasir).</td></tr>`
      : sortedOrders
          .map((order, idx) => {
            const driveUrl = resolveOrderDriveUrl(order, sessions);
            return `<tr>
              <td>${idx + 1}</td>
              <td><strong>${escapeHtml(order.orderCode)}</strong></td>
              <td>${escapeHtml(order.customerName)}${order.customerNote ? `<div class="sub">${escapeHtml(order.customerNote)}</div>` : ''}</td>
              <td>#${escapeHtml(order.frameNumber)} ${escapeHtml(order.frameName)}<div class="sub">${escapeHtml(order.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R')}</div></td>
              <td>${escapeHtml(order.paymentMethod === 'qris' ? 'QRIS' : 'Cash')}</td>
              <td class="num">${escapeHtml(formatRupiah(order.price || 0))}</td>
              <td>${escapeHtml(orderStatusLabel(order.status))}${driveUrl ? `<div class="sub">Drive tersedia</div>` : ''}</td>
            </tr>`;
          })
          .join('');

  const directSectionHtml =
    summary.directSessions.length === 0
      ? ''
      : `
        <h2>Sesi Langsung Studio (Tanpa Order Kasir)</h2>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Sesi</th>
              <th>Waktu</th>
              <th>Bingkai &amp; Paket</th>
              <th>Cetak</th>
              <th class="num">Nominal</th>
            </tr>
          </thead>
          <tbody>
            ${summary.directSessions
              .map(
                (s, idx) => `<tr>
                  <td>${idx + 1}</td>
                  <td><strong>Sesi #${escapeHtml(s.sessionNumber)}</strong></td>
                  <td>${escapeHtml(formatDateTimeId(s.createdAt))}</td>
                  <td>#${escapeHtml(s.frameNumber)} ${escapeHtml(s.frameName)}<div class="sub">${escapeHtml(s.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R')}</div></td>
                  <td>${escapeHtml(s.printCount || 0)}x</td>
                  <td class="num">${escapeHtml(formatRupiah(getSessionPrice(s, appState)))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Laporan Rekap Kas Photobooth Natal 2026 - ${escapeHtml(settings.churchName)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      color: #172B59;
      background: #FFFFFF;
      font-size: 11.5px;
      line-height: 1.45;
    }
    .report-wrap { max-width: 820px; margin: 0 auto; padding: 8px; }
    .header {
      border-bottom: 2px solid #172B59;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      flex-wrap: wrap;
    }
    .header h1 { margin: 0; font-size: 18px; color: #172B59; }
    .header p { margin: 2px 0 0; color: #4A5162; font-size: 11px; }
    .meta-right { text-align: right; font-size: 10.5px; color: #4A5162; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .kpi {
      border: 1px solid #C6BEAE;
      border-radius: 6px;
      padding: 9px 10px;
      background: #F7F5F0;
    }
    .kpi.accent { background: #E9F4EE; border-color: #1E563B; }
    .kpi-label { font-size: 10px; color: #4A5162; font-weight: 600; display: block; }
    .kpi-value { font-size: 15px; font-weight: 700; color: #172B59; margin-top: 2px; display: block; }
    .kpi-sub { font-size: 9.5px; color: #4A5162; margin-top: 2px; display: block; }
    h2 { font-size: 13px; margin: 14px 0 6px; color: #172B59; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td {
      border: 1px solid #DDD7CC;
      padding: 6px 7px;
      text-align: left;
      vertical-align: top;
      font-size: 10.5px;
    }
    th { background: #172B59; color: #FFFFFF; font-weight: 600; }
    tbody tr:nth-child(even) td { background: #FAF8F4; }
    .num { text-align: right; white-space: nowrap; }
    .sub { font-size: 9.5px; color: #4A5162; margin-top: 2px; }
    .empty-cell { text-align: center; color: #5C6475; padding: 14px; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 26px;
      page-break-inside: avoid;
    }
    .sig-box { text-align: center; font-size: 11px; color: #172B59; }
    .sig-space { height: 52px; border-bottom: 1px solid #172B59; margin: 0 24px 6px; }
    .print-bar { margin-bottom: 12px; text-align: right; }
    .print-btn {
      padding: 8px 14px;
      background: #172B59;
      color: #FFFFFF;
      border: 0;
      border-radius: 6px;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      .print-bar { display: none; }
      body { font-size: 10.5px; }
    }
    @media (max-width: 600px) {
      .kpi-grid { grid-template-columns: repeat(2, 1fr); }
    }
  </style>
</head>
<body>
  <div class="report-wrap">
    <div class="print-bar">
      <button type="button" class="print-btn" onclick="window.print()">Cetak / Simpan PDF</button>
    </div>
    <div class="header">
      <div>
        <h1>Laporan Rekap Kas Photobooth Natal 2026</h1>
        <p>${escapeHtml(settings.churchName)} | &ldquo;${escapeHtml(settings.themeTitle)}&rdquo; (${escapeHtml(settings.bibleVerse)})</p>
        <p>Panitia Hari Besar Gereja 2026 | ${escapeHtml(settings.eventDate)}</p>
      </div>
      <div class="meta-right">
        <div>Dicetak: ${escapeHtml(exportedAt)}</div>
        <div>Cetak Saja: ${escapeHtml(formatRupiah(settings.pricePrintOnly))}</div>
        <div>+ Softfile QR: ${escapeHtml(formatRupiah(settings.priceWithSoftfile))}</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi accent">
        <span class="kpi-label">Total Keseluruhan</span>
        <span class="kpi-value">${escapeHtml(formatRupiah(summary.totalAllRevenue))}</span>
        <span class="kpi-sub">${escapeHtml(summary.paidOrders.length)} kasir lunas${summary.directSessions.length > 0 ? ` + ${summary.directSessions.length} studio` : ''}</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Total QRIS (Kasir)</span>
        <span class="kpi-value">${escapeHtml(formatRupiah(summary.totalQris))}</span>
        <span class="kpi-sub">${escapeHtml(summary.qrisOrders.length)} transaksi</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Total Cash (Kasir)</span>
        <span class="kpi-value">${escapeHtml(formatRupiah(summary.totalCash))}</span>
        <span class="kpi-sub">${escapeHtml(summary.cashOrders.length)} transaksi</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Kertas 4R Glossy</span>
        <span class="kpi-value">${escapeHtml(summary.usedSheets)} / ${escapeHtml(summary.totalQuota)}</span>
        <span class="kpi-sub">Sisa: ${escapeHtml(summary.remainingSheets)} lembar</span>
      </div>
    </div>

    <h2>Daftar Customer &amp; Pesanan Pelayan (/kasir)</h2>
    <table>
      <thead>
        <tr>
          <th>No</th>
          <th>Kode</th>
          <th>Pelanggan</th>
          <th>Bingkai &amp; Paket</th>
          <th>Bayar</th>
          <th class="num">Nominal</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${orderRowsHtml}
      </tbody>
    </table>

    ${directSectionHtml}

    <div class="signatures">
      <div class="sig-box">
        <div>Operator Pelayan / Kasir</div>
        <div class="sig-space"></div>
        <div>( __________________________ )</div>
      </div>
      <div class="sig-box">
        <div>Bendahara Panitia HBG 2026</div>
        <div class="sig-space"></div>
        <div>( __________________________ )</div>
      </div>
    </div>
  </div>
  ${autoPrint ? `<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 250); });</script>` : ''}
</body>
</html>`;
}

export function openMobilePrintableReport(appState: AppState): 'opened' | 'downloaded' {
  const html = buildPrintableReportHtml(appState, true);
  const popup = window.open('', '_blank');
  if (popup) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    return 'opened';
  }
  const fileName = `Laporan-Photobooth-Natal-2026_${makeFileStamp()}.html`;
  triggerFileDownload(html, 'text/html;charset=utf-8;', fileName);
  return 'downloaded';
}

export function buildWhatsAppSummaryText(appState: AppState): string {
  const { settings } = appState;
  const s = computeReportSummary(appState);
  const lines = [
    `*LAPORAN PHOTOBOOTH NATAL 2026*`,
    `${settings.churchName} | Panitia HBG 2026`,
    `Tanggal Acara: ${settings.eventDate}`,
    `Update: ${formatDateTimeId(new Date().toISOString())}`,
    ``,
    `*Rekap Pembayaran Kasir (/kasir):*`,
    `- QRIS: ${s.qrisOrders.length} transaksi (${formatRupiah(s.totalQris)})`,
    `- Cash: ${s.cashOrders.length} transaksi (${formatRupiah(s.totalCash)})`,
    `- Subtotal Kasir Lunas: ${s.paidOrders.length} transaksi (${formatRupiah(s.totalKasirRevenue)})`,
  ];

  if (s.directSessions.length > 0) {
    lines.push(
      `- Sesi Langsung Studio: ${s.directSessions.length} sesi (${formatRupiah(s.directRevenue)})`
    );
  }

  lines.push(
    ``,
    `*TOTAL KESELURUHAN: ${formatRupiah(s.totalAllRevenue)}*`,
    ``,
    `*Rincian Paket & Kertas 4R:*`,
    `- Cetak Saja: ${s.printOnlyCount} sesi`,
    `- Cetak + Softfile QR: ${s.softfileCount} sesi`,
    `- Kertas 4R Terpakai: ${s.usedSheets} / ${s.totalQuota} lembar (sisa ${s.remainingSheets})`
  );

  return lines.join('\n');
}
