import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import type { AppSettings, AppState, LoadedLogos, PhotoSlot } from '../types';
import { FRAME_DEFINITIONS } from '../frames/definitions';
import { renderHighResExport } from '../frames/renderer';
import { openSystemFolder, resetLogo, updateSettings, uploadLogo } from '../utils/api';
import { buildCatalogPrintHtml, type PrintJob } from '../utils/print';
import { FrameCanvas } from './FrameCanvas';
import { FolderOpenIcon, PrinterIcon, RetakeIcon, SaveDiskIcon } from './Icons';

interface SettingsCatalogViewProps {
  appState: AppState;
  logos: LoadedLogos;
  onStateUpdated: (next: AppState) => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenPrintPreview: (job: PrintJob) => void;
}

function readBlobAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file logo.'));
    reader.readAsDataURL(file);
  });
}

export function SettingsCatalogView({
  appState,
  logos,
  onStateUpdated,
  onNotify,
  onOpenPrintPreview,
}: SettingsCatalogViewProps) {
  const { settings } = appState;

  const [draft, setDraft] = useState<AppSettings>(() => ({ ...settings }));
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isPrintingCatalog, setIsPrintingCatalog] = useState<boolean>(false);
  const [previewFrameId, setPreviewFrameId] = useState<string>(FRAME_DEFINITIONS[0].id);

  const previewFrame = useMemo(
    () => FRAME_DEFINITIONS.find((f) => f.id === previewFrameId) || FRAME_DEFINITIONS[0],
    [previewFrameId]
  );

  const emptySlots = useMemo(() => [] as Array<PhotoSlot | null>, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const next = await updateSettings(draft);
      onStateUpdated(next);
      setDraft({ ...next.settings });
      onNotify('success', 'Pengaturan acara dan bingkai berhasil disimpan.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoFileChange = async (
    slot: 'church' | 'committee',
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      const next = await uploadLogo(slot, dataUrl);
      onStateUpdated(next);
      setDraft((prev) => ({
        ...prev,
        churchLogoUrl: next.settings.churchLogoUrl,
        committeeLogoUrl: next.settings.committeeLogoUrl,
      }));
      onNotify('success', 'Logo berhasil diperbarui.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunggah logo.');
    }
  };

  const handleResetLogo = async (slot: 'church' | 'committee') => {
    try {
      const next = await resetLogo(slot);
      onStateUpdated(next);
      setDraft((prev) => ({
        ...prev,
        churchLogoUrl: next.settings.churchLogoUrl,
        committeeLogoUrl: next.settings.committeeLogoUrl,
      }));
      onNotify('info', 'Logo dikembalikan ke logo bawaan GKOI Maranatha / HBG 2026.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mereset logo.');
    }
  };

  const handlePrintCatalog = async () => {
    setIsPrintingCatalog(true);
    try {
      const items = await Promise.all(
        FRAME_DEFINITIONS.map(async (frame) => {
          const rendered = await renderHighResExport(frame, [], draft, logos, {
            rotateLandscapeFor4RPortrait: false,
            scale: 0.35,
          });
          return { frame, dataUrl: rendered.savedDataUrl };
        })
      );
      const html = buildCatalogPrintHtml(items, draft);
      onOpenPrintPreview({
        kind: 'a4',
        title: 'Pratinjau Katalog 10 Bingkai (A4)',
        subtitle: `${draft.churchName} | "${draft.themeTitle}"`,
        html,
        orientation: 'portrait',
        fileName: 'Katalog-Bingkai-Natal-2026.pdf',
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyiapkan lembar katalog.');
    } finally {
      setIsPrintingCatalog(false);
    }
  };

  const handlePickWatchFolder = async () => {
    if (!window.electronAPI?.pickWatchFolder) return;
    try {
      const picked = await window.electronAPI.pickWatchFolder();
      if (!picked) return;
      const next = await updateSettings({ watchFolderPath: picked });
      onStateUpdated(next);
      setDraft({ ...next.settings });
      onNotify('success', `Watch Folder diperbarui ke: ${picked}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memilih Watch Folder.');
    }
  };

  return (
    <div className="subpage-container">
      <div className="settings-split">
        {/* Form Settings */}
        <form className="panel settings-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="section-head-row">
            <div>
              <h2>Identitas Acara &amp; Pengaturan Cetak</h2>
              <p className="panel-subtitle">
                Perubahan teks otomatis diterapkan ke semua 10 bingkai Natal.
              </p>
            </div>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              <SaveDiskIcon />
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>

          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="set-church-name">Nama Gereja</label>
              <input
                id="set-church-name"
                type="text"
                value={draft.churchName}
                onChange={(e) => setDraft({ ...draft, churchName: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="set-bible-verse">Ayat Alkitab</label>
              <input
                id="set-bible-verse"
                type="text"
                value={draft.bibleVerse}
                onChange={(e) => setDraft({ ...draft, bibleVerse: e.target.value })}
              />
            </div>

            <div className="field-group is-full">
              <label htmlFor="set-theme-title">Tema Natal</label>
              <input
                id="set-theme-title"
                type="text"
                value={draft.themeTitle}
                onChange={(e) => setDraft({ ...draft, themeTitle: e.target.value })}
              />
            </div>

            <div className="field-group is-full">
              <label htmlFor="set-event-date">Tanggal &amp; Waktu Acara</label>
              <input
                id="set-event-date"
                type="text"
                value={draft.eventDate}
                onChange={(e) => setDraft({ ...draft, eventDate: e.target.value })}
              />
            </div>
          </div>

          {/* Logos */}
          <div className="settings-block">
            <h3>Logo pada Bingkai</h3>
            <div className="logo-settings-grid">
              <div className="logo-slot-box">
                <div className="logo-slot-top">
                  <img src={draft.churchLogoUrl} alt="Logo Gereja" width={48} height={48} />
                  <div>
                    <strong>Logo Gereja (GKOI)</strong>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={draft.showChurchLogo}
                        onChange={(e) => setDraft({ ...draft, showChurchLogo: e.target.checked })}
                      />
                      <span>Tampilkan di bingkai</span>
                    </label>
                  </div>
                </div>
                <div className="logo-slot-actions">
                  <label className="btn btn-secondary btn-sm">
                    <span>Ganti File</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => void handleLogoFileChange('church', e)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleResetLogo('church')}
                  >
                    <RetakeIcon />
                    <span>Default</span>
                  </button>
                </div>
              </div>

              <div className="logo-slot-box">
                <div className="logo-slot-top">
                  <img src={draft.committeeLogoUrl} alt="Logo Panitia HBG" width={42} height={52} />
                  <div>
                    <strong>Logo Panitia HBG 2026</strong>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={draft.showCommitteeLogo}
                        onChange={(e) => setDraft({ ...draft, showCommitteeLogo: e.target.checked })}
                      />
                      <span>Tampilkan di bingkai</span>
                    </label>
                  </div>
                </div>
                <div className="logo-slot-actions">
                  <label className="btn btn-secondary btn-sm">
                    <span>Ganti File</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => void handleLogoFileChange('committee', e)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleResetLogo('committee')}
                  >
                    <RetakeIcon />
                    <span>Default</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Printer & Watch Folder Settings */}
          <div className="settings-block">
            <h3>Printer 4R &amp; Watch Folder DSLR</h3>
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="set-total-quota">Total Kuota Kertas 4R (Lembar)</label>
                <input
                  id="set-total-quota"
                  type="number"
                  min={1}
                  max={10000}
                  value={draft.totalQuota}
                  onChange={(e) =>
                    setDraft({ ...draft, totalQuota: Math.max(1, Number(e.target.value) || 100) })
                  }
                />
              </div>

              <div className="field-group is-full">
                <label htmlFor="set-watch-path">Lokasi Watch Folder DSLR (Path Windows)</label>
                <div className="path-input-row">
                  <input
                    id="set-watch-path"
                    type="text"
                    value={draft.watchFolderPath}
                    onChange={(e) => setDraft({ ...draft, watchFolderPath: e.target.value })}
                  />
                  {window.electronAPI?.pickWatchFolder && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void handlePickWatchFolder()}
                    >
                      <span>Pilih Folder...</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void openSystemFolder('watch')}
                  >
                    <FolderOpenIcon />
                    <span>Buka</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="checkbox-stack">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={draft.autoRotateLandscapeForPrint}
                  onChange={(e) =>
                    setDraft({ ...draft, autoRotateLandscapeForPrint: e.target.checked })
                  }
                />
                <span>
                  Otomatis putar bingkai Landscape ke 4R Portrait (102 x 152 mm) saat mencetak
                </span>
              </label>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={draft.showCutGuide}
                  onChange={(e) => setDraft({ ...draft, showCutGuide: e.target.checked })}
                />
                <span>
                  Tampilkan garis tipis &amp; tanda potong tengah pada bingkai kolase 2-strip
                </span>
              </label>
            </div>
          </div>
        </form>

        {/* Live Template Preview */}
        <aside className="panel settings-preview-panel">
          <div className="panel-header">
            <div>
              <h2>Pratinjau Teks Langsung</h2>
              <p className="panel-subtitle">Periksa tampilan sebelum menyimpan</p>
            </div>
            <label htmlFor="preview-frame-select" className="sr-only">
              Pilih bingkai pratinjau
            </label>
            <select
              id="preview-frame-select"
              value={previewFrameId}
              onChange={(e) => setPreviewFrameId(e.target.value)}
            >
              {FRAME_DEFINITIONS.map((f) => (
                <option key={f.id} value={f.id}>
                  #{f.number} {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className={`canvas-stage is-${previewFrame.orientation}`}>
            <FrameCanvas
              frame={previewFrame}
              slots={emptySlots}
              settings={draft}
              logos={logos}
              scale={0.4}
              className="live-frame-canvas"
            />
          </div>
        </aside>
      </div>

      {/* Printable 10-Frame Catalog Section */}
      <section className="panel catalog-section" aria-label="Katalog 10 bingkai untuk meja tamu">
        <div className="section-head-row">
          <div>
            <h2>Katalog Fisik 10 Bingkai (#1 s/d #10)</h2>
            <p className="panel-subtitle">
              Cetak lembar katalog ini dalam ukuran A4 dan letakkan di meja pendaftaran agar jemaat mudah menunjuk nomor bingkai pilihan mereka.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-accent"
            disabled={isPrintingCatalog}
            onClick={() => void handlePrintCatalog()}
          >
            <PrinterIcon />
            <span>{isPrintingCatalog ? 'Menyiapkan Katalog...' : 'Cetak Lembar Katalog (A4)'}</span>
          </button>
        </div>

        <div className="catalog-grid">
          {FRAME_DEFINITIONS.map((frame) => (
            <div key={frame.id} className="catalog-item">
              <div className="catalog-item-head">
                <span className="frame-num">#{frame.number}</span>
                <strong>{frame.name}</strong>
              </div>
              <div className={`catalog-item-canvas-wrap is-${frame.orientation}`}>
                <FrameCanvas
                  frame={frame}
                  slots={emptySlots}
                  settings={draft}
                  logos={logos}
                  scale={0.18}
                  className="frame-thumb-canvas"
                />
              </div>
              <p className="catalog-item-desc">{frame.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
