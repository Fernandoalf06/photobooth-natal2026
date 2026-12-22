import { useCallback, useEffect, useState } from 'react';
import type { PrinterInfo } from '../global';
import { build4RPrintHtml, executePrintJob, openPrintJobAsPdf, type PrintJob } from '../utils/print';
import { AlertIcon, DownloadIcon, PrinterIcon, RetakeIcon, ScissorsIcon } from './Icons';

interface PrintPreviewModalProps {
  job: PrintJob;
  remainingSheets: number;
  onClose: () => void;
  onPrinted: (copies: number) => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export function PrintPreviewModal({
  job,
  remainingSheets,
  onClose,
  onPrinted,
  onNotify,
}: PrintPreviewModalProps) {
  const isElectron = Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron);

  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>('');
  const [printersLoading, setPrintersLoading] = useState<boolean>(false);
  const [printersError, setPrintersError] = useState<string>('');
  const [copies, setCopies] = useState<number>(1);
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('cover');
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isOpeningPdf, setIsOpeningPdf] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string>('');

  const loadPrinters = useCallback(async () => {
    if (!window.electronAPI?.getPrinters) return;
    setPrintersLoading(true);
    setPrintersError('');
    try {
      const res = await window.electronAPI.getPrinters();
      if (res.error) {
        setPrintersError(res.error);
      }
      setPrinters(res.printers);
      if (res.printers.length > 0) {
        const defaultPrinter = res.printers.find((p) => p.isDefault) || res.printers[0];
        setSelectedPrinter((prev) =>
          prev && res.printers.some((p) => p.name === prev) ? prev : defaultPrinter.name
        );
      } else {
        setSelectedPrinter('');
      }
    } catch (err) {
      setPrintersError(err instanceof Error ? err.message : 'Gagal membaca daftar printer.');
    } finally {
      setPrintersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isElectron) {
      void loadPrinters();
    }
  }, [isElectron, loadPrinters]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPrinting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPrinting, onClose]);

  const quotaExceeded = job.kind === '4r' && copies > remainingSheets;

  const resolveEffectiveJob = (): PrintJob => {
    if (job.kind === '4r' && job.previewImageUrl) {
      return {
        ...job,
        html: build4RPrintHtml(job.previewImageUrl, job.orientation, fitMode),
      };
    }
    return job;
  };

  const handlePrint = async (silent: boolean) => {
    if (isPrinting) return;
    if (quotaExceeded) {
      setModalError(`Sisa kuota kertas hanya ${remainingSheets} lembar.`);
      return;
    }
    if (silent && !selectedPrinter) {
      setModalError('Pilih printer terlebih dahulu untuk cetak cepat.');
      return;
    }

    setIsPrinting(true);
    setModalError('');
    try {
      const result = await executePrintJob(resolveEffectiveJob(), {
        silent,
        deviceName: selectedPrinter || undefined,
        copies,
      });

      if (result.success) {
        await onPrinted(copies);
      } else if (result.cancelled) {
        onNotify('info', 'Pencetakan dibatalkan. Kuota kertas tidak berkurang.');
      } else {
        setModalError(result.error || 'Pencetakan gagal.');
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal mengirim ke printer.');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleOpenPdf = async () => {
    if (isOpeningPdf) return;
    setIsOpeningPdf(true);
    setModalError('');
    try {
      const res = await openPrintJobAsPdf(resolveEffectiveJob());
      if (res.success) {
        onNotify('info', 'Preview PDF dibuka di viewer sistem.');
      } else {
        setModalError(res.error || 'Gagal membuka preview PDF.');
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Gagal membuat preview PDF.');
    } finally {
      setIsOpeningPdf(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPrinting) {
          onClose();
        }
      }}
    >
      <div
        className="print-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-modal-title"
      >
        <div className="print-modal-header">
          <div>
            <h2 id="print-modal-title">{job.title}</h2>
            <p className="panel-subtitle">{job.subtitle}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={isPrinting}
          >
            Tutup
          </button>
        </div>

        <div className="print-modal-body">
          {/* Left: Exact Print Sheet Preview */}
          <div className="print-preview-stage">
            <div className="print-paper-meta">
              <span>
                {job.kind === '4r'
                  ? `Kertas 4R (102 x 152 mm) | ${job.orientation === 'portrait' ? 'Portrait' : 'Landscape'}`
                  : 'Kertas A4 Portrait (Katalog 10 Bingkai)'}
              </span>
              {job.isStrip && (
                <span className="strip-indicator">
                  <ScissorsIcon />
                  <span>Potong Tengah</span>
                </span>
              )}
            </div>

            <div className={`print-paper-sheet is-${job.kind} is-${job.orientation}`}>
              {job.kind === '4r' && job.previewImageUrl ? (
                <img
                  src={job.previewImageUrl}
                  alt={job.title}
                  className={`print-paper-image is-${fitMode}`}
                />
              ) : (
                <iframe
                  title="Pratinjau Katalog A4"
                  srcDoc={job.html}
                  className="print-paper-iframe"
                />
              )}
            </div>
          </div>

          {/* Right: Printer & Copy Controls */}
          <div className="print-modal-controls">
            {isElectron && (
              <div className="print-control-group">
                <div className="print-label-row">
                  <label htmlFor="print-printer-select">Printer Tujuan</label>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => void loadPrinters()}
                    disabled={printersLoading}
                  >
                    <RetakeIcon />
                    <span>{printersLoading ? 'Memuat...' : 'Segarkan'}</span>
                  </button>
                </div>

                <select
                  id="print-printer-select"
                  value={selectedPrinter}
                  onChange={(e) => setSelectedPrinter(e.target.value)}
                  disabled={printersLoading || printers.length === 0}
                >
                  {printers.length === 0 ? (
                    <option value="">Tidak ada printer terdeteksi</option>
                  ) : (
                    printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName}
                        {p.isDefault ? ' (Default)' : ''}
                      </option>
                    ))
                  )}
                </select>

                {printersError && (
                  <p className="field-hint is-error">{printersError}</p>
                )}
                {!printersError && printers.length === 0 && !printersLoading && (
                  <p className="field-hint is-error">
                    Pastikan layanan Print Spooler Windows aktif dan printer terhubung.
                  </p>
                )}
              </div>
            )}

            <div className="print-control-group">
              <label htmlFor="print-copies-input">Jumlah Cetak (Lembar)</label>
              <div className="copies-stepper">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  disabled={copies <= 1 || isPrinting}
                  aria-label="Kurangi jumlah cetak"
                >
                  -
                </button>
                <input
                  id="print-copies-input"
                  type="number"
                  min={1}
                  max={20}
                  value={copies}
                  onChange={(e) =>
                    setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCopies((c) => Math.min(20, c + 1))}
                  disabled={copies >= 20 || isPrinting}
                  aria-label="Tambah jumlah cetak"
                >
                  +
                </button>
              </div>
              {job.kind === '4r' && (
                <p className={`field-hint ${quotaExceeded ? 'is-error' : ''}`}>
                  Sisa kuota kertas 4R: <strong>{remainingSheets} lembar</strong>
                </p>
              )}
            </div>

            {job.kind === '4r' && (
              <div className="print-control-group">
                <label>Skala Kertas 4R</label>
                <div className="strip-mode-buttons" role="group" aria-label="Skala gambar pada kertas 4R">
                  <button
                    type="button"
                    className={`chip-btn ${fitMode === 'cover' ? 'is-active' : ''}`}
                    onClick={() => setFitMode('cover')}
                    aria-pressed={fitMode === 'cover'}
                  >
                    Isi Penuh / Borderless (Fill)
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${fitMode === 'contain' ? 'is-active' : ''}`}
                    onClick={() => setFitMode('contain')}
                    aria-pressed={fitMode === 'contain'}
                  >
                    Utuh (Fit)
                  </button>
                </div>
              </div>
            )}

            <div className="print-tip-box">
              <strong>Pengaturan Borderless EPSON L3150 / Canon:</strong>
              <p>
                Agar tidak ada pinggiran putih di kertas, buka <strong>Printers &amp; scanners Windows</strong>, pilih <strong>EPSON L3150 Series</strong>, buka <strong>Printing preferences</strong>, atur ukuran <code>4 x 6 in (102 x 152 mm)</code>, jenis kertas <code>Photo Paper Glossy</code>, lalu centang <strong>Borderless</strong> sebelum menekan Cetak.
              </p>
            </div>

            {modalError && (
              <div className="inline-alert is-error" role="alert">
                <AlertIcon />
                <span>{modalError}</span>
              </div>
            )}

            <div className="print-modal-actions">
              <button
                type="button"
                className="btn btn-accent btn-lg"
                disabled={isPrinting || quotaExceeded}
                onClick={() => void handlePrint(false)}
              >
                <PrinterIcon />
                <span>
                  {isPrinting ? 'Memproses Cetak...' : 'Cetak via Dialog Windows'}
                </span>
              </button>

              {isElectron && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isPrinting || quotaExceeded || !selectedPrinter}
                  onClick={() => void handlePrint(true)}
                >
                  <PrinterIcon />
                  <span>Cetak Cepat (Langsung)</span>
                </button>
              )}

              {isElectron && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isPrinting || isOpeningPdf}
                  onClick={() => void handleOpenPdf()}
                >
                  <DownloadIcon />
                  <span>{isOpeningPdf ? 'Membuat PDF...' : 'Buka Preview PDF'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
