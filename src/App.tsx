import { useCallback, useEffect, useState } from 'react';
import type { AppState, AppTab, LoadedLogos } from './types';
import { fetchAppState, recordReprint } from './utils/api';
import { type PrintJob } from './utils/print';
import { loadImage } from './frames/renderer';
import { TopBar } from './components/TopBar';
import { StudioView } from './components/StudioView';
import { HistoryQuotaView } from './components/HistoryQuotaView';
import { SettingsCatalogView } from './components/SettingsCatalogView';
import { PrintPreviewModal } from './components/PrintPreviewModal';
import { QrSoftfileModal } from './components/QrSoftfileModal';
import { AlertIcon, CheckIcon, RetakeIcon } from './components/Icons';

interface ToastState {
  kind: 'success' | 'error' | 'info';
  message: string;
}

export default function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [activeTab, setActiveTab] = useState<AppTab>('studio');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [logos, setLogos] = useState<LoadedLogos>({ churchImg: null, committeeImg: null });
  const [activePrintJob, setActivePrintJob] = useState<PrintJob | null>(null);
  const [activeQrSessionId, setActiveQrSessionId] = useState<string>('');

  const loadInitialState = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const state = await fetchAppState();
      setAppState(state);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Tidak dapat terhubung ke server lokal Photobooth (port 3026).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Preload church and committee logos whenever URLs change
  const churchLogoUrl = appState?.settings.churchLogoUrl || '';
  const committeeLogoUrl = appState?.settings.committeeLogoUrl || '';

  useEffect(() => {
    if (!churchLogoUrl && !committeeLogoUrl) return;
    let cancelled = false;
    async function preload() {
      const [churchImg, committeeImg] = await Promise.all([
        churchLogoUrl ? loadImage(churchLogoUrl).catch(() => null) : Promise.resolve(null),
        committeeLogoUrl ? loadImage(committeeLogoUrl).catch(() => null) : Promise.resolve(null),
      ]);
      if (!cancelled) {
        setLogos({ churchImg, committeeImg });
      }
    }
    void preload();
    return () => {
      cancelled = true;
    };
  }, [churchLogoUrl, committeeLogoUrl]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToast(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toast]);

  if (loading) {
    return (
      <div className="app-shell">
        <main className="app-state-screen" aria-busy="true">
          <div className="state-card">
            <h1>Memuat Studio Photobooth Natal 2026...</h1>
            <p>Menyiapkan data kuota kertas 4R, bingkai Natal, dan folder penyimpanan lokal.</p>
          </div>
        </main>
      </div>
    );
  }

  if (loadError || !appState) {
    return (
      <div className="app-shell">
        <main className="app-state-screen" role="alert">
          <div className="state-card is-error">
            <AlertIcon width={28} height={28} />
            <h1>Server Lokal Belum Terhubung</h1>
            <p>{loadError || 'Gagal memuat konfigurasi awal aplikasi.'}</p>
            <p className="state-hint">
              Pastikan server dijalankan lewat <code>Mulai-Photobooth.bat</code> atau <code>npm start</code>.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => void loadInitialState()}>
              <RetakeIcon />
              <span>Coba Hubungkan Lagi</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const activeQrSession = activeQrSessionId
    ? appState.sessions.find((s) => s.id === activeQrSessionId) || null
    : null;

  return (
    <div className="app-shell">
      <TopBar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        settings={appState.settings}
        usedSheets={appState.usedSheets}
        sessionCount={appState.sessions.length}
      />

      <main className="app-main">
        {activeTab === 'studio' && (
          <StudioView
            appState={appState}
            logos={logos}
            onStateUpdated={setAppState}
            onNotify={notify}
            onOpenPrintPreview={setActivePrintJob}
            onOpenQrModal={setActiveQrSessionId}
          />
        )}
        {activeTab === 'history' && (
          <HistoryQuotaView
            appState={appState}
            onStateUpdated={setAppState}
            onNotify={notify}
            onOpenPrintPreview={setActivePrintJob}
            onOpenQrModal={setActiveQrSessionId}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsCatalogView
            appState={appState}
            logos={logos}
            onStateUpdated={setAppState}
            onNotify={notify}
            onOpenPrintPreview={setActivePrintJob}
          />
        )}
      </main>

      {activePrintJob && (
        <PrintPreviewModal
          job={activePrintJob}
          remainingSheets={Math.max(0, appState.settings.totalQuota - appState.usedSheets)}
          onClose={() => setActivePrintJob(null)}
          onNotify={notify}
          onPrinted={async (copies) => {
            const job = activePrintJob;
            if (job.sessionId) {
              const updated = await recordReprint(job.sessionId, copies);
              setAppState(updated);
              notify('success', `${job.title} dikirim ke printer (${copies} lembar).`);
              const matchedSession = updated.sessions.find((s) => s.id === job.sessionId);
              if (matchedSession && matchedSession.packageType === 'print_softfile') {
                setActiveQrSessionId(matchedSession.id);
              }
            } else {
              notify('success', `${job.title} dikirim ke printer (${copies} lembar).`);
            }
            setActivePrintJob(null);
          }}
        />
      )}

      {activeQrSession && (
        <QrSoftfileModal
          session={activeQrSession}
          settings={appState.settings}
          onClose={() => setActiveQrSessionId('')}
          onStateUpdated={setAppState}
          onNotify={notify}
        />
      )}

      {toast && (
        <div
          className={`toast-banner is-${toast.kind}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {toast.kind === 'error' ? <AlertIcon /> : <CheckIcon />}
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Tutup notifikasi"
          >
            Tutup
          </button>
        </div>
      )}
    </div>
  );
}
