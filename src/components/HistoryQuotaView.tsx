import { useState, type FormEvent } from 'react';
import type { AppState, SessionRecord } from '../types';
import { adjustQuota, deleteSession, openSystemFolder } from '../utils/api';
import { build4RPrintHtml, type PrintJob } from '../utils/print';
import { copyTextReliable } from '../utils/clipboard';
import {
  buildPrintableReportHtml,
  buildWhatsAppSummaryText,
  downloadCashierCsvReport,
} from '../utils/reports';
import { CopyIcon, DownloadIcon, FolderOpenIcon, PrinterIcon, QrIcon, TrashIcon } from './Icons';

interface HistoryQuotaViewProps {
  appState: AppState;
  onStateUpdated: (next: AppState) => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenPrintPreview: (job: PrintJob) => void;
  onOpenQrModal: (sessionId: string) => void;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function HistoryQuotaView({
  appState,
  onStateUpdated,
  onNotify,
  onOpenPrintPreview,
  onOpenQrModal,
}: HistoryQuotaViewProps) {
  const { settings, usedSheets, sessions, adjustments, orders, paths } = appState;
  const remaining = Math.max(0, settings.totalQuota - usedSheets);

  const printOnlySessions = sessions.filter((s) => s.packageType !== 'print_softfile').length;
  const softfileSessions = sessions.filter((s) => s.packageType === 'print_softfile').length;
  const totalRevenue = sessions.reduce(
    (sum, s) =>
      sum +
      (typeof s.price === 'number'
        ? s.price
        : s.packageType === 'print_softfile'
        ? settings.priceWithSoftfile
        : settings.pricePrintOnly),
    0
  );

  const paidOrders = orders.filter(
    (o) => o.status === 'queued' || o.status === 'in_progress' || o.status === 'completed'
  );
  const qrisPaidOrders = paidOrders.filter((o) => o.paymentMethod === 'qris');
  const cashPaidOrders = paidOrders.filter((o) => o.paymentMethod === 'cash');
  const totalQrisRevenue = qrisPaidOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const totalCashRevenue = cashPaidOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const directSessionsCount = sessions.filter((s) => !s.orderId).length;

  const [deltaInput, setDeltaInput] = useState<string>('-1');
  const [reasonInput, setReasonInput] = useState<string>('');
  const [isAdjusting, setIsAdjusting] = useState<boolean>(false);
  const [busySessionId, setBusySessionId] = useState<string>('');

  const handleAdjustSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const delta = Number(deltaInput);
    if (!Number.isFinite(delta) || delta === 0) {
      onNotify('error', 'Masukkan angka penyesuaian selain 0.');
      return;
    }
    if (!reasonInput.trim()) {
      onNotify('error', 'Tuliskan alasan penyesuaian (misalnya: kertas macet saat cetak).');
      return;
    }

    setIsAdjusting(true);
    try {
      const next = await adjustQuota(delta, reasonInput.trim());
      onStateUpdated(next);
      setReasonInput('');
      onNotify('success', 'Catatan kuota kertas berhasil diperbarui.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui kuota.');
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleQuickAdjust = async (delta: number, reason: string) => {
    setIsAdjusting(true);
    try {
      const next = await adjustQuota(delta, reason);
      onStateUpdated(next);
      onNotify('success', `Kuota disesuaikan (${delta > 0 ? `+${delta}` : delta}): ${reason}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyesuaikan kuota.');
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleReprint = async (session: SessionRecord) => {
    if (remaining <= 0) {
      onNotify('error', 'Kuota cetak 4R tersisa 0 lembar.');
      return;
    }
    setBusySessionId(session.id);
    try {
      let printUrl = session.framedUrl;
      let orientation: 'portrait' | 'landscape' = 'portrait';

      // Check image natural dimensions to rotate landscape prints if enabled
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = session.framedUrl;
      });

      if (img.naturalWidth > img.naturalHeight) {
        if (settings.autoRotateLandscapeForPrint) {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalHeight;
          canvas.height = img.naturalWidth;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate(Math.PI / 2);
            ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
            printUrl = canvas.toDataURL('image/png');
            orientation = 'portrait';
          }
        } else {
          orientation = 'landscape';
        }
      }

      onOpenPrintPreview({
        kind: '4r',
        title: `Pratinjau Cetak Ulang Sesi #${session.sessionNumber}`,
        subtitle: `Bingkai #${session.frameNumber}: ${session.frameName}`,
        html: build4RPrintHtml(printUrl, orientation),
        previewImageUrl: printUrl,
        orientation,
        fileName: session.framedFileName,
        sessionId: session.id,
        isStrip: session.frameCategory === 'strip',
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencetak ulang.');
    } finally {
      setBusySessionId('');
    }
  };

  const handleDelete = async (session: SessionRecord) => {
    setBusySessionId(session.id);
    try {
      const next = await deleteSession(session.id, false);
      onStateUpdated(next);
      onNotify('info', `Entri riwayat Sesi #${session.sessionNumber} dihapus dari daftar (file di disk tetap aman).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus entri.');
    } finally {
      setBusySessionId('');
    }
  };

  const handleExportCsv = () => {
    const fileName = downloadCashierCsvReport(appState);
    onNotify('success', `Laporan Excel/CSV diunduh: ${fileName}`);
  };

  const handlePreviewReportPdf = () => {
    onOpenPrintPreview({
      kind: 'a4',
      title: 'Laporan Rekap Kas & Customer (A4)',
      subtitle: `${settings.churchName} | ${settings.eventDate}`,
      html: buildPrintableReportHtml(appState, false),
      orientation: 'portrait',
      fileName: 'Laporan-Photobooth-Natal-2026.pdf',
    });
  };

  const handleCopyWhatsApp = async () => {
    const ok = await copyTextReliable(buildWhatsAppSummaryText(appState));
    if (ok) {
      onNotify('success', 'Ringkasan laporan WhatsApp berhasil disalin.');
    } else {
      onNotify('error', 'Gagal menyalin ringkasan laporan ke clipboard.');
    }
  };

  return (
    <div className="subpage-container">
      {/* Quota Control Section */}
      <section className="panel quota-section" aria-label="Kontrol kuota kertas cetak 4R">
        <div className="section-head-row">
          <div>
            <h2>Kontrol Kuota Cetak 4R Glossy</h2>
            <p className="panel-subtitle">
              Folder penyimpanan otomatis: <code>{paths.outputDir}</code>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void openSystemFolder('output')}
          >
            <FolderOpenIcon />
            <span>Buka Folder Output</span>
          </button>
        </div>

        <div className="quota-summary-row">
          <div className="quota-stat">
            <span className="quota-stat-label">Target Kuota Acara</span>
            <strong className="quota-stat-number">{settings.totalQuota} lembar</strong>
          </div>
          <div className="quota-stat">
            <span className="quota-stat-label">Sudah Terpakai</span>
            <strong className="quota-stat-number">{usedSheets} lembar</strong>
          </div>
          <div className="quota-stat is-highlight">
            <span className="quota-stat-label">Sisa Kertas Tersedia</span>
            <strong className="quota-stat-number">{remaining} lembar</strong>
          </div>
        </div>

        <div className="quota-adjust-grid">
          <div className="quick-adjust-box">
            <h3>Koreksi Cepat Operator</h3>
            <p className="panel-subtitle">
              Gunakan jika ada kertas macet, gagal cetak, atau penambahan stok kertas.
            </p>
            <div className="quick-adjust-buttons">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isAdjusting}
                onClick={() => void handleQuickAdjust(1, 'Kertas macet / cetak ulang fisik')}
              >
                +1 Kertas Terbuang / Macet
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isAdjusting || usedSheets === 0}
                onClick={() => void handleQuickAdjust(-1, 'Batal cetak (kembalikan 1 lembar)')}
              >
                -1 Batal Cetak
              </button>
            </div>
          </div>

          <form className="custom-adjust-form" onSubmit={(e) => void handleAdjustSubmit(e)}>
            <h3>Penyesuaian Manual</h3>
            <div className="form-row-inline">
              <div className="field-group">
                <label htmlFor="quota-delta">Perubahan Lembar Terpakai</label>
                <input
                  id="quota-delta"
                  type="number"
                  value={deltaInput}
                  onChange={(e) => setDeltaInput(e.target.value)}
                />
              </div>
              <div className="field-group is-grow">
                <label htmlFor="quota-reason">Alasan Penyesuaian</label>
                <input
                  id="quota-reason"
                  type="text"
                  placeholder="Contoh: Printer tarik 2 lembar sekaligus"
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={isAdjusting}>
                Simpan Koreksi
              </button>
            </div>
          </form>
        </div>

        {adjustments.length > 0 && (
          <div className="adjust-log">
            <h3>Riwayat Penyesuaian Kuota</h3>
            <ul className="adjust-list">
              {adjustments.slice(0, 5).map((adj) => (
                <li key={adj.id}>
                  <span className="adjust-delta">{adj.delta > 0 ? `+${adj.delta}` : adj.delta} lembar</span>
                  <span className="adjust-reason">{adj.reason}</span>
                  <span className="adjust-time">{formatDateTime(adj.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Revenue Summary (real data only) */}
      <section className="panel" aria-label="Ringkasan pemasukan sesi">
        <div className="section-head-row">
          <div>
            <h2>Ringkasan Transaksi Acara</h2>
            <p className="panel-subtitle">
              Dihitung otomatis dari {sessions.length} sesi tersimpan (Cetak Saja {formatRupiah(settings.pricePrintOnly)}, + Softfile QR {formatRupiah(settings.priceWithSoftfile)}).
            </p>
          </div>
          <div className="report-actions-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExportCsv}>
              <DownloadIcon />
              <span>Unduh Excel (.csv)</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePreviewReportPdf}>
              <PrinterIcon />
              <span>Cetak / PDF</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopyWhatsApp()}>
              <CopyIcon />
              <span>Salin WA</span>
            </button>
          </div>
        </div>
        <div className="quota-summary-row" style={{ marginBottom: paidOrders.length > 0 ? 12 : 0 }}>
          <div className="quota-stat">
            <span className="quota-stat-label">Cetak Saja ({formatRupiah(settings.pricePrintOnly)})</span>
            <strong className="quota-stat-number">{printOnlySessions} sesi</strong>
          </div>
          <div className="quota-stat">
            <span className="quota-stat-label">Cetak + Softfile QR ({formatRupiah(settings.priceWithSoftfile)})</span>
            <strong className="quota-stat-number">{softfileSessions} sesi</strong>
          </div>
          <div className="quota-stat is-highlight">
            <span className="quota-stat-label">Total Pemasukan Sesi</span>
            <strong className="quota-stat-number">{formatRupiah(totalRevenue)}</strong>
          </div>
        </div>

        {paidOrders.length > 0 && (
          <div className="quota-summary-row" style={{ marginBottom: 0 }}>
            <div className="quota-stat">
              <span className="quota-stat-label">Pembayaran QRIS Kasir ({qrisPaidOrders.length} transaksi)</span>
              <strong className="quota-stat-number">{formatRupiah(totalQrisRevenue)}</strong>
            </div>
            <div className="quota-stat">
              <span className="quota-stat-label">Pembayaran Cash Kasir ({cashPaidOrders.length} transaksi)</span>
              <strong className="quota-stat-number">{formatRupiah(totalCashRevenue)}</strong>
            </div>
            <div className="quota-stat">
              <span className="quota-stat-label">Total Kasir Lunas / Langsung Studio</span>
              <strong className="quota-stat-number">{paidOrders.length} / {directSessionsCount}</strong>
            </div>
          </div>
        )}
      </section>

      {/* Saved Sessions History */}
      <section className="panel history-section" aria-label="Riwayat sesi foto tersimpan">
        <div className="section-head-row">
          <div>
            <h2>Riwayat Sesi Foto ({sessions.length})</h2>
            <p className="panel-subtitle">
              Setiap sesi menyimpan file hasil berbingkai 300 DPI dan foto mentah asli di folder lokal.
            </p>
          </div>
        </div>

        {sessions.length === 0 ? (
          <div className="empty-state-box">
            <h3>Belum Ada Sesi Tersimpan</h3>
            <p>
              Ambil atau unggah foto di tab Studio Foto lalu tekan Cetak 4R &amp; Simpan atau Simpan Tanpa Cetak. Semua hasil akan tampil di sini untuk dicetak ulang atau diunduh.
            </p>
          </div>
        ) : (
          <div className="sessions-grid">
            {sessions.map((session) => (
              <article key={session.id} className="session-card">
                <div className="session-thumb">
                  <img
                    src={session.framedUrl}
                    alt={`Hasil Sesi #${session.sessionNumber} - ${session.frameName}`}
                    width={320}
                    height={240}
                  />
                </div>
                <div className="session-body">
                  <div className="session-title-row">
                    <strong>Sesi #{session.sessionNumber}</strong>
                    <span className="session-time">{formatDateTime(session.createdAt)}</span>
                  </div>
                  <p className="session-meta">
                    Bingkai #{session.frameNumber}: {session.frameName}
                  </p>
                  {(session.customerName || session.orderCode) && (
                    <p className="session-meta">
                      Pelanggan:{' '}
                      <strong>
                        {session.orderCode ? `${session.orderCode} - ` : ''}
                        {session.customerName || 'Tamu'}
                      </strong>
                      {session.paymentMethod && session.paymentMethod !== 'direct'
                        ? ` (${session.paymentMethod === 'qris' ? 'QRIS' : 'Cash'})`
                        : ''}
                    </p>
                  )}
                  <p className="session-meta">
                    Cetak: <strong>{session.printCount}x</strong> | Foto asli: {session.rawUrls.length} file
                  </p>
                  <p className="session-meta">
                    Paket: <strong>{session.packageType === 'print_softfile' ? 'Cetak + QR Softfile' : 'Cetak Saja'}</strong> ({formatRupiah(session.price || settings.pricePrintOnly)})
                    {session.packageType === 'print_softfile' && (
                      <span>
                        {' '}
                        | Drive:{' '}
                        <strong>
                          {session.driveStatus === 'uploaded'
                            ? 'Siap Scan'
                            : session.driveStatus === 'error'
                            ? 'Gagal Upload'
                            : 'Menunggu'}
                        </strong>
                      </span>
                    )}
                  </p>
                  <div className="session-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busySessionId === session.id || remaining <= 0}
                      onClick={() => void handleReprint(session)}
                    >
                      <PrinterIcon />
                      <span>Cetak Ulang</span>
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${session.packageType === 'print_softfile' ? 'btn-accent' : 'btn-secondary'}`}
                      onClick={() => onOpenQrModal(session.id)}
                    >
                      <QrIcon />
                      <span>{session.packageType === 'print_softfile' ? 'QR' : '+ QR'}</span>
                    </button>
                    <a
                      href={session.framedUrl}
                      download={session.framedFileName}
                      className="btn btn-secondary btn-sm"
                    >
                      <DownloadIcon />
                      <span>Unduh</span>
                    </a>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busySessionId === session.id}
                      onClick={() => void handleDelete(session)}
                      aria-label={`Hapus riwayat Sesi #${session.sessionNumber}`}
                      title="Hapus dari daftar riwayat"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
