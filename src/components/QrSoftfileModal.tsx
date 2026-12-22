import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import type { AppSettings, AppState, SessionRecord } from '../types';
import { setSessionManualDriveLink, uploadSessionToDrive } from '../utils/api';
import { copyTextReliable } from '../utils/clipboard';
import { AlertIcon, CheckIcon, CopyIcon, QrIcon, RetakeIcon, UploadIcon } from './Icons';

interface QrSoftfileModalProps {
  session: SessionRecord;
  settings: AppSettings;
  onClose: () => void;
  onStateUpdated: (next: AppState) => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function QrSoftfileModal({
  session,
  settings,
  onClose,
  onStateUpdated,
  onNotify,
}: QrSoftfileModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string>(session.driveError || '');
  const [manualUrl, setManualUrl] = useState<string>(session.driveFolderUrl || '');
  const [isSavingManual, setIsSavingManual] = useState<boolean>(false);

  const driveUrl = session.driveFolderUrl || '';

  useEffect(() => {
    setUploadError(session.driveError || '');
    setManualUrl(session.driveFolderUrl || '');
  }, [session.id, session.driveError, session.driveFolderUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!driveUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(driveUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#172B59',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [driveUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isUploading, onClose]);

  const handleUploadDrive = async () => {
    if (isUploading) return;
    setIsUploading(true);
    setUploadError('');
    try {
      const res = await uploadSessionToDrive(session.id);
      onStateUpdated(res.state);
      onNotify('success', `Sesi #${session.sessionNumber} berhasil diunggah ke Google Drive. QR siap di-scan.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah ke Google Drive.';
      setUploadError(msg);
      onNotify('error', msg);
    } finally {
      setIsUploading(false);
    }
  };

  const handleSaveManualLink = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = manualUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setUploadError('Tempel link folder Google Drive yang diawali https://');
      return;
    }
    setIsSavingManual(true);
    setUploadError('');
    try {
      const next = await setSessionManualDriveLink(session.id, trimmed, true);
      onStateUpdated(next);
      onNotify('success', `Link Google Drive disimpan untuk Sesi #${session.sessionNumber}.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal menyimpan link.');
    } finally {
      setIsSavingManual(false);
    }
  };

  const handleCopyLink = async () => {
    if (!driveUrl) return;
    const ok = await copyTextReliable(driveUrl);
    if (ok) {
      onNotify('success', 'Link download Google Drive disalin.');
    } else {
      onNotify('info', 'Gagal menyalin otomatis. Salin link langsung dari kotak alamat.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUploading) {
          onClose();
        }
      }}
    >
      <div
        className="print-modal qr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-modal-title"
      >
        <div className="print-modal-header">
          <div>
            <h2 id="qr-modal-title">QR Code Softfile: Sesi #{session.sessionNumber}</h2>
            <p className="panel-subtitle">
              Bingkai #{session.frameNumber} {session.frameName} | Paket Cetak + Softfile ({formatRupiah(settings.priceWithSoftfile)})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={isUploading}
          >
            Tutup
          </button>
        </div>

        <div className="qr-modal-body">
          {qrDataUrl && driveUrl ? (
            <div className="qr-ready-stage">
              <div className="qr-frame-box">
                <img src={qrDataUrl} alt={`QR Code download Sesi #${session.sessionNumber}`} width={280} height={280} />
              </div>
              <div className="qr-instructions">
                <span className="status-chip is-ready">
                  <CheckIcon />
                  <span>Siap Di-scan Pelanggan</span>
                </span>
                <h3>Scan untuk Download Softfile</h3>
                <p>
                  Arahkan kamera HP pelanggan ke kode QR di samping untuk mengunduh <strong>hasil bingkai 300 DPI</strong> dan <strong>semua foto asli</strong> dari Google Drive.
                </p>
                <div className="qr-link-box">
                  <code title={driveUrl}>{driveUrl}</code>
                </div>
                <div className="qr-action-row">
                  <button type="button" className="btn btn-primary" onClick={() => void handleCopyLink()}>
                    <CopyIcon />
                    <span>Salin Link</span>
                  </button>
                  <a
                    href={driveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                  >
                    Buka Folder Drive
                  </a>
                  {settings.googleDriveScriptUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={isUploading}
                      onClick={() => void handleUploadDrive()}
                    >
                      <RetakeIcon />
                      <span>{isUploading ? 'Mengunggah...' : 'Upload Ulang'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="qr-upload-stage">
              <QrIcon width={40} height={40} />
              <h3>
                {isUploading
                  ? 'Mengunggah Foto ke Google Drive...'
                  : 'Folder Google Drive Belum Tersedia'}
              </h3>
              <p>
                {settings.googleDriveScriptUrl
                  ? 'Klik tombol di bawah untuk membuat folder Google Drive khusus sesi ini dan mengunggah hasil bingkai + semua foto asli secara otomatis.'
                  : 'URL Google Apps Script belum dipasang di tab Pengaturan & Katalog. Anda bisa memasangnya sekali saja, atau langsung menempel link folder Google Drive secara manual di bawah.'}
              </p>
              <button
                type="button"
                className="btn btn-accent btn-lg"
                disabled={isUploading || !settings.googleDriveScriptUrl}
                onClick={() => void handleUploadDrive()}
              >
                <UploadIcon />
                <span>
                  {isUploading ? 'Mengunggah ke Google Drive...' : 'Upload ke Google Drive & Buat QR'}
                </span>
              </button>
            </div>
          )}

          {uploadError && (
            <div className="inline-alert is-error" role="alert">
              <AlertIcon />
              <span>{uploadError}</span>
            </div>
          )}

          <form className="qr-manual-form" onSubmit={(e) => void handleSaveManualLink(e)}>
            <label htmlFor="qr-manual-link">
              Tempel Link Folder Google Drive Manual (Cadangan Offline / Tanpa Script)
            </label>
            <div className="path-input-row">
              <input
                id="qr-manual-link"
                type="text"
                placeholder="https://drive.google.com/drive/folders/..."
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary" disabled={isSavingManual}>
                {isSavingManual ? 'Menyimpan...' : 'Buat QR'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
