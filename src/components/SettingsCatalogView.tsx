import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import QRCode from 'qrcode';
import type {
  AppSettings,
  AppState,
  CustomSlotRect,
  FrameCategory,
  LoadedLogos,
  PhotoSlot,
} from '../types';
import { getAllFrames } from '../frames/definitions';
import { detectTransparentSlots } from '../frames/holeDetector';
import { loadImage, renderHighResExport } from '../frames/renderer';
import { generateGoogleAppsScript } from '../utils/appsScriptTemplate';
import { copyTextReliable } from '../utils/clipboard';
import {
  createCustomFrame,
  deleteCustomFrame,
  openSystemFolder,
  resetLogo,
  resetQrisImage,
  resetTestData,
  testDriveConnection,
  updateSettings,
  uploadLogo,
  uploadQrisImage,
} from '../utils/api';
import { buildCatalogPrintHtml, type PrintJob } from '../utils/print';
import { FrameCanvas } from './FrameCanvas';
import {
  AlertIcon,
  CameraIcon,
  CheckIcon,
  CopyIcon,
  FolderOpenIcon,
  ImagePlusIcon,
  PrinterIcon,
  QrIcon,
  RetakeIcon,
  SaveDiskIcon,
  SmartphoneIcon,
  TrashIcon,
} from './Icons';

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
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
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
  const { settings, customFrames } = appState;
  const allFrames = useMemo(() => getAllFrames(customFrames), [customFrames]);

  const [draft, setDraft] = useState<AppSettings>(() => ({ ...settings }));
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isPrintingCatalog, setIsPrintingCatalog] = useState<boolean>(false);
  const [previewFrameId, setPreviewFrameId] = useState<string>(allFrames[0].id);

  // Google Drive testing state
  const [isTestingDrive, setIsTestingDrive] = useState<boolean>(false);
  const [driveTestResult, setDriveTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState<boolean>(false);

  // Cashier (/kasir) & Remote Camera (/kamera) LAN QR & QRIS state
  const kasirUrls = appState.networkInfo?.kasirUrls || [];
  const defaultKasirUrl = kasirUrls[0] || `http://127.0.0.1:${appState.networkInfo?.port || 3026}/kasir`;
  const [selectedKasirUrl, setSelectedKasirUrl] = useState<string>(defaultKasirUrl);
  const [kasirQrDataUrl, setKasirQrDataUrl] = useState<string>('');
  const [kameraQrDataUrl, setKameraQrDataUrl] = useState<string>('');
  const [showShortcutGuide, setShowShortcutGuide] = useState<boolean>(false);
  const [isUploadingQris, setIsUploadingQris] = useState<boolean>(false);

  const selectedKameraUrl = selectedKasirUrl.replace(/\/kasir\/?$/, '/kamera');
  const shortcutUploadUrl = selectedKasirUrl.replace(/\/kasir\/?$/, '/api/camera/upload');

  // Reset test data state
  const [resetClearOrders, setResetClearOrders] = useState<boolean>(true);
  const [resetClearSessionsAndQuota, setResetClearSessionsAndQuota] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [isResettingData, setIsResettingData] = useState<boolean>(false);

  useEffect(() => {
    if (kasirUrls.length > 0 && !kasirUrls.includes(selectedKasirUrl)) {
      setSelectedKasirUrl(kasirUrls[0]);
    }
  }, [kasirUrls, selectedKasirUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedKasirUrl) return;
    QRCode.toDataURL(selectedKasirUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#172B59', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setKasirQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setKasirQrDataUrl('');
      });
    QRCode.toDataURL(selectedKameraUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#B92B27', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setKameraQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setKameraQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedKasirUrl, selectedKameraUrl]);

  const appsScriptCode = useMemo(
    () => generateGoogleAppsScript(draft.googleDriveApiSecret, draft.googleDriveFolderId),
    [draft.googleDriveApiSecret, draft.googleDriveFolderId]
  );

  // Custom Frame Importer state
  const [customName, setCustomName] = useState<string>('');
  const [customCategory, setCustomCategory] = useState<FrameCategory>('single');
  const [customDescription, setCustomDescription] = useState<string>('');
  const [customPngDataUrl, setCustomPngDataUrl] = useState<string>('');
  const [customWidth, setCustomWidth] = useState<number>(1200);
  const [customHeight, setCustomHeight] = useState<number>(1800);
  const [customSlots, setCustomSlots] = useState<CustomSlotRect[]>([]);
  const [customImgObj, setCustomImgObj] = useState<HTMLImageElement | null>(null);
  const [isSavingCustom, setIsSavingCustom] = useState<boolean>(false);

  const previewFrame = useMemo(
    () => allFrames.find((f) => f.id === previewFrameId) || allFrames[0],
    [allFrames, previewFrameId]
  );

  const emptySlots = useMemo(() => [] as Array<PhotoSlot | null>, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const next = await updateSettings(draft);
      onStateUpdated(next);
      setDraft({ ...next.settings });
      onNotify('success', 'Pengaturan acara, harga paket, dan Google Drive berhasil disimpan.');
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

  const handleCopyAppsScript = async () => {
    const ok = await copyTextReliable(appsScriptCode);
    if (ok) {
      onNotify('success', 'Kode Google Apps Script (Code.gs) berhasil disalin ke clipboard.');
    } else {
      setShowAppsScriptCode(true);
      onNotify(
        'info',
        'Clipboard otomatis dibatasi. Pilih dan salin kode dari kotak di bawah atau klik Unduh Code.gs.'
      );
    }
  };

  const handleDownloadAppsScript = () => {
    const blob = new Blob([appsScriptCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Code.gs';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('success', 'File Code.gs berhasil diunduh.');
  };

  const handleCopyKasirUrl = async () => {
    const ok = await copyTextReliable(selectedKasirUrl);
    if (ok) {
      onNotify('success', 'Alamat halaman pelayan (/kasir) disalin.');
    } else {
      onNotify('info', 'Salin alamat /kasir langsung dari kotak tautan.');
    }
  };

  const handleCopyKameraUrl = async () => {
    const ok = await copyTextReliable(selectedKameraUrl);
    if (ok) {
      onNotify('success', 'Alamat kamera HP (/kamera) disalin.');
    } else {
      onNotify('info', 'Salin alamat /kamera langsung dari kotak tautan.');
    }
  };

  const handleCopyShortcutUrl = async () => {
    const ok = await copyTextReliable(shortcutUploadUrl);
    if (ok) {
      onNotify('success', 'URL API iOS Shortcuts disalin.');
    } else {
      onNotify('info', 'Salin URL API langsung dari kotak alamat.');
    }
  };

  const handleQrisFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingQris(true);
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      const next = await uploadQrisImage(dataUrl);
      onStateUpdated(next);
      setDraft((prev) => ({ ...prev, qrisImageUrl: next.settings.qrisImageUrl }));
      onNotify('success', 'Gambar QRIS pembayaran berhasil diunggah dan langsung aktif di /kasir.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunggah gambar QRIS.');
    } finally {
      setIsUploadingQris(false);
    }
  };

  const handleResetQris = async () => {
    setIsUploadingQris(true);
    try {
      const next = await resetQrisImage();
      onStateUpdated(next);
      setDraft((prev) => ({ ...prev, qrisImageUrl: '' }));
      onNotify('info', 'Gambar QRIS dihapus.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus gambar QRIS.');
    } finally {
      setIsUploadingQris(false);
    }
  };

  const handleConfirmResetTestData = async () => {
    if (!resetClearOrders && !resetClearSessionsAndQuota) {
      onNotify('error', 'Pilih minimal satu jenis data yang ingin dibersihkan.');
      return;
    }
    setIsResettingData(true);
    try {
      const next = await resetTestData({
        clearOrders: resetClearOrders,
        clearSessions: resetClearSessionsAndQuota,
        resetQuota: resetClearSessionsAndQuota,
      });
      onStateUpdated(next);
      setShowResetConfirm(false);
      onNotify('success', 'Data uji coba berhasil dibersihkan. Pengaturan acara, Drive, dan QRIS tetap aman.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membersihkan data uji coba.');
    } finally {
      setIsResettingData(false);
    }
  };

  const handleTestDrive = async () => {
    setIsTestingDrive(true);
    setDriveTestResult(null);
    try {
      const res = await testDriveConnection({
        scriptUrl: draft.googleDriveScriptUrl,
        parentFolderId: draft.googleDriveFolderId,
        secret: draft.googleDriveApiSecret,
      });
      if (res.ok) {
        const msg = `Terhubung ke Google Drive (folder: ${res.folderName || 'Root'}).`;
        setDriveTestResult({ ok: true, message: msg });
        onNotify('success', msg);
      } else {
        setDriveTestResult({ ok: false, message: res.error || 'Gagal terhubung.' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Drive.';
      setDriveTestResult({ ok: false, message: msg });
    } finally {
      setIsTestingDrive(false);
    }
  };

  const handleCustomPngUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      onNotify('error', 'Gunakan file berformat PNG transparan.');
      return;
    }
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      const img = await loadImage(dataUrl);
      setCustomPngDataUrl(dataUrl);
      setCustomImgObj(img);
      setCustomWidth(img.naturalWidth);
      setCustomHeight(img.naturalHeight);
      if (!customName.trim()) {
        setCustomName(file.name.replace(/\.png$/i, '').replace(/[_-]+/g, ' ').slice(0, 48));
      }
      const detected = detectTransparentSlots(img, customCategory);
      setCustomSlots(detected);
      if (detected.length > 0) {
        onNotify('success', `Berhasil mendeteksi ${detected.length} lubang foto transparan secara otomatis.`);
      } else {
        onNotify('info', 'Tidak ditemukan lubang transparan otomatis. Anda dapat menambahkan kotak slot secara manual.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca file PNG bingkai.');
    }
  };

  const handleRedetectSlots = (categoryOverride?: FrameCategory) => {
    if (!customImgObj) return;
    const cat = categoryOverride || customCategory;
    const detected = detectTransparentSlots(customImgObj, cat);
    setCustomSlots(detected);
    onNotify('info', `Deteksi ulang selesai: ${detected.length} slot foto ditemukan.`);
  };

  const handleAddManualSlot = () => {
    const defaultW = Math.round(customWidth * (customCategory === 'strip' ? 0.4 : 0.8));
    const defaultH = Math.round(customHeight * (customCategory === 'strip' ? 0.22 : 0.55));
    setCustomSlots((prev) => [
      ...prev,
      {
        x: Math.round((customWidth - defaultW) / 2),
        y: Math.round((customHeight - defaultH) / 2),
        w: defaultW,
        h: defaultH,
        radius: 0,
      },
    ]);
  };

  const handleUpdateSlotField = (idx: number, field: keyof CustomSlotRect, value: number) => {
    setCustomSlots((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: Math.max(0, Math.round(value) || 0) };
      return next;
    });
  };

  const handleRemoveSlot = (idx: number) => {
    setCustomSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveCustomFrame = async (e: FormEvent) => {
    e.preventDefault();
    if (!customPngDataUrl) {
      onNotify('error', 'Unggah file PNG transparan terlebih dahulu.');
      return;
    }
    if (!customName.trim()) {
      onNotify('error', 'Isi nama bingkai custom.');
      return;
    }
    if (customSlots.length === 0) {
      onNotify('error', 'Tambahkan minimal 1 kotak slot foto.');
      return;
    }
    setIsSavingCustom(true);
    try {
      const res = await createCustomFrame({
        name: customName.trim(),
        category: customCategory,
        orientation: customWidth > customHeight ? 'landscape' : 'portrait',
        width: customWidth,
        height: customHeight,
        slots: customSlots,
        pngDataUrl: customPngDataUrl,
        description: customDescription.trim() || undefined,
      });
      onStateUpdated(res.state);
      setCustomName('');
      setCustomDescription('');
      setCustomPngDataUrl('');
      setCustomImgObj(null);
      setCustomSlots([]);
      onNotify('success', `Bingkai custom #${res.frame.number} "${res.frame.name}" berhasil ditambahkan ke Studio.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan bingkai custom.');
    } finally {
      setIsSavingCustom(false);
    }
  };

  const handleDeleteCustomFrame = async (id: string, name: string) => {
    try {
      const next = await deleteCustomFrame(id);
      onStateUpdated(next);
      onNotify('info', `Bingkai custom "${name}" dihapus.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus bingkai custom.');
    }
  };

  const handlePrintCatalog = async () => {
    setIsPrintingCatalog(true);
    try {
      const items = await Promise.all(
        allFrames.map(async (frame) => {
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
        title: `Pratinjau Katalog ${allFrames.length} Bingkai (A4)`,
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
              <h2>Identitas Acara, Harga Paket &amp; Google Drive</h2>
              <p className="panel-subtitle">
                Perubahan teks otomatis diterapkan ke semua bingkai bawaan.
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

          {/* Pricing & Google Drive QR Softfile */}
          <div className="settings-block">
            <h3>Paket Harga &amp; QR Softfile (Google Drive)</h3>
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="set-price-print">Harga Cetak Saja (Rp)</label>
                <input
                  id="set-price-print"
                  type="number"
                  min={0}
                  step={500}
                  value={draft.pricePrintOnly}
                  onChange={(e) =>
                    setDraft({ ...draft, pricePrintOnly: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>
              <div className="field-group">
                <label htmlFor="set-price-softfile">Harga Cetak + Softfile QR (Rp)</label>
                <input
                  id="set-price-softfile"
                  type="number"
                  min={0}
                  step={500}
                  value={draft.priceWithSoftfile}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      priceWithSoftfile: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div className="field-group is-full">
                <label htmlFor="set-drive-url">URL Web App Google Apps Script</label>
                <input
                  id="set-drive-url"
                  type="text"
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={draft.googleDriveScriptUrl}
                  onChange={(e) => setDraft({ ...draft, googleDriveScriptUrl: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label htmlFor="set-drive-folder">ID Folder Induk Google Drive (Opsional)</label>
                <input
                  id="set-drive-folder"
                  type="text"
                  placeholder="Kosongkan untuk Root Drive"
                  value={draft.googleDriveFolderId}
                  onChange={(e) => setDraft({ ...draft, googleDriveFolderId: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label htmlFor="set-drive-secret">Kode Secret Apps Script</label>
                <input
                  id="set-drive-secret"
                  type="text"
                  value={draft.googleDriveApiSecret}
                  onChange={(e) => setDraft({ ...draft, googleDriveApiSecret: e.target.value })}
                />
              </div>
            </div>

            <div className="drive-actions-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopyAppsScript()}
              >
                <CopyIcon />
                <span>Salin Script Google Drive (Code.gs)</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowAppsScriptCode((prev) => !prev)}
                aria-expanded={showAppsScriptCode}
              >
                <span>{showAppsScriptCode ? 'Tutup Kode' : 'Lihat Kode'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadAppsScript}
              >
                <span>Unduh Code.gs</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isTestingDrive || !draft.googleDriveScriptUrl}
                onClick={() => void handleTestDrive()}
              >
                <RetakeIcon />
                <span>{isTestingDrive ? 'Menguji...' : 'Uji Koneksi Drive'}</span>
              </button>
            </div>

            <p className="drive-setup-note">
              Setup 2 menit: klik <strong>Salin Script Google Drive</strong>, buka <code>script.google.com</code>, buat project baru, tempel kode &amp; Save, lalu klik <strong>Deploy &gt; New deployment &gt; Web app</strong> (Execute as: <em>Me</em>, Access: <em>Anyone</em>). Tempel URL Web App yang keluar ke kolom di atas dan klik <strong>Simpan Pengaturan</strong>.
            </p>

            {showAppsScriptCode && (
              <div className="drive-script-box">
                <div className="drive-script-header">
                  <strong>Kode Google Apps Script (Code.gs)</strong>
                  <span>Klik kotak kode untuk memilih seluruh isi, lalu tekan Ctrl+C.</span>
                </div>
                <textarea
                  className="drive-script-textarea"
                  readOnly
                  value={appsScriptCode}
                  onFocus={(e) => e.currentTarget.select()}
                  rows={12}
                  aria-label="Kode Google Apps Script Code.gs"
                />
              </div>
            )}

            {driveTestResult && (
              <div className={`inline-alert ${driveTestResult.ok ? 'is-success' : 'is-error'}`} role="status">
                {driveTestResult.ok ? <CheckIcon /> : <AlertIcon />}
                <span>{driveTestResult.message}</span>
              </div>
            )}
          </div>

          {/* Logos */}
          <div className="settings-block">
            <h3>Logo pada Bingkai Bawaan</h3>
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

          {/* 3-Operator Cashier (/kasir), QRIS & PIN */}
          <div className="settings-block">
            <h3>Halaman Pelayan (/kasir), QRIS &amp; PIN</h3>
            <div className="kasir-setup-grid">
              <div className="kasir-qr-card">
                {kasirQrDataUrl ? (
                  <img
                    src={kasirQrDataUrl}
                    alt="QR Code alamat halaman pelayan /kasir"
                    width={168}
                    height={168}
                  />
                ) : (
                  <div className="kasir-qr-placeholder">Membuat QR...</div>
                )}
                <span className="kasir-qr-caption">Scan dari HP/Tablet pelayan</span>
              </div>

              <div className="kasir-setup-controls">
                <div className="field-group">
                  <label htmlFor="kasir-lan-url">Alamat Web App Pelayan (Wi-Fi / Hotspot Sama)</label>
                  {kasirUrls.length > 1 ? (
                    <select
                      id="kasir-lan-url"
                      value={selectedKasirUrl}
                      onChange={(e) => setSelectedKasirUrl(e.target.value)}
                    >
                      {kasirUrls.map((url) => (
                        <option key={url} value={url}>
                          {url}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input id="kasir-lan-url" type="text" readOnly value={selectedKasirUrl} />
                  )}
                </div>

                <div className="drive-actions-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleCopyKasirUrl()}
                  >
                    <CopyIcon />
                    <span>Salin Link /kasir</span>
                  </button>
                  <a
                    href={selectedKasirUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <SmartphoneIcon />
                    <span>Buka /kasir</span>
                  </a>
                </div>

                <p className="drive-setup-note">
                  Pastikan HP/Tablet pelayan dan laptop berada di <strong>Wi-Fi gereja atau Hotspot HP yang sama</strong>. Jika HP belum bisa membuka link, izinkan aplikasi <strong>Photobooth Natal 2026</strong> pada pop-up Windows Firewall.
                </p>
              </div>
            </div>

            <div className="qris-settings-row">
              <div className="qris-preview-box">
                {draft.qrisImageUrl ? (
                  <img src={draft.qrisImageUrl} alt="Gambar QRIS pembayaran" />
                ) : (
                  <div className="qris-empty-thumb">
                    <QrIcon width={26} height={26} />
                    <span>Belum ada QRIS</span>
                  </div>
                )}
              </div>

              <div className="qris-controls-col">
                <div className="field-group">
                  <label htmlFor="set-qris-label">Label / Nama Merchant QRIS</label>
                  <input
                    id="set-qris-label"
                    type="text"
                    placeholder="Contoh: Panitia HBG 2026 - GKOI Maranatha"
                    value={draft.qrisAccountLabel}
                    onChange={(e) => setDraft({ ...draft, qrisAccountLabel: e.target.value })}
                  />
                </div>
                <div className="logo-slot-actions">
                  <label className="btn btn-primary btn-sm">
                    <ImagePlusIcon />
                    <span>{isUploadingQris ? 'Mengunggah...' : draft.qrisImageUrl ? 'Ganti Gambar QRIS' : 'Unggah Gambar QRIS'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={isUploadingQris}
                      onChange={(e) => void handleQrisFileChange(e)}
                    />
                  </label>
                  {draft.qrisImageUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isUploadingQris}
                      onClick={() => void handleResetQris()}
                    >
                      <TrashIcon />
                      <span>Hapus QRIS</span>
                    </button>
                  )}
                </div>
                <div className="pin-settings-row">
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={draft.cashierPinEnabled}
                      onChange={(e) => setDraft({ ...draft, cashierPinEnabled: e.target.checked })}
                    />
                    <span>Aktifkan PIN 4 digit untuk membuka /kasir</span>
                  </label>
                  {draft.cashierPinEnabled && (
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      aria-label="PIN 4 digit operator pelayan"
                      value={draft.cashierPin}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          cashierPin: e.target.value.replace(/\D/g, '').slice(0, 4),
                        })
                      }
                      className="pin-inline-input"
                      placeholder="2026"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Remote Camera HP / iPhone 15 Pro Max (/kamera) */}
          <div className="settings-block">
            <h3>Kamera HP / iPhone 15 Pro Max (/kamera)</h3>
            <div className="kasir-setup-grid">
              <div className="kasir-qr-card">
                {kameraQrDataUrl ? (
                  <img
                    src={kameraQrDataUrl}
                    alt="QR Code alamat kamera HP /kamera"
                    width={168}
                    height={168}
                  />
                ) : (
                  <div className="kasir-qr-placeholder">Membuat QR...</div>
                )}
                <span className="kasir-qr-caption">Scan dari iPhone operator kamera</span>
              </div>

              <div className="kasir-setup-controls">
                <div className="field-group">
                  <label htmlFor="kamera-lan-url">Alamat Web App Kamera HP (Wi-Fi / Hotspot Sama)</label>
                  <input id="kamera-lan-url" type="text" readOnly value={selectedKameraUrl} />
                </div>

                <div className="drive-actions-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleCopyKameraUrl()}
                  >
                    <CopyIcon />
                    <span>Salin Link /kamera</span>
                  </button>
                  <a
                    href={selectedKameraUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <CameraIcon />
                    <span>Buka /kamera</span>
                  </a>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowShortcutGuide((v) => !v)}
                    aria-expanded={showShortcutGuide}
                  >
                    <span>{showShortcutGuide ? 'Tutup Panduan Action Button' : 'Panduan iOS Shortcut (Action Button)'}</span>
                  </button>
                </div>

                <p className="drive-setup-note">
                  Buka di Safari iPhone 15 Pro Max untuk memakai kamera asli + Smart HDR tanpa kabel dan tanpa install aplikasi. Foto otomatis dikompres ke JPEG 2400 px agar meluncur masuk Studio laptop dalam hitungan detik.
                </p>

                {showShortcutGuide && (
                  <div className="shortcut-guide-box">
                    <strong>Setup Action Button iPhone 15 Pro Max (Opsional, 1x Pasang)</strong>
                    <div className="path-input-row">
                      <input type="text" readOnly value={shortcutUploadUrl} aria-label="URL API upload iOS Shortcuts" />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleCopyShortcutUrl()}
                      >
                        <CopyIcon />
                        <span>Salin API</span>
                      </button>
                    </div>
                    <ol className="shortcut-steps-list">
                      <li>Buka aplikasi <strong>Shortcuts</strong> di iPhone, ketuk <strong>+</strong> untuk membuat Shortcut baru.</li>
                      <li>Tambahkan aksi <strong>Take Photo</strong> (opsional matikan <em>Show Camera Preview</em> agar langsung terkirim).</li>
                      <li>Tambahkan aksi <strong>Get Contents of URL</strong>, tempel URL API di atas, ubah <strong>Method</strong> ke <strong>POST</strong>, dan <strong>Request Body</strong> ke <strong>File</strong> lalu pilih variabel <strong>Photo</strong>.</li>
                      <li>Simpan Shortcut, lalu buka <strong>Settings &gt; Action Button &gt; Shortcut</strong> dan pilih Shortcut tersebut.</li>
                    </ol>
                  </div>
                )}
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

          {/* Reset Test Data Before Event */}
          <div className="settings-block reset-test-box">
            <h3>Bersihkan Data Uji Coba (Sebelum Acara)</h3>
            <p className="panel-subtitle">
              Menghapus data tes sebelum hari-H tanpa mengubah nama gereja, logo, harga paket, gambar QRIS, bingkai custom, atau koneksi Google Drive.
            </p>
            <div className="checkbox-stack">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={resetClearOrders}
                  onChange={(e) => setResetClearOrders(e.target.checked)}
                />
                <span>
                  Hapus semua antrean &amp; rekap kas <code>/kasir</code> ({appState.orders.length} order)
                </span>
              </label>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={resetClearSessionsAndQuota}
                  onChange={(e) => setResetClearSessionsAndQuota(e.target.checked)}
                />
                <span>
                  Hapus daftar riwayat sesi ({appState.sessions.length} sesi) &amp; reset kertas terpakai ke 0 (file foto di folder disk tetap aman)
                </span>
              </label>
            </div>

            {!showResetConfirm ? (
              <div className="drive-actions-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!resetClearOrders && !resetClearSessionsAndQuota}
                  onClick={() => setShowResetConfirm(true)}
                >
                  <TrashIcon />
                  <span>Bersihkan Data Uji Coba</span>
                </button>
              </div>
            ) : (
              <div className="reset-confirm-bar" role="alert">
                <span>Yakin ingin menghapus data terpilih dari aplikasi?</span>
                <div className="reset-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    disabled={isResettingData}
                    onClick={() => void handleConfirmResetTestData()}
                  >
                    {isResettingData ? 'Membersihkan...' : 'Ya, Bersihkan Sekarang'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isResettingData}
                    onClick={() => setShowResetConfirm(false)}
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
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
              {allFrames.map((f) => (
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

      {/* Custom Graphic Designer Frame Importer */}
      <section className="panel custom-frame-section" aria-label="Impor bingkai custom dari graphic designer">
        <div className="section-head-row">
          <div>
            <h2>Impor &amp; Kelola Bingkai Custom (PNG Transparan)</h2>
            <p className="panel-subtitle">
              Unggah desain PNG buatan graphic designer (Canva Pro, Photoshop, Figma). Aplikasi otomatis mendeteksi lubang foto transparan.
            </p>
          </div>
        </div>

        <div className="spec-banner">
          <strong>Spesifikasi Wajib Graphic Designer:</strong>
          <span>Format <code>.PNG</code> dengan kotak foto dilubangi (transparan 100%).</span>
          <span>Portrait / Strip: <code>1200 x 1800 px</code> (300 DPI).</span>
          <span>Landscape: <code>1800 x 1200 px</code> (300 DPI).</span>
          <span>Margin aman teks/logo: minimal <code>40 px</code> dari tepi kertas dan garis potong <code>x = 600</code>.</span>
        </div>

        <form className="custom-importer-grid" onSubmit={(e) => void handleSaveCustomFrame(e)}>
          <div className="custom-importer-form">
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="cf-name">Nama Bingkai</label>
                <input
                  id="cf-name"
                  type="text"
                  placeholder="Contoh: Natal Emas Desainer A"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="cf-category">Jenis Layout</label>
                <select
                  id="cf-category"
                  value={customCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as FrameCategory;
                    setCustomCategory(nextCat);
                    if (customImgObj) {
                      handleRedetectSlots(nextCat);
                    }
                  }}
                >
                  <option value="single">1 Foto Besar / Kolase Utuh</option>
                  <option value="strip">Strip Potong Tengah (2 Strip)</option>
                </select>
              </div>
              <div className="field-group is-full">
                <label htmlFor="cf-desc">Deskripsi Singkat (Opsional)</label>
                <input
                  id="cf-desc"
                  type="text"
                  placeholder="Contoh: Desain khusus Komisi Pemuda"
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                />
              </div>
            </div>

            <div className="custom-upload-row">
              <label className="btn btn-primary">
                <ImagePlusIcon />
                <span>{customPngDataUrl ? 'Ganti File PNG' : 'Pilih File PNG Transparan'}</span>
                <input
                  type="file"
                  accept="image/png"
                  className="sr-only"
                  onChange={(e) => void handleCustomPngUpload(e)}
                />
              </label>
              {customPngDataUrl && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRedetectSlots()}
                  >
                    <RetakeIcon />
                    <span>Deteksi Ulang Lubang</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleAddManualSlot}
                  >
                    <span>+ Tambah Slot</span>
                  </button>
                </>
              )}
            </div>

            {customSlots.length > 0 && (
              <div className="custom-slots-editor">
                <h3>Kotak Slot Foto ({customSlots.length})</h3>
                <div className="custom-slots-list">
                  {customSlots.map((slot, idx) => (
                    <div key={idx} className="custom-slot-row">
                      <span className="frame-num">#{idx + 1}</span>
                      <label>
                        X
                        <input
                          type="number"
                          value={slot.x}
                          onChange={(e) => handleUpdateSlotField(idx, 'x', Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Y
                        <input
                          type="number"
                          value={slot.y}
                          onChange={(e) => handleUpdateSlotField(idx, 'y', Number(e.target.value))}
                        />
                      </label>
                      <label>
                        L
                        <input
                          type="number"
                          value={slot.w}
                          onChange={(e) => handleUpdateSlotField(idx, 'w', Number(e.target.value))}
                        />
                      </label>
                      <label>
                        T
                        <input
                          type="number"
                          value={slot.h}
                          onChange={(e) => handleUpdateSlotField(idx, 'h', Number(e.target.value))}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleRemoveSlot(idx)}
                        aria-label={`Hapus slot ${idx + 1}`}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-accent btn-lg"
              disabled={isSavingCustom || !customPngDataUrl || customSlots.length === 0}
            >
              <SaveDiskIcon />
              <span>{isSavingCustom ? 'Menyimpan Bingkai...' : 'Simpan Bingkai Custom ke Studio'}</span>
            </button>
          </div>

          <div className="custom-importer-preview">
            {customPngDataUrl ? (
              <div
                className="custom-preview-stage"
                style={{ aspectRatio: `${customWidth} / ${customHeight}` }}
              >
                <img
                  src={customPngDataUrl}
                  alt="Pratinjau overlay bingkai custom"
                  className="custom-preview-img"
                />
                {customSlots.map((slot, idx) => (
                  <div
                    key={idx}
                    className="custom-slot-overlay"
                    style={{
                      left: `${(slot.x / customWidth) * 100}%`,
                      top: `${(slot.y / customHeight) * 100}%`,
                      width: `${(slot.w / customWidth) * 100}%`,
                      height: `${(slot.h / customHeight) * 100}%`,
                    }}
                  >
                    <span>Slot {idx + 1}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state-box">
                <ImagePlusIcon width={28} height={28} />
                <h3>Belum Ada File PNG Dipilih</h3>
                <p>
                  Unggah file PNG transparan buatan designer Anda untuk melihat pratinjau dan hasil deteksi lubang foto di sini.
                </p>
              </div>
            )}
          </div>
        </form>

        {customFrames.length > 0 && (
          <div className="custom-installed-block">
            <h3>Bingkai Custom Terpasang ({customFrames.length})</h3>
            <div className="custom-installed-grid">
              {customFrames.map((cf) => (
                <div key={cf.id} className="custom-installed-card">
                  <div className="custom-installed-thumb">
                    {cf.overlayUrl && (
                      <img src={cf.overlayUrl} alt={cf.name} width={90} height={110} />
                    )}
                  </div>
                  <div className="custom-installed-meta">
                    <strong>#{cf.number} {cf.name}</strong>
                    <span>{cf.layoutBadge}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleDeleteCustomFrame(cf.id, cf.name)}
                    >
                      <TrashIcon />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Printable Catalog Section */}
      <section className="panel catalog-section" aria-label="Katalog bingkai untuk meja tamu">
        <div className="section-head-row">
          <div>
            <h2>Katalog Fisik {allFrames.length} Bingkai (#1 s/d #{allFrames.length})</h2>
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
          {allFrames.map((frame) => (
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
