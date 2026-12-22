import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  AppState,
  FrameDefinition,
  LoadedLogos,
  OrderRecord,
  PhotoSlot,
  PhotoSourceMode,
  PhotoTransform,
  SessionPackageType,
  StripSlotMode,
  WatchFile,
} from '../types';
import { getAllFrames, getEffectiveSlotCount } from '../frames/definitions';
import { DEFAULT_PHOTO_TRANSFORM, renderHighResExport } from '../frames/renderer';
import {
  fetchWatchStatus,
  openSystemFolder,
  publishStudioStatus,
  saveSession,
  saveSessionRawPhoto,
  subscribeWatchEvents,
  updateOrderStatus,
  updateSettings,
  uploadSessionToDrive,
} from '../utils/api';
import { build4RPrintHtml, type PrintJob } from '../utils/print';
import { playCountdownBeep, playShutterClick } from '../utils/sound';
import { FrameCanvas } from './FrameCanvas';
import {
  AlertIcon,
  CameraIcon,
  CheckIcon,
  FlipIcon,
  FolderOpenIcon,
  FolderWatchIcon,
  PrinterIcon,
  QrIcon,
  QueueIcon,
  RetakeIcon,
  SaveDiskIcon,
  ScissorsIcon,
  SmartphoneIcon,
  TrashIcon,
  UploadIcon,
  VolumeIcon,
} from './Icons';

interface StudioViewProps {
  appState: AppState;
  logos: LoadedLogos;
  activeOrderId: string;
  onActiveOrderChange: (orderId: string) => void;
  incomingCameraPhotos: WatchFile[];
  onConsumeCameraPhoto: (fileName: string) => void;
  onStateUpdated: (next: AppState) => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenPrintPreview: (job: PrintJob) => void;
  onOpenQrModal: (sessionId: string) => void;
  onNavigateSettings: () => void;
}

function formatRupiahShort(amount: number): string {
  return `Rp${(amount || 0).toLocaleString('id-ID')}`;
}

type FrameFilter = 'all' | 'single' | 'strip';

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

async function fetchUrlAsDataUrl(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Gagal membaca file dari Watch Folder.');
  const blob = await resp.blob();
  return fileToDataUrl(blob);
}

export function StudioView({
  appState,
  logos,
  activeOrderId,
  onActiveOrderChange,
  incomingCameraPhotos,
  onConsumeCameraPhoto,
  onStateUpdated,
  onNotify,
  onOpenPrintPreview,
  onOpenQrModal,
  onNavigateSettings,
}: StudioViewProps) {
  const { settings, usedSheets, customFrames, orders } = appState;
  const remainingSheets = Math.max(0, settings.totalQuota - usedSheets);
  const [busyOrderId, setBusyOrderId] = useState<string>('');
  const [acceptRemoteCamera, setAcceptRemoteCamera] = useState<boolean>(true);
  const consumedWatchNamesRef = useRef<Set<string>>(new Set());
  const remoteQueueChainRef = useRef<Promise<void>>(Promise.resolve());

  const allFrames = useMemo(() => getAllFrames(customFrames), [customFrames]);

  const queuedOrders = useMemo(
    () => orders.filter((o) => o.status === 'queued').sort((a, b) => a.orderNumber - b.orderNumber),
    [orders]
  );

  const activeOrder: OrderRecord | null = useMemo(() => {
    if (activeOrderId) {
      const matched = orders.find(
        (o) => o.id === activeOrderId && (o.status === 'in_progress' || o.status === 'queued')
      );
      if (matched) return matched;
    }
    return orders.find((o) => o.status === 'in_progress') || null;
  }, [activeOrderId, orders]);

  const [selectedFrameId, setSelectedFrameId] = useState<string>(allFrames[0].id);
  const [frameFilter, setFrameFilter] = useState<FrameFilter>('all');
  const [sourceMode, setSourceMode] = useState<PhotoSourceMode>('camera');
  const [stripMode, setStripMode] = useState<StripSlotMode>('independent');
  const [packageType, setPackageType] = useState<SessionPackageType>('print_only');

  const selectedFrame: FrameDefinition = useMemo(
    () => allFrames.find((f) => f.id === selectedFrameId) || allFrames[0],
    [allFrames, selectedFrameId]
  );

  const effectiveSlotCount = useMemo(
    () => getEffectiveSlotCount(selectedFrame, stripMode),
    [selectedFrame, stripMode]
  );

  const [slots, setSlots] = useState<Array<PhotoSlot | null>>(() =>
    Array.from({ length: allFrames[0].slotCount }, () => null)
  );
  const [activeSlotIndex, setActiveSlotIndex] = useState<number>(0);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string>('');
  const [mirrorCamera, setMirrorCamera] = useState<boolean>(true);
  const [timerSeconds, setTimerSeconds] = useState<0 | 3 | 5>(3);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [isSequenceRunning, setIsSequenceRunning] = useState<boolean>(false);
  const [flashActive, setFlashActive] = useState<boolean>(false);

  // Watch folder state
  const [watchConnected, setWatchConnected] = useState<boolean>(false);
  const [watchExists, setWatchExists] = useState<boolean>(true);
  const [watchFiles, setWatchFiles] = useState<WatchFile[]>([]);
  const [watchLoading, setWatchLoading] = useState<boolean>(false);
  const [watchError, setWatchError] = useState<string>('');

  // Upload drag & drop state
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Save / Print state
  const [isProcessingOutput, setIsProcessingOutput] = useState<boolean>(false);
  const [lastSavedSessionTag, setLastSavedSessionTag] = useState<string>('');
  const [lastSavedSessionId, setLastSavedSessionId] = useState<string>('');

  const sequenceAbortRef = useRef<boolean>(false);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const activeSlotRef = useRef(activeSlotIndex);
  activeSlotRef.current = activeSlotIndex;
  const frameRef = useRef(selectedFrame);
  frameRef.current = selectedFrame;
  const effectiveSlotCountRef = useRef(effectiveSlotCount);
  effectiveSlotCountRef.current = effectiveSlotCount;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  // Keep slots array synchronized when switching frame or strip mode (1 <-> 3 <-> 4 <-> 6 <-> 8)
  useEffect(() => {
    setSlots((prev) =>
      Array.from({ length: effectiveSlotCount }, (_, idx) => prev[idx] || null)
    );
    setActiveSlotIndex((prev) => Math.min(prev, Math.max(0, effectiveSlotCount - 1)));
  }, [effectiveSlotCount]);

  // Helper to place a photo into a slot and advance active slot
  const assignPhotoToSlot = useCallback(
    (slotIdx: number, dataUrl: string, sourceLabel: string) => {
      const totalSlots = effectiveSlotCountRef.current;
      setSlots((prev) => {
        const next = Array.from({ length: totalSlots }, (_, i) => prev[i] || null);
        next[slotIdx] = {
          id: `${Date.now()}-${slotIdx}`,
          dataUrl,
          sourceLabel,
        };
        const nextEmpty = next.findIndex((item) => item === null);
        if (nextEmpty !== -1) {
          setActiveSlotIndex(nextEmpty);
        } else {
          setActiveSlotIndex(Math.min(totalSlots - 1, slotIdx));
        }
        return next;
      });
      setLastSavedSessionTag('');
    },
    []
  );

  // Start / stop webcam stream
  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (requestedDeviceId?: string) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('error');
        setCameraError(
          'Browser tidak mendukung akses kamera langsung (MediaDevices tidak tersedia). Gunakan Watch Folder DSLR atau Upload Manual.'
        );
        return;
      }

      setCameraStatus('loading');
      setCameraError('');
      stopCameraStream();

      try {
        const videoConstraints: MediaTrackConstraints = {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        };
        if (requestedDeviceId) {
          videoConstraints.deviceId = { exact: requestedDeviceId };
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
        setDevices(videoDevices);

        const activeTrack = stream.getVideoTracks()[0];
        const trackDeviceId = activeTrack?.getSettings()?.deviceId || '';
        if (trackDeviceId) {
          setSelectedDeviceId(trackDeviceId);
        } else if (videoDevices[0]?.deviceId) {
          setSelectedDeviceId(videoDevices[0].deviceId);
        }

        setCameraStatus('ready');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setCameraStatus('error');
        if (/NotAllowedError|Permission/i.test(msg)) {
          setCameraError(
            'Izin kamera ditolak oleh browser. Klik ikon kamera di address bar untuk mengizinkan, atau pakai Watch Folder DSLR.'
          );
        } else if (/NotFoundError|DevicesNotFound/i.test(msg)) {
          setCameraError(
            'Tidak ada kamera/capture card USB terdeteksi. Hubungkan webcam/capture card lalu klik Coba Lagi, atau pakai Watch Folder DSLR.'
          );
        } else {
          setCameraError(`Kamera gagal dijalankan: ${msg}`);
        }
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (sourceMode === 'camera') {
      void startCamera(selectedDeviceId || undefined);
    } else {
      stopCameraStream();
      setCameraStatus('idle');
    }
    return () => {
      stopCameraStream();
    };
  }, [sourceMode, selectedDeviceId, startCamera, stopCameraStream]);

  // Watch folder polling & SSE
  const refreshWatchFolder = useCallback(async () => {
    setWatchLoading(true);
    setWatchError('');
    try {
      const status = await fetchWatchStatus();
      setWatchExists(status.exists);
      setWatchFiles(status.files);
    } catch (err) {
      setWatchError(err instanceof Error ? err.message : 'Gagal membaca Watch Folder.');
    } finally {
      setWatchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sourceMode !== 'watch') {
      setWatchConnected(false);
      return;
    }

    void refreshWatchFolder();

    const unsubscribe = subscribeWatchEvents({
      onConnected: () => {
        setWatchConnected(true);
      },
      onReset: () => {
        void refreshWatchFolder();
      },
      onError: () => {
        setWatchConnected(false);
      },
      onNewPhoto: (file) => {
        setWatchFiles((prev) => [file, ...prev.filter((item) => item.name !== file.name)]);
        if (consumedWatchNamesRef.current.has(file.name)) {
          return;
        }
        if (settingsRef.current.watchAutoInsert) {
          consumedWatchNamesRef.current.add(file.name);
          void fetchUrlAsDataUrl(file.url)
            .then((dataUrl) => {
              assignPhotoToSlot(activeSlotRef.current, dataUrl, `DSLR: ${file.name}`);
              onNotify('info', `Foto baru dari Watch Folder dimasukkan ke Slot ${activeSlotRef.current + 1}: ${file.name}`);
            })
            .catch(() => {
              onNotify('error', `Gagal membaca foto baru: ${file.name}`);
            });
        }
      },
    });

    return () => {
      unsubscribe();
    };
  }, [sourceMode, refreshWatchFolder, assignPhotoToSlot, onNotify]);

  // Capture current video frame immediately
  const captureVideoSnapshot = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    if (mirrorCamera) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.94);
  }, [mirrorCamera]);

  const runCountdownAndCapture = useCallback(
    async (slotIndex: number) => {
      if (cameraStatus !== 'ready') {
        onNotify('error', 'Kamera belum siap. Periksa perangkat atau beralih ke Watch Folder / Upload.');
        return false;
      }

      if (timerSeconds > 0) {
        for (let t: number = timerSeconds; t >= 1; t -= 1) {
          if (sequenceAbortRef.current) {
            setCountdownValue(null);
            return false;
          }
          setCountdownValue(t);
          if (soundEnabled) {
            playCountdownBeep(t === 1);
          }
          await new Promise((r) => setTimeout(r, 950));
        }
      }

      setCountdownValue(null);
      if (sequenceAbortRef.current) return false;

      const snapshot = captureVideoSnapshot();
      if (!snapshot) {
        onNotify('error', 'Gagal mengambil gambar dari kamera.');
        return false;
      }

      if (soundEnabled) {
        playShutterClick();
      }
      setFlashActive(true);
      setTimeout(() => setFlashActive(false), 180);

      assignPhotoToSlot(slotIndex, snapshot, 'Kamera Live');
      return true;
    },
    [cameraStatus, timerSeconds, soundEnabled, captureVideoSnapshot, assignPhotoToSlot, onNotify]
  );

  const handleCaptureSingle = useCallback(async () => {
    if (isSequenceRunning || countdownValue !== null) return;
    sequenceAbortRef.current = false;
    setIsSequenceRunning(true);
    try {
      await runCountdownAndCapture(activeSlotIndex);
    } finally {
      setIsSequenceRunning(false);
    }
  }, [isSequenceRunning, countdownValue, runCountdownAndCapture, activeSlotIndex]);

  const handleCaptureSequence = useCallback(async () => {
    if (isSequenceRunning || countdownValue !== null) return;
    sequenceAbortRef.current = false;
    setIsSequenceRunning(true);
    try {
      const startSlot = slots.every((s) => s !== null) ? 0 : activeSlotIndex;
      for (let i = startSlot; i < effectiveSlotCount; i += 1) {
        if (sequenceAbortRef.current) break;
        setActiveSlotIndex(i);
        const ok = await runCountdownAndCapture(i);
        if (!ok) break;
        if (i < effectiveSlotCount - 1) {
          await new Promise((r) => setTimeout(r, 650));
        }
      }
    } finally {
      setIsSequenceRunning(false);
      setCountdownValue(null);
    }
  }, [isSequenceRunning, countdownValue, slots, activeSlotIndex, effectiveSlotCount, runCountdownAndCapture]);

  const handleCancelSequence = () => {
    sequenceAbortRef.current = true;
    setCountdownValue(null);
    setIsSequenceRunning(false);
  };

  // Sync active Studio session status to /kamera iPhone screen
  useEffect(() => {
    const filledSlots = Array.from({ length: effectiveSlotCount }, (_, idx) => Boolean(slots[idx]));
    const filledCount = filledSlots.filter(Boolean).length;
    const timer = setTimeout(() => {
      void publishStudioStatus({
        frameId: selectedFrame.id,
        frameNumber: selectedFrame.number,
        frameName: selectedFrame.name,
        frameCategory: selectedFrame.category,
        frameOrientation: selectedFrame.orientation,
        totalSlots: effectiveSlotCount,
        filledCount,
        activeSlotIndex,
        filledSlots,
        orderCode: activeOrder?.orderCode || '',
        customerName: activeOrder?.customerName || '',
        packageType,
        acceptRemoteCamera,
      }).catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [
    selectedFrame,
    effectiveSlotCount,
    slots,
    activeSlotIndex,
    activeOrder,
    packageType,
    acceptRemoteCamera,
  ]);

  // Process incoming photos pushed from iPhone /kamera or iOS Shortcuts in FIFO order
  useEffect(() => {
    if (!acceptRemoteCamera || incomingCameraPhotos.length === 0) return;

    for (const file of incomingCameraPhotos) {
      if (consumedWatchNamesRef.current.has(file.name)) {
        onConsumeCameraPhoto(file.name);
        continue;
      }
      consumedWatchNamesRef.current.add(file.name);
      remoteQueueChainRef.current = remoteQueueChainRef.current.then(async () => {
        try {
          const dataUrl = await fetchUrlAsDataUrl(file.url);
          const targetSlot = activeSlotRef.current;
          assignPhotoToSlot(targetSlot, dataUrl, `${file.source || 'iPhone'}: ${file.name}`);
          setWatchFiles((prev) => [file, ...prev.filter((item) => item.name !== file.name)]);
          if (soundEnabled) {
            playShutterClick();
          }
          onNotify(
            'success',
            `Foto dari ${file.source || 'HP Kamera'} masuk ke Slot ${targetSlot + 1}.`
          );
        } catch {
          onNotify('error', `Gagal memuat foto dari HP Kamera: ${file.name}`);
        } finally {
          onConsumeCameraPhoto(file.name);
        }
      });
    }
  }, [
    acceptRemoteCamera,
    incomingCameraPhotos,
    assignPhotoToSlot,
    onConsumeCameraPhoto,
    onNotify,
    soundEnabled,
  ]);

  // Handle manual upload files
  const handleUploadedFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      onNotify('error', 'Pilih file gambar (.jpg, .png, atau .webp).');
      return;
    }

    try {
      let targetIdx = activeSlotIndex;
      let addedCount = 0;
      for (const file of files) {
        if (targetIdx >= effectiveSlotCount) break;
        const dataUrl = await fileToDataUrl(file);
        assignPhotoToSlot(targetIdx, dataUrl, `Upload: ${file.name}`);
        targetIdx += 1;
        addedCount += 1;
      }
      onNotify('success', `${addedCount} foto berhasil dimasukkan ke bingkai.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca file upload.');
    }
  };

  // Handle Watch file click
  const handleSelectWatchFile = async (file: WatchFile) => {
    try {
      const dataUrl = await fetchUrlAsDataUrl(file.url);
      assignPhotoToSlot(activeSlotIndex, dataUrl, `DSLR: ${file.name}`);
      onNotify('success', `${file.name} dimasukkan ke Slot ${activeSlotIndex + 1}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat foto Watch Folder.');
    }
  };

  const handleClearSlot = (index: number) => {
    setSlots((prev) => {
      const next = [...prev];
      next[index] = null;
      return next;
    });
    setActiveSlotIndex(index);
    setLastSavedSessionTag('');
  };

  const handleUpdateSlotTransform = useCallback(
    (slotIndex: number, updater: (prev: PhotoTransform) => PhotoTransform) => {
      setSlots((prev) => {
        const target = prev[slotIndex];
        if (!target) return prev;
        const next = [...prev];
        next[slotIndex] = {
          ...target,
          transform: updater(target.transform || DEFAULT_PHOTO_TRANSFORM),
        };
        return next;
      });
    },
    []
  );

  const handleResetSlotTransform = (slotIndex: number) => {
    handleUpdateSlotTransform(slotIndex, () => ({ ...DEFAULT_PHOTO_TRANSFORM }));
  };

  const handleResetSession = () => {
    sequenceAbortRef.current = true;
    setSlots(Array.from({ length: effectiveSlotCount }, () => null));
    setActiveSlotIndex(0);
    setLastSavedSessionTag('');
  };

  const filledCount = slots.filter(Boolean).length;
  const isReadyToOutput = filledCount === effectiveSlotCount;

  const handleSaveOrPrint = async (withPrint: boolean) => {
    if (!isReadyToOutput || isProcessingOutput) return;
    if (withPrint && remainingSheets <= 0) {
      onNotify(
        'error',
        'Kuota cetak 4R sudah habis (0 lembar tersisa). Gunakan Simpan Tanpa Cetak atau sesuaikan kuota di Riwayat & Kuota.'
      );
      return;
    }

    setIsProcessingOutput(true);
    try {
      const { savedDataUrl, printDataUrl, printOrientation } = await renderHighResExport(
        selectedFrame,
        slots,
        settings,
        logos,
        {
          rotateLandscapeFor4RPortrait: settings.autoRotateLandscapeForPrint,
          scale: 1,
          stripMode,
        }
      );

      const rawPhotos = slots
        .map((s) => s?.dataUrl || '')
        .filter((url) => url.startsWith('data:image/'));

      const result = await saveSession({
        framedDataUrl: savedDataUrl,
        rawPhotos: [],
        frameId: selectedFrame.id,
        frameNumber: selectedFrame.number,
        frameName: selectedFrame.name,
        frameCategory: selectedFrame.category,
        sourceMode,
        countAsPrint: false,
        sheetsUsed: 0,
        packageType,
        ...(activeOrder
          ? {
              orderId: activeOrder.id,
              orderCode: activeOrder.orderCode,
              customerName: activeOrder.customerName,
              paymentMethod: activeOrder.paymentMethod,
            }
          : {}),
      });

      let latestState = result.state;
      for (let idx = 0; idx < rawPhotos.length; idx += 1) {
        try {
          latestState = await saveSessionRawPhoto(result.session.id, idx + 1, rawPhotos[idx]);
        } catch {
          // Continue saving remaining raw photos without blocking print preview
        }
      }

      onStateUpdated(latestState);
      const tag = `Sesi #${result.session.sessionNumber}`;
      setLastSavedSessionTag(
        activeOrder ? `${tag} (${activeOrder.orderCode} - ${activeOrder.customerName})` : tag
      );
      setLastSavedSessionId(result.session.id);
      if (activeOrder) {
        onActiveOrderChange('');
      }

      if (withPrint) {
        onOpenPrintPreview({
          kind: '4r',
          title: `Pratinjau Cetak ${tag}`,
          subtitle: `Bingkai #${selectedFrame.number} ${selectedFrame.name} (${selectedFrame.layoutBadge})`,
          html: build4RPrintHtml(printDataUrl, printOrientation),
          previewImageUrl: printDataUrl,
          orientation: printOrientation,
          fileName: result.session.framedFileName,
          sessionId: result.session.id,
          isStrip: selectedFrame.category === 'strip',
        });
      } else if (packageType === 'print_softfile') {
        onNotify(
          'info',
          `${tag} disimpan. QR akan dikirim ke HP Pelayan (/kasir) setelah upload Google Drive selesai.`
        );
      } else {
        onNotify('success', `${tag} disimpan sebagai softcopy 300 DPI tanpa mengurangi kuota cetak.`);
      }

      if (packageType === 'print_softfile') {
        if (settings.googleDriveScriptUrl) {
          onNotify('info', `Mengunggah softfile ${tag} ke Google Drive di latar belakang...`);
          void (async () => {
            try {
              const uploaded = await uploadSessionToDrive(result.session.id);
              onStateUpdated(uploaded.state);
              onNotify(
                'success',
                `Softfile ${tag} selesai diunggah. QR otomatis dikirim ke HP Pelayan (/kasir).`
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Gagal upload ke Google Drive.';
              onNotify('error', `Upload Drive ${tag} gagal: ${msg}`);
            }
          })();
        } else {
          onNotify(
            'info',
            `URL Google Apps Script belum dipasang. Atur di Pengaturan atau gunakan tombol QR cadangan di Riwayat & Kuota.`
          );
        }
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan sesi foto.');
    } finally {
      setIsProcessingOutput(false);
    }
  };

  // Operator keyboard shortcuts: 1-9 & 0 for frames #1-#10, Space to capture
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (event.key >= '0' && event.key <= '9') {
        const matched = allFrames.find((f) => f.shortcutKey === event.key);
        if (matched) {
          event.preventDefault();
          setSelectedFrameId(matched.id);
        }
        return;
      }

      if (event.code === 'Space' && sourceMode === 'camera') {
        event.preventDefault();
        if (!isSequenceRunning && countdownValue === null) {
          void handleCaptureSingle();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allFrames, sourceMode, isSequenceRunning, countdownValue, handleCaptureSingle]);

  const filteredFrames = useMemo(() => {
    if (frameFilter === 'all') return allFrames;
    return allFrames.filter((f) => f.category === frameFilter);
  }, [allFrames, frameFilter]);
  const singleFrameCount = useMemo(
    () => allFrames.filter((f) => f.category === 'single').length,
    [allFrames]
  );
  const stripFrameCount = useMemo(
    () => allFrames.filter((f) => f.category === 'strip').length,
    [allFrames]
  );

  const handleStartQueueOrder = async (order: OrderRecord) => {
    setBusyOrderId(order.id);
    try {
      const res = await updateOrderStatus(order.id, { status: 'in_progress' });
      onStateUpdated(res.state);
      onActiveOrderChange(order.id);
      const matchedFrame = allFrames.find((f) => f.id === order.frameId);
      if (matchedFrame) {
        setSelectedFrameId(matchedFrame.id);
      }
      setPackageType(order.packageType);
      setSlots(Array.from({ length: matchedFrame ? getEffectiveSlotCount(matchedFrame, stripMode) : effectiveSlotCount }, () => null));
      setActiveSlotIndex(0);
      setLastSavedSessionTag('');
      onNotify(
        'success',
        `Memproses ${order.orderCode} (${order.customerName}) dengan Bingkai #${order.frameNumber}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengambil antrean.');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleReleaseActiveOrder = async () => {
    if (!activeOrder) return;
    setBusyOrderId(activeOrder.id);
    try {
      const res = await updateOrderStatus(activeOrder.id, { status: 'queued' });
      onStateUpdated(res.state);
      onActiveOrderChange('');
      onNotify('info', `${activeOrder.orderCode} dikembalikan ke daftar antrean.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengembalikan antrean.');
    } finally {
      setBusyOrderId('');
    }
  };

  const emptyDemoSlots = useMemo(() => [] as Array<PhotoSlot | null>, []);

  return (
    <div className="studio-layout">
      {/* Left/Center Primary Operator Workspace */}
      <section className="studio-stage" aria-label="Area kerja pengambilan foto">
        {/* Real-Time Queue Bar from /kasir */}
        <div className="queue-bar-panel" aria-label="Antrean pelanggan dari operator pelayan">
          {activeOrder && (
            <div className="queue-active-banner" role="status">
              <div className="queue-active-info">
                <span className="kasir-code-pill is-dark">{activeOrder.orderCode}</span>
                <div>
                  <strong>Sedang Melayani: {activeOrder.customerName}</strong>
                  <span>
                    Bingkai #{activeOrder.frameNumber} {activeOrder.frameName} |{' '}
                    {activeOrder.packageType === 'print_softfile' ? '+ Softfile QR' : 'Cetak Saja'} |{' '}
                    {activeOrder.paymentMethod === 'qris' ? 'QRIS' : 'Cash'}
                    {activeOrder.customerNote ? ` | ${activeOrder.customerNote}` : ''}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyOrderId === activeOrder.id}
                onClick={() => void handleReleaseActiveOrder()}
              >
                Kembalikan ke Antrean
              </button>
            </div>
          )}

          {queuedOrders.length > 0 ? (
            <div className="queue-list-block">
              <div className="queue-list-head">
                <span className="queue-head-title">
                  <QueueIcon width={16} height={16} />
                  <strong>Antrean Kasir Menunggu ({queuedOrders.length})</strong>
                </span>
                <div className="queue-strip-actions">
                  <button
                    type="button"
                    className={`studio-remote-toggle ${acceptRemoteCamera ? 'is-active' : ''}`}
                    onClick={() => setAcceptRemoteCamera((v) => !v)}
                    aria-pressed={acceptRemoteCamera}
                  >
                    <span
                      className={`status-dot ${acceptRemoteCamera ? 'is-online' : 'is-offline'}`}
                      aria-hidden="true"
                    />
                    <span>Terima Foto HP: {acceptRemoteCamera ? 'Aktif' : 'Jeda'}</span>
                  </button>
                  <span className="panel-subtitle">Klik Proses di Studio untuk memuat otomatis.</span>
                </div>
              </div>
              <div className="queue-cards-row">
                {queuedOrders.map((order, idx) => (
                  <div key={order.id} className="queue-card">
                    <div className="queue-card-top">
                      <span className="kasir-code-pill">{order.orderCode}</span>
                      <span className={`pay-chip is-${order.paymentMethod}`}>
                        {order.paymentMethod === 'qris' ? 'QRIS' : 'Cash'}
                      </span>
                    </div>
                    <strong className="queue-customer">{order.customerName}</strong>
                    <span className="queue-meta">
                      #{order.frameNumber} {order.frameName}
                    </span>
                    <span className="queue-meta">
                      {order.packageType === 'print_softfile' ? '+ Softfile QR' : 'Cetak Saja'} | Posisi #{idx + 1}
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyOrderId === order.id}
                      onClick={() => void handleStartQueueOrder(order)}
                    >
                      {busyOrderId === order.id ? 'Memuat...' : 'Proses di Studio'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : !activeOrder ? (
            <div className="queue-empty-strip">
              <span>
                <QueueIcon width={16} height={16} />
                <strong>Antrean Kasir:</strong> 0 menunggu
              </span>
              <div className="queue-strip-actions">
                <button
                  type="button"
                  className={`studio-remote-toggle ${acceptRemoteCamera ? 'is-active' : ''}`}
                  onClick={() => setAcceptRemoteCamera((v) => !v)}
                  aria-pressed={acceptRemoteCamera}
                  title="Terima foto otomatis dari iPhone /kamera atau iOS Shortcuts"
                >
                  <span
                    className={`status-dot ${acceptRemoteCamera ? 'is-online' : 'is-offline'}`}
                    aria-hidden="true"
                  />
                  <span>Terima Foto HP: {acceptRemoteCamera ? 'Aktif' : 'Jeda'}</span>
                </button>
                <button type="button" className="queue-link-btn" onClick={onNavigateSettings}>
                  <SmartphoneIcon width={15} height={15} />
                  <span>Atur HP Pelayan &amp; Kamera</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Source Mode & Quick Capture Controls */}
        <div className="studio-toolbar">
          <div className="source-tabs" role="tablist" aria-label="Pilih sumber foto">
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'camera'}
              className={`source-tab ${sourceMode === 'camera' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('camera')}
            >
              <CameraIcon />
              <span>Kamera Live</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'watch'}
              className={`source-tab ${sourceMode === 'watch' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('watch')}
            >
              <FolderWatchIcon />
              <span>Watch Folder DSLR</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'upload'}
              className={`source-tab ${sourceMode === 'upload' ? 'is-active' : ''}`}
              onClick={() => setSourceMode('upload')}
            >
              <UploadIcon />
              <span>Upload Manual</span>
            </button>
          </div>

          {sourceMode === 'camera' && (
            <div className="camera-quick-controls">
              <div className="control-inline">
                <label htmlFor="camera-device-select" className="sr-only">
                  Pilih perangkat kamera
                </label>
                <select
                  id="camera-device-select"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={devices.length === 0}
                  aria-label="Pilih kamera"
                >
                  {devices.length === 0 ? (
                    <option value="">Kamera standar</option>
                  ) : (
                    devices.map((dev, idx) => (
                      <option key={dev.deviceId || idx} value={dev.deviceId}>
                        {dev.label || `Kamera ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="timer-group" role="group" aria-label="Hitung mundur jepret">
                {([0, 3, 5] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`chip-btn ${timerSeconds === sec ? 'is-active' : ''}`}
                    onClick={() => setTimerSeconds(sec)}
                  >
                    {sec === 0 ? 'Instan' : `${sec} dtk`}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`icon-toggle-btn ${mirrorCamera ? 'is-active' : ''}`}
                onClick={() => setMirrorCamera((v) => !v)}
                aria-pressed={mirrorCamera}
                title="Balik cermin pratinjau kamera"
              >
                <FlipIcon />
                <span>Cermin</span>
              </button>

              <button
                type="button"
                className={`icon-toggle-btn ${soundEnabled ? 'is-active' : ''}`}
                onClick={() => setSoundEnabled((v) => !v)}
                aria-pressed={soundEnabled}
                title="Aktifkan suara beep hitung mundur"
              >
                <VolumeIcon />
                <span>Suara</span>
              </button>
            </div>
          )}
        </div>

        {/* Dual Viewport: Active Input + Live 4R Frame Result */}
        <div className="stage-grid">
          {/* Input Panel */}
          <div className="panel input-panel">
            <div className="panel-header">
              <h2>
                {sourceMode === 'camera' && 'Pratinjau Kamera Live'}
                {sourceMode === 'watch' && 'Watch Folder Kamera DSLR'}
                {sourceMode === 'upload' && 'Unggah Foto dari Laptop'}
              </h2>
              <span className="slot-target-indicator">
                Target: <strong>Foto {activeSlotIndex + 1}</strong> dari {effectiveSlotCount}
              </span>
            </div>

            {sourceMode === 'camera' && (
              <div className="camera-viewport">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`camera-video ${mirrorCamera ? 'is-mirrored' : ''}`}
                />
                {cameraStatus === 'loading' && (
                  <div className="viewport-overlay state-overlay">
                    <p>Menghubungkan ke kamera...</p>
                  </div>
                )}
                {cameraStatus === 'error' && (
                  <div className="viewport-overlay state-overlay is-error" role="alert">
                    <AlertIcon />
                    <h3>Kamera Belum Siap</h3>
                    <p>{cameraError}</p>
                    <div className="overlay-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void startCamera(selectedDeviceId || undefined)}
                      >
                        <RetakeIcon />
                        <span>Coba Lagi</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setSourceMode('watch')}
                      >
                        Beralih ke Watch Folder
                      </button>
                    </div>
                  </div>
                )}
                {countdownValue !== null && (
                  <div className="countdown-overlay" aria-live="assertive">
                    <span className="countdown-number">{countdownValue}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleCancelSequence}
                    >
                      Batalkan
                    </button>
                  </div>
                )}
                {flashActive && <div className="shutter-flash" aria-hidden="true" />}
              </div>
            )}

            {sourceMode === 'watch' && (
              <div className="watch-panel">
                <div className="watch-status-bar">
                  <div className="watch-status-info">
                    <span
                      className={`status-dot ${watchConnected ? 'is-online' : 'is-offline'}`}
                      aria-hidden="true"
                    />
                    <span>
                      {watchConnected ? 'Pemantauan aktif' : 'Menghubungkan pemantauan'}
                    </span>
                    <code className="path-code" title={settings.watchFolderPath}>
                      {settings.watchFolderPath}
                    </code>
                  </div>
                  <div className="watch-actions">
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={settings.watchAutoInsert}
                        onChange={(e) => {
                          void updateSettings({ watchAutoInsert: e.target.checked }).then(onStateUpdated);
                        }}
                      />
                      <span>Auto-isi slot aktif</span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void refreshWatchFolder()}
                    >
                      Segarkan
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void openSystemFolder('watch')}
                    >
                      <FolderOpenIcon />
                      <span>Buka Folder</span>
                    </button>
                  </div>
                </div>

                {watchError && (
                  <div className="inline-alert is-error" role="alert">
                    <AlertIcon />
                    <span>{watchError}</span>
                  </div>
                )}

                {!watchExists ? (
                  <div className="empty-state-box">
                    <FolderWatchIcon />
                    <h3>Folder Watch Belum Ditemukan</h3>
                    <p>
                      Folder <code>{settings.watchFolderPath}</code> belum tersedia. Klik Buka Folder untuk membuatnya atau ubah lokasinya di menu Pengaturan.
                    </p>
                  </div>
                ) : watchLoading && watchFiles.length === 0 ? (
                  <div className="empty-state-box">
                    <p>Memeriksa foto di Watch Folder...</p>
                  </div>
                ) : watchFiles.length === 0 ? (
                  <div className="empty-state-box">
                    <FolderWatchIcon />
                    <h3>Menunggu Foto dari DSLR / Tether</h3>
                    <p>
                      Arahkan software tether (digiCamControl / EOS Utility) untuk menyimpan foto ke folder di atas. Foto terbaru akan otomatis muncul di sini.
                    </p>
                  </div>
                ) : (
                  <div className="watch-grid">
                    {watchFiles.slice(0, 12).map((wf) => (
                      <button
                        key={wf.name}
                        type="button"
                        className="watch-thumb-card"
                        onClick={() => void handleSelectWatchFile(wf)}
                        title={`Masukkan ${wf.name} ke Foto ${activeSlotIndex + 1}`}
                      >
                        <img src={wf.url} alt={wf.name} width={160} height={110} />
                        <span className="watch-thumb-name">{wf.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {sourceMode === 'upload' && (
              <div
                className={`upload-dropzone ${isDraggingOver ? 'is-dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(false);
                  void handleUploadedFiles(e.dataTransfer.files);
                }}
              >
                <UploadIcon width={32} height={32} />
                <h3>Tarik Foto ke Sini atau Pilih File</h3>
                <p>
                  Mendukung JPG, PNG, dan WebP. Anda bisa memilih beberapa foto sekaligus untuk mengisi kolase secara berurutan mulai dari <strong>Foto {activeSlotIndex + 1}</strong>.
                </p>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    void handleUploadedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => uploadInputRef.current?.click()}
                >
                  <UploadIcon />
                  <span>Pilih Foto dari Laptop</span>
                </button>
              </div>
            )}

            {/* Strip Mode Toggle (Independent 6/8 photos vs Duplicate 3/4 photos) */}
            {selectedFrame.category === 'strip' && (
              <div className="strip-mode-bar" role="group" aria-label="Mode slot foto kolase">
                <span className="strip-mode-label">Mode Strip:</span>
                <div className="strip-mode-buttons">
                  <button
                    type="button"
                    className={`chip-btn ${stripMode === 'independent' ? 'is-active' : ''}`}
                    onClick={() => setStripMode('independent')}
                    aria-pressed={stripMode === 'independent'}
                  >
                    Semua Slot Beda ({selectedFrame.slotCount * 2} Foto)
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${stripMode === 'duplicate' ? 'is-active' : ''}`}
                    onClick={() => setStripMode('duplicate')}
                    aria-pressed={stripMode === 'duplicate'}
                  >
                    Duplikat Kiri = Kanan ({selectedFrame.slotCount} Foto)
                  </button>
                </div>
              </div>
            )}

            {/* Slot Pills & Per-Slot Retake Bar */}
            <div className="slots-bar" aria-label="Pengaturan tiap slot foto">
              {Array.from({ length: effectiveSlotCount }, (_, idx) => {
                const slot = slots[idx];
                const isSelected = activeSlotIndex === idx;
                const slotLabel =
                  selectedFrame.category === 'strip' && stripMode === 'independent'
                    ? `${idx < selectedFrame.slotCount ? 'Kiri' : 'Kanan'} ${idx + 1}`
                    : `Foto ${idx + 1}`;
                return (
                  <div
                    key={idx}
                    className={`slot-pill ${isSelected ? 'is-active' : ''} ${slot ? 'is-filled' : ''}`}
                  >
                    <button
                      type="button"
                      className="slot-pill-select"
                      onClick={() => setActiveSlotIndex(idx)}
                    >
                      <span className="slot-index">{slotLabel}</span>
                      <span className="slot-state">
                        {slot ? 'Terisi' : 'Kosong'}
                      </span>
                    </button>
                    {slot && (
                      <button
                        type="button"
                        className="slot-pill-clear"
                        onClick={() => handleClearSlot(idx)}
                        aria-label={`Ulangi atau hapus ${slotLabel}`}
                        title={`Ulangi ${slotLabel}`}
                      >
                        <RetakeIcon />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live 4R Composition Preview Panel */}
          <div className="panel preview-panel">
            <div className="panel-header">
              <div>
                <h2>
                  Hasil 4R: #{selectedFrame.number} {selectedFrame.name}
                </h2>
                <p className="panel-subtitle">
                  {selectedFrame.category === 'strip'
                    ? stripMode === 'independent'
                      ? `2 Strip, ${effectiveSlotCount} Foto Berbeda (garis tengah pandu potong)`
                      : `2 Strip Identik, ${effectiveSlotCount} Foto Duplikat (garis tengah pandu potong)`
                    : selectedFrame.layoutBadge}
                </p>
              </div>
              {selectedFrame.category === 'strip' && (
                <span className="strip-indicator">
                  <ScissorsIcon />
                  <span>Potong Tengah</span>
                </span>
              )}
            </div>

            <div className={`canvas-stage is-${selectedFrame.orientation}`}>
              <FrameCanvas
                frame={selectedFrame}
                slots={slots}
                settings={settings}
                logos={logos}
                scale={0.48}
                stripMode={stripMode}
                highlightSlotIndex={slots[activeSlotIndex] ? activeSlotIndex : undefined}
                interactive
                onSelectSlot={setActiveSlotIndex}
                onUpdateSlotTransform={handleUpdateSlotTransform}
                className="live-frame-canvas"
                ariaLabel={`Hasil bingkai #${selectedFrame.number} ${selectedFrame.name}`}
              />
            </div>

            {slots[activeSlotIndex] && (() => {
              const activeTransform = slots[activeSlotIndex]?.transform || DEFAULT_PHOTO_TRANSFORM;
              const activeLabel =
                selectedFrame.category === 'strip' && stripMode === 'independent'
                  ? `${activeSlotIndex < selectedFrame.slotCount ? 'Kiri' : 'Kanan'} ${activeSlotIndex + 1}`
                  : `Foto ${activeSlotIndex + 1}`;
              return (
                <div className="crop-controls-panel" aria-label={`Atur posisi dan zoom ${activeLabel}`}>
                  <div className="crop-controls-head">
                    <div>
                      <strong>Atur Posisi &amp; Zoom ({activeLabel})</strong>
                      <p className="crop-hint">
                        Tarik foto langsung pada pratinjau atau putar scroll mouse untuk zoom.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleResetSlotTransform(activeSlotIndex)}
                    >
                      <RetakeIcon />
                      <span>Reset Posisi</span>
                    </button>
                  </div>

                  <div className="crop-sliders-grid">
                    <div className="crop-slider-row">
                      <label htmlFor="crop-zoom-range">
                        Zoom <strong>{Math.round(activeTransform.zoom * 100)}%</strong>
                      </label>
                      <div className="crop-zoom-bar">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            handleUpdateSlotTransform(activeSlotIndex, (prev) => ({
                              ...prev,
                              zoom: Math.max(1, Number((prev.zoom - 0.1).toFixed(2))),
                            }))
                          }
                          aria-label="Perkecil foto"
                        >
                          -
                        </button>
                        <input
                          id="crop-zoom-range"
                          type="range"
                          min={100}
                          max={300}
                          step={5}
                          value={Math.round(activeTransform.zoom * 100)}
                          onChange={(e) => {
                            const nextZoom = Math.max(1, Math.min(3, Number(e.target.value) / 100));
                            handleUpdateSlotTransform(activeSlotIndex, (prev) => ({
                              ...prev,
                              zoom: nextZoom,
                            }));
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            handleUpdateSlotTransform(activeSlotIndex, (prev) => ({
                              ...prev,
                              zoom: Math.min(3, Number((prev.zoom + 0.1).toFixed(2))),
                            }))
                          }
                          aria-label="Perbesar foto"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="crop-slider-row">
                      <label htmlFor="crop-offset-x">
                        Geser Kiri / Kanan <strong>{Math.round(activeTransform.offsetX * 100)}%</strong>
                      </label>
                      <input
                        id="crop-offset-x"
                        type="range"
                        min={-100}
                        max={100}
                        step={1}
                        value={Math.round(activeTransform.offsetX * 100)}
                        onChange={(e) => {
                          const nextX = Math.max(-1, Math.min(1, Number(e.target.value) / 100));
                          handleUpdateSlotTransform(activeSlotIndex, (prev) => ({
                            ...prev,
                            offsetX: nextX,
                          }));
                        }}
                      />
                    </div>

                    <div className="crop-slider-row">
                      <label htmlFor="crop-offset-y">
                        Geser Atas / Bawah <strong>{Math.round(activeTransform.offsetY * 100)}%</strong>
                      </label>
                      <input
                        id="crop-offset-y"
                        type="range"
                        min={-100}
                        max={100}
                        step={1}
                        value={Math.round(activeTransform.offsetY * 100)}
                        onChange={(e) => {
                          const nextY = Math.max(-1, Math.min(1, Number(e.target.value) / 100));
                          handleUpdateSlotTransform(activeSlotIndex, (prev) => ({
                            ...prev,
                            offsetY: nextY,
                          }));
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {lastSavedSessionTag && (
              <div className="inline-alert is-success" role="status">
                <CheckIcon />
                <span>{lastSavedSessionTag} tersimpan ke folder output/framed dan output/raw.</span>
                {lastSavedSessionId && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => onOpenQrModal(lastSavedSessionId)}
                  >
                    <QrIcon />
                    <span>QR Softfile</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Primary Action Footer */}
        <div className="action-bar">
          <div className="action-bar-group">
            {sourceMode === 'camera' && (
              <>
                <button
                  type="button"
                  className="btn btn-accent btn-lg"
                  disabled={cameraStatus !== 'ready' || isSequenceRunning}
                  onClick={() => void handleCaptureSingle()}
                >
                  <CameraIcon />
                  <span>
                    Ambil Foto {effectiveSlotCount > 1 ? `Slot ${activeSlotIndex + 1}` : ''} (Spasi)
                  </span>
                </button>
                {effectiveSlotCount > 1 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={cameraStatus !== 'ready' || isSequenceRunning}
                    onClick={() => void handleCaptureSequence()}
                  >
                    <span>Ambil Beruntun ({effectiveSlotCount} Foto)</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={filledCount === 0 || isSequenceRunning}
              onClick={handleResetSession}
            >
              <TrashIcon />
              <span>Sesi Baru (Reset)</span>
            </button>
          </div>

          <div className="action-bar-group">
            <div className="package-toggle" role="group" aria-label="Pilih paket foto">
              <button
                type="button"
                className={`chip-btn ${packageType === 'print_only' ? 'is-active' : ''}`}
                onClick={() => setPackageType('print_only')}
                aria-pressed={packageType === 'print_only'}
              >
                Cetak Saja ({formatRupiahShort(settings.pricePrintOnly)})
              </button>
              <button
                type="button"
                className={`chip-btn ${packageType === 'print_softfile' ? 'is-active' : ''}`}
                onClick={() => setPackageType('print_softfile')}
                aria-pressed={packageType === 'print_softfile'}
              >
                + Softfile QR ({formatRupiahShort(settings.priceWithSoftfile)})
              </button>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isReadyToOutput || isProcessingOutput}
              onClick={() => void handleSaveOrPrint(false)}
            >
              <SaveDiskIcon />
              <span>Simpan Tanpa Cetak</span>
            </button>
            <button
              type="button"
              className="btn btn-accent btn-lg"
              disabled={!isReadyToOutput || isProcessingOutput || remainingSheets <= 0}
              onClick={() => void handleSaveOrPrint(true)}
            >
              <PrinterIcon />
              <span>
                {isProcessingOutput
                  ? 'Memproses 300 DPI...'
                  : remainingSheets <= 0
                  ? 'Kuota Kertas Habis'
                  : packageType === 'print_softfile'
                  ? 'Cetak 4R + Buat QR'
                  : 'Cetak 4R & Simpan'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Right Rail: Built-in + Custom Frames Gallery */}
      <aside className="frame-rail" aria-label="Pilihan bingkai Natal">
        <div className="frame-rail-header">
          <div>
            <h2>Pilih Bingkai ({allFrames.length})</h2>
            <p className="panel-subtitle">
              Tekan tombol 1 sampai 0 untuk bingkai bawaan{customFrames.length > 0 ? ', scroll untuk custom' : ''}
            </p>
          </div>
        </div>

        <div className="filter-pills" role="tablist" aria-label="Filter kategori bingkai">
          <button
            type="button"
            role="tab"
            aria-selected={frameFilter === 'all'}
            className={`filter-pill ${frameFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setFrameFilter('all')}
          >
            Semua ({allFrames.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={frameFilter === 'single'}
            className={`filter-pill ${frameFilter === 'single' ? 'is-active' : ''}`}
            onClick={() => setFrameFilter('single')}
          >
            1 Foto Besar ({singleFrameCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={frameFilter === 'strip'}
            className={`filter-pill ${frameFilter === 'strip' ? 'is-active' : ''}`}
            onClick={() => setFrameFilter('strip')}
          >
            Potong Tengah ({stripFrameCount})
          </button>
        </div>

        <div className="frame-grid">
          {filteredFrames.map((frame) => {
            const isActive = frame.id === selectedFrame.id;
            return (
              <button
                key={frame.id}
                type="button"
                className={`frame-card ${isActive ? 'is-selected' : ''}`}
                onClick={() => setSelectedFrameId(frame.id)}
                aria-pressed={isActive}
              >
                <div className="frame-card-top">
                  <span className="frame-num">#{frame.number}</span>
                  <span className="frame-shortcut">Tombol {frame.shortcutKey}</span>
                </div>
                <div className={`frame-thumb-wrap is-${frame.orientation}`}>
                  <FrameCanvas
                    frame={frame}
                    slots={emptyDemoSlots}
                    settings={settings}
                    logos={logos}
                    scale={0.16}
                    className="frame-thumb-canvas"
                  />
                </div>
                <div className="frame-card-info">
                  <strong>{frame.name}</strong>
                  <span>{frame.layoutBadge}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
