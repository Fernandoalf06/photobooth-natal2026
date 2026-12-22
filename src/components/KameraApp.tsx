import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { AppState, StudioLiveStatus } from '../types';
import {
  fetchAppState,
  fetchStudioStatus,
  subscribeOrderEvents,
  uploadCameraPhoto,
} from '../utils/api';
import { optimizePhonePhotoToJpegDataUrl } from '../utils/imageOptimize';
import {
  AlertIcon,
  CameraIcon,
  CheckIcon,
  ImagePlusIcon,
  RetakeIcon,
} from './Icons';

interface QueueItem {
  id: string;
  file: File;
  fileName: string;
  previewUrl: string;
  status: 'queued' | 'optimizing' | 'uploading' | 'sent' | 'error';
  error?: string;
  originalBytes: number;
  optimizedBytes?: number;
  source: string;
}

function formatSizeKb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export function KameraApp() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [studioStatus, setStudioStatus] = useState<StudioLiveStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [maxDimension, setMaxDimension] = useState<2400 | 3600>(2400);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isProcessingQueue, setIsProcessingQueue] = useState<boolean>(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);

  const processingRef = useRef<boolean>(false);
  const queueRef = useRef<QueueItem[]>([]);
  queueRef.current = queue;
  const maxDimRef = useRef<number>(maxDimension);
  maxDimRef.current = maxDimension;
  const previewUrlsRef = useRef<string[]>([]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const loadInitial = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const [state, statusRes] = await Promise.all([fetchAppState(), fetchStudioStatus()]);
      setAppState(state);
      setStudioStatus(statusRes.studioStatus);
    } catch (err) {
      if (!silent) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke laptop operator Photobooth.'
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitial(false);
  }, [loadInitial]);

  useEffect(() => {
    const unsubscribe = subscribeOrderEvents({
      onConnected: (_orders, initialStatus) => {
        setSseConnected(true);
        if (initialStatus) setStudioStatus(initialStatus);
      },
      onOrdersUpdated: () => {
        setSseConnected(true);
      },
      onStudioStatus: (status) => {
        setSseConnected(true);
        setStudioStatus(status);
      },
      onStateUpdated: () => {
        void loadInitial(true);
      },
      onError: () => {
        setSseConnected(false);
      },
    });
    return () => unsubscribe();
  }, [loadInitial]);

  const updateItem = useCallback((id: string, patch: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const runQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    setIsProcessingQueue(true);

    try {
      while (true) {
        const nextItem = queueRef.current.find((item) => item.status === 'queued');
        if (!nextItem) break;

        updateItem(nextItem.id, { status: 'optimizing', error: undefined });

        let optimized;
        try {
          optimized = await optimizePhonePhotoToJpegDataUrl(nextItem.file, maxDimRef.current, 0.92);
          updateItem(nextItem.id, {
            status: 'uploading',
            optimizedBytes: optimized.optimizedBytes,
          });
        } catch (err) {
          updateItem(nextItem.id, {
            status: 'error',
            error: err instanceof Error ? err.message : 'Gagal memproses gambar.',
          });
          notify('error', `Gagal memproses ${nextItem.fileName}.`);
          continue;
        }

        let uploaded = false;
        let lastErr = '';
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            const res = await uploadCameraPhoto({
              dataUrl: optimized.dataUrl,
              fileName: nextItem.fileName,
              source: nextItem.source,
            });
            setStudioStatus(res.studioStatus);
            uploaded = true;
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err.message : 'Koneksi Wi-Fi terputus.';
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, 600));
            }
          }
        }

        if (uploaded) {
          updateItem(nextItem.id, { status: 'sent', error: undefined });
        } else {
          updateItem(nextItem.id, { status: 'error', error: lastErr });
          notify('error', `Gagal mengirim ${nextItem.fileName}: ${lastErr}`);
        }
      }
    } finally {
      processingRef.current = false;
      setIsProcessingQueue(false);
    }
  }, [updateItem, notify]);

  const enqueueFiles = (fileList: FileList | null, sourceLabel: string) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || /\.(heic|heif|jpg|jpeg|png|webp)$/i.test(f.name)
    );
    if (files.length === 0) {
      notify('error', 'Pilih file foto yang valid.');
      return;
    }

    const newItems: QueueItem[] = files.map((file, idx) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.push(previewUrl);
      return {
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        fileName: file.name || `Foto-${idx + 1}.jpg`,
        previewUrl,
        status: 'queued',
        originalBytes: file.size || 0,
        source: sourceLabel,
      };
    });

    setQueue((prev) => [...prev, ...newItems]);
    notify(
      'info',
      files.length === 1
        ? 'Mengirim 1 foto ke Studio laptop...'
        : `Mengirim ${files.length} foto secara berurutan ke Studio laptop...`
    );
    setTimeout(() => {
      void runQueue();
    }, 30);
  };

  const handleCameraInput = (e: ChangeEvent<HTMLInputElement>) => {
    enqueueFiles(e.target.files, 'iPhone Kamera');
    e.target.value = '';
  };

  const handleGalleryInput = (e: ChangeEvent<HTMLInputElement>) => {
    enqueueFiles(e.target.files, 'iPhone Galeri');
    e.target.value = '';
  };

  const handleRetryItem = (id: string) => {
    updateItem(id, { status: 'queued', error: undefined });
    setTimeout(() => {
      void runQueue();
    }, 20);
  };

  if (loading) {
    return (
      <div className="kamera-shell">
        <main className="kasir-state-screen" aria-busy="true">
          <div className="kasir-card kasir-state-card">
            <CameraIcon width={28} height={28} />
            <h1>Membuka Kamera HP...</h1>
            <p>Menghubungkan ke Studio Photobooth Natal 2026 di laptop operator.</p>
          </div>
        </main>
      </div>
    );
  }

  if (loadError || !appState) {
    return (
      <div className="kamera-shell">
        <main className="kasir-state-screen" role="alert">
          <div className="kasir-card kasir-state-card is-error">
            <AlertIcon width={28} height={28} />
            <h1>Belum Terhubung ke Laptop</h1>
            <p>{loadError || 'Pastikan iPhone dan laptop berada di Wi-Fi atau Hotspot yang sama.'}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void loadInitial(false)}>
              <RetakeIcon />
              <span>Coba Hubungkan Lagi</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { settings } = appState;
  const pendingCount = queue.filter((q) => q.status === 'queued' || q.status === 'optimizing' || q.status === 'uploading').length;
  const sentCount = queue.filter((q) => q.status === 'sent').length;
  const errorCount = queue.filter((q) => q.status === 'error').length;
  const recentItems = [...queue].reverse().slice(0, 12);
  const allSlotsFull = studioStatus ? studioStatus.filledCount >= studioStatus.totalSlots : false;

  return (
    <div className="kamera-shell">
      <header className="kasir-header">
        <div className="kasir-brand">
          <div className="kasir-brand-logos">
            {settings.showChurchLogo && (
              <img src={settings.churchLogoUrl} alt="Logo GKOI" width={34} height={34} />
            )}
            {settings.showCommitteeLogo && (
              <img src={settings.committeeLogoUrl} alt="Logo HBG 2026" width={29} height={36} />
            )}
          </div>
          <div className="kasir-brand-copy">
            <h1>Kamera HP Photobooth</h1>
            <p className="kasir-connection">
              <span
                className={`status-dot ${sseConnected ? 'is-online' : 'is-offline'}`}
                aria-hidden="true"
              />
              <span>{sseConnected ? 'Tersinkron ke Laptop' : 'Menyambung ulang...'}</span>
            </p>
          </div>
        </div>
        <div className="kasir-quota-badge">
          <span>Terkirim</span>
          <strong>{sentCount}</strong>
        </div>
      </header>

      <main className="kamera-main">
        {/* Live Studio Session Guidance */}
        {studioStatus && (
          <section className="kasir-card kamera-status-card" aria-label="Status sesi aktif di laptop">
            <div className="kamera-status-top">
              <div>
                <span className="kamera-eyebrow">
                  {studioStatus.orderCode
                    ? `Antrean ${studioStatus.orderCode}`
                    : 'Sesi Studio Laptop'}
                </span>
                <h2>{studioStatus.customerName || 'Tamu Studio'}</h2>
              </div>
              <span
                className={`kamera-orientation-pill is-${studioStatus.frameOrientation}`}
              >
                {studioStatus.frameOrientation === 'portrait'
                  ? 'Pegang HP: Tegak'
                  : 'Pegang HP: Mendatar'}
              </span>
            </div>

            <p className="kamera-frame-label">
              Bingkai #{studioStatus.frameNumber}: <strong>{studioStatus.frameName}</strong>{' '}
              ({studioStatus.frameCategory === 'strip' ? 'Strip Potong Tengah' : '1 Foto Besar'})
            </p>

            <div className="kamera-slot-progress">
              <div className="kamera-slot-meta">
                <span>
                  Terisi <strong>{studioStatus.filledCount} / {studioStatus.totalSlots}</strong> foto
                </span>
                <span>
                  Target berikut: <strong>Slot {studioStatus.activeSlotIndex + 1}</strong>
                </span>
              </div>
              <div className="kamera-slot-dots">
                {studioStatus.filledSlots.map((filled, idx) => {
                  const isTarget = idx === studioStatus.activeSlotIndex;
                  return (
                    <span
                      key={idx}
                      className={`kamera-slot-dot ${filled ? 'is-filled' : ''} ${isTarget ? 'is-target' : ''}`}
                    >
                      {idx + 1}
                    </span>
                  );
                })}
              </div>
            </div>

            {!studioStatus.acceptRemoteCamera && (
              <div className="inline-alert is-error" role="alert">
                <AlertIcon />
                <span>Penerimaan foto HP sedang dijeda di layar Studio laptop.</span>
              </div>
            )}

            {allSlotsFull && (
              <div className="inline-alert is-success" role="status">
                <CheckIcon />
                <span>Semua slot sudah terisi. Menunggu operator laptop mencetak atau memulai sesi baru.</span>
              </div>
            )}
          </section>
        )}

        {/* Capture Controls */}
        <section className="kasir-card kamera-capture-card" aria-label="Ambil dan kirim foto">
          <div className="kamera-capture-stack">
            <label className="btn btn-accent kamera-btn-primary">
              <CameraIcon width={22} height={22} />
              <span>Ambil 1 Foto (Kamera Asli iPhone)</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={handleCameraInput}
              />
            </label>

            <label className="btn btn-primary kamera-btn-secondary">
              <ImagePlusIcon width={20} height={20} />
              <span>Pilih &amp; Kirim Banyak Foto (Galeri)</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={handleGalleryInput}
              />
            </label>
          </div>

          <div className="kamera-quality-row" role="group" aria-label="Resolusi pengiriman">
            <span>Resolusi kirim:</span>
            <div className="kamera-quality-chips">
              <button
                type="button"
                className={`chip-btn ${maxDimension === 2400 ? 'is-active' : ''}`}
                onClick={() => setMaxDimension(2400)}
                aria-pressed={maxDimension === 2400}
              >
                Cepat 2400px (Disarankan)
              </button>
              <button
                type="button"
                className={`chip-btn ${maxDimension === 3600 ? 'is-active' : ''}`}
                onClick={() => setMaxDimension(3600)}
                aria-pressed={maxDimension === 3600}
              >
                Maksimal 3600px
              </button>
            </div>
          </div>

          <p className="kamera-tip-note">
            Tips strip 6 atau 8 foto: jepret cepat di aplikasi Kamera iPhone seperti biasa, lalu gunakan tombol <strong>Pilih &amp; Kirim Banyak Foto</strong> agar keenam foto meluncur berurutan ke Slot 1 sampai 6 dalam beberapa detik.
          </p>

          {(isProcessingQueue || pendingCount > 0) && (
            <div className="inline-alert is-info" role="status">
              <RetakeIcon />
              <span>Mengirim {pendingCount} foto ke Studio laptop...</span>
            </div>
          )}
        </section>

        {/* Recent Upload Queue */}
        {recentItems.length > 0 && (
          <section className="kasir-card" aria-label="Riwayat pengiriman foto HP">
            <div className="section-head-row">
              <h3>
                Status Kirim ({sentCount} terkirim{errorCount > 0 ? `, ${errorCount} gagal` : ''})
              </h3>
            </div>
            <div className="kamera-sent-grid">
              {recentItems.map((item) => (
                <div key={item.id} className={`kamera-sent-card is-${item.status}`}>
                  <img src={item.previewUrl} alt={item.fileName} width={96} height={96} />
                  <div className="kamera-sent-meta">
                    <span className="kamera-sent-name">{item.fileName}</span>
                    <span className={`kamera-sent-badge is-${item.status}`}>
                      {item.status === 'queued' && 'Menunggu'}
                      {item.status === 'optimizing' && 'Mengompres...'}
                      {item.status === 'uploading' && 'Mengirim...'}
                      {item.status === 'sent' && `Masuk (${formatSizeKb(item.optimizedBytes || item.originalBytes)})`}
                      {item.status === 'error' && 'Gagal'}
                    </span>
                    {item.status === 'error' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleRetryItem(item.id)}
                      >
                        Coba Lagi
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {toast && (
        <div
          className={`toast-banner is-${toast.kind}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {toast.kind === 'error' ? <AlertIcon /> : <CheckIcon />}
          <span>{toast.message}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)}>
            Tutup
          </button>
        </div>
      )}
    </div>
  );
}
