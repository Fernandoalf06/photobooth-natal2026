import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  AppState,
  FrameDefinition,
  LoadedLogos,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  PhotoSlot,
  SessionPackageType,
} from '../types';
import { getAllFrames } from '../frames/definitions';
import { loadImage } from '../frames/renderer';
import {
  createOrder,
  deleteOrder,
  fetchAppState,
  subscribeOrderEvents,
  updateOrderStatus,
  verifyKasirPin,
} from '../utils/api';
import { FrameCanvas } from './FrameCanvas';
import {
  AlertIcon,
  CheckIcon,
  ChevronLeftIcon,
  LockIcon,
  QrIcon,
  QueueIcon,
  RetakeIcon,
  SmartphoneIcon,
  TrashIcon,
  WalletIcon,
} from './Icons';

type KasirTab = 'new' | 'queue' | 'recap';
type OrderStep = 1 | 2 | 3 | 4;
type FrameFilter = 'all' | 'single' | 'strip';

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function statusLabel(status: OrderStatus): string {
  switch (status) {
    case 'unpaid': return 'Belum Bayar';
    case 'queued': return 'Menunggu Foto';
    case 'in_progress': return 'Sedang Diproses';
    case 'completed': return 'Selesai';
    case 'cancelled': return 'Dibatalkan';
  }
}

const PIN_SESSION_KEY = 'kasir_pin_verified_v1';

export function KasirApp() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [logos, setLogos] = useState<LoadedLogos>({ churchImg: null, committeeImg: null });
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);

  // PIN gate state
  const [pinVerified, setPinVerified] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(PIN_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string>('');
  const [isCheckingPin, setIsCheckingPin] = useState<boolean>(false);

  // Navigation & New Order wizard
  const [activeTab, setActiveTab] = useState<KasirTab>('new');
  const [step, setStep] = useState<OrderStep>(1);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerNote, setCustomerNote] = useState<string>('');
  const [packageType, setPackageType] = useState<SessionPackageType>('print_only');
  const [frameFilter, setFrameFilter] = useState<FrameFilter>('all');
  const [selectedFrameId, setSelectedFrameId] = useState<string>('classic-red-gold');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('qris');
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const emptySlots = useMemo(() => [] as Array<PhotoSlot | null>, []);

  const notify = useCallback((kind: 'success' | 'error' | 'info', message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadState = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const next = await fetchAppState();
      setAppState(next);
    } catch (err) {
      if (!silent) {
        setLoadError(
          err instanceof Error ? err.message : 'Gagal terhubung ke laptop operator Photobooth.'
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState(false);
  }, [loadState]);

  // Real-time SSE sync with laptop server
  useEffect(() => {
    const unsubscribe = subscribeOrderEvents({
      onConnected: (orders) => {
        setSseConnected(true);
        setAppState((prev) => (prev ? { ...prev, orders } : prev));
      },
      onOrdersUpdated: (orders) => {
        setSseConnected(true);
        setAppState((prev) => (prev ? { ...prev, orders } : prev));
        setActiveOrder((prev) => {
          if (!prev) return null;
          return orders.find((o) => o.id === prev.id) || prev;
        });
      },
      onStateUpdated: () => {
        void loadState(true);
      },
      onError: () => {
        setSseConnected(false);
      },
    });
    return () => unsubscribe();
  }, [loadState]);

  // Preload logos for frame previews
  const churchLogoUrl = appState?.settings.churchLogoUrl || '';
  const committeeLogoUrl = appState?.settings.committeeLogoUrl || '';
  useEffect(() => {
    if (!churchLogoUrl && !committeeLogoUrl) return;
    let cancelled = false;
    Promise.all([
      churchLogoUrl ? loadImage(churchLogoUrl).catch(() => null) : Promise.resolve(null),
      committeeLogoUrl ? loadImage(committeeLogoUrl).catch(() => null) : Promise.resolve(null),
    ]).then(([churchImg, committeeImg]) => {
      if (!cancelled) setLogos({ churchImg, committeeImg });
    });
    return () => {
      cancelled = true;
    };
  }, [churchLogoUrl, committeeLogoUrl]);

  const allFrames = useMemo(
    () => getAllFrames(appState?.customFrames || []),
    [appState?.customFrames]
  );

  const selectedFrame: FrameDefinition = useMemo(
    () => allFrames.find((f) => f.id === selectedFrameId) || allFrames[0],
    [allFrames, selectedFrameId]
  );

  const filteredFrames = useMemo(() => {
    if (frameFilter === 'all') return allFrames;
    return allFrames.filter((f) => f.category === frameFilter);
  }, [allFrames, frameFilter]);

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.replace(/\D/g, '').slice(0, 4);
    if (cleaned.length !== 4) {
      setPinError('Masukkan 4 digit PIN.');
      return;
    }
    setIsCheckingPin(true);
    setPinError('');
    try {
      const res = await verifyKasirPin(cleaned);
      if (res.ok) {
        setPinVerified(true);
        try {
          sessionStorage.setItem(PIN_SESSION_KEY, '1');
        } catch {
          // ignore storage restrictions
        }
      } else {
        setPinError('PIN salah. Periksa PIN di Pengaturan laptop operator.');
      }
    } catch {
      setPinError('Gagal memverifikasi PIN. Periksa koneksi Wi-Fi.');
    } finally {
      setIsCheckingPin(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setCustomerName('');
    setCustomerNote('');
    setPackageType('print_only');
    setPaymentMethod('qris');
    setActiveOrder(null);
  };

  const handleStep1Next = (e: FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      notify('error', 'Isi nama pelanggan atau keluarga terlebih dahulu.');
      return;
    }
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateUnpaidOrder = async () => {
    if (!appState || isSubmitting) return;
    if (!customerName.trim()) {
      setStep(1);
      notify('error', 'Nama pelanggan wajib diisi.');
      return;
    }
    setIsSubmitting(true);
    try {
      if (activeOrder && activeOrder.status === 'unpaid') {
        await deleteOrder(activeOrder.id).catch(() => {});
      }
      const res = await createOrder({
        customerName: customerName.trim(),
        customerNote: customerNote.trim(),
        packageType,
        frameId: selectedFrame.id,
        frameNumber: selectedFrame.number,
        frameName: selectedFrame.name,
        frameCategory: selectedFrame.category,
        paymentMethod,
        markAsPaid: false,
      });
      setAppState(res.state);
      setActiveOrder(res.order);
      setStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!activeOrder || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await updateOrderStatus(activeOrder.id, {
        status: 'queued',
        paymentMethod,
      });
      setAppState(res.state);
      setActiveOrder(res.order);
      setStep(4);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify('success', `Order ${res.order.orderCode} masuk ke antrean Studio Laptop.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengonfirmasi pembayaran.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditDraftOrder = async () => {
    if (activeOrder && activeOrder.status === 'unpaid') {
      try {
        const next = await deleteOrder(activeOrder.id);
        setAppState(next);
      } catch {
        // Keep editing even if delete fails
      }
    }
    setActiveOrder(null);
    setStep(1);
  };

  const handleCancelOrder = async (orderId: string, returnToStart = false) => {
    setIsSubmitting(true);
    try {
      const res = await updateOrderStatus(orderId, { status: 'cancelled' });
      setAppState(res.state);
      notify('info', `Order ${res.order.orderCode} dibatalkan.`);
      if (returnToStart) {
        resetWizard();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal membatalkan order.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResumeOrderPayment = (order: OrderRecord) => {
    setActiveOrder(order);
    setCustomerName(order.customerName);
    setCustomerNote(order.customerNote || '');
    setPackageType(order.packageType);
    setSelectedFrameId(order.frameId);
    setPaymentMethod(order.paymentMethod);
    setActiveTab('new');
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="kasir-shell">
        <main className="kasir-state-screen" aria-busy="true">
          <div className="kasir-card kasir-state-card">
            <SmartphoneIcon width={28} height={28} />
            <h1>Membuka Halaman Pelayan...</h1>
            <p>Menghubungkan ke Studio Photobooth Natal 2026 di laptop operator.</p>
          </div>
        </main>
      </div>
    );
  }

  if (loadError || !appState) {
    return (
      <div className="kasir-shell">
        <main className="kasir-state-screen" role="alert">
          <div className="kasir-card kasir-state-card is-error">
            <AlertIcon width={28} height={28} />
            <h1>Belum Terhubung ke Laptop</h1>
            <p>{loadError || 'Pastikan HP/Tablet dan laptop berada pada Wi-Fi atau hotspot yang sama.'}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void loadState(false)}>
              <RetakeIcon />
              <span>Coba Hubungkan Lagi</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { settings, orders, usedSheets } = appState;
  const remainingSheets = Math.max(0, settings.totalQuota - usedSheets);

  if (settings.cashierPinEnabled && !pinVerified) {
    return (
      <div className="kasir-shell">
        <main className="kasir-state-screen">
          <form className="kasir-card kasir-pin-card" onSubmit={(e) => void handlePinSubmit(e)}>
            <div className="kasir-pin-icon">
              <LockIcon width={26} height={26} />
            </div>
            <h1>PIN Operator Pelayan</h1>
            <p>Masukkan 4 digit PIN yang diatur pada laptop operator untuk membuka halaman kasir.</p>
            <label htmlFor="kasir-pin-input" className="sr-only">PIN 4 digit</label>
            <input
              id="kasir-pin-input"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              placeholder="0000"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="kasir-pin-input"
              autoFocus
            />
            {pinError && (
              <div className="inline-alert is-error" role="alert">
                <AlertIcon />
                <span>{pinError}</span>
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-lg kasir-full-btn" disabled={isCheckingPin}>
              {isCheckingPin ? 'Memeriksa...' : 'Buka Halaman Pelayan'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  const currentPrice =
    packageType === 'print_softfile' ? settings.priceWithSoftfile : settings.pricePrintOnly;

  const activeQueueCount = orders.filter(
    (o) => o.status === 'queued' || o.status === 'in_progress'
  ).length;
  const queuedFifo = orders
    .filter((o) => o.status === 'queued')
    .sort((a, b) => a.orderNumber - b.orderNumber);

  const paidOrders = orders.filter(
    (o) => o.status === 'queued' || o.status === 'in_progress' || o.status === 'completed'
  );
  const qrisOrders = paidOrders.filter((o) => o.paymentMethod === 'qris');
  const cashOrders = paidOrders.filter((o) => o.paymentMethod === 'cash');
  const totalQris = qrisOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const totalCash = cashOrders.reduce((sum, o) => sum + (o.price || 0), 0);
  const totalPaidRevenue = totalQris + totalCash;
  const printOnlyCount = paidOrders.filter((o) => o.packageType !== 'print_softfile').length;
  const softfileCount = paidOrders.filter((o) => o.packageType === 'print_softfile').length;

  return (
    <div className="kasir-shell">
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
            <h1>Pelayan Photobooth</h1>
            <p className="kasir-connection">
              <span
                className={`status-dot ${sseConnected ? 'is-online' : 'is-offline'}`}
                aria-hidden="true"
              />
              <span>{sseConnected ? 'Terhubung ke Laptop' : 'Menyambung ulang...'}</span>
            </p>
          </div>
        </div>
        <div className={`kasir-quota-badge ${remainingSheets <= 10 ? 'is-low' : ''}`}>
          <span>Sisa 4R</span>
          <strong>{remainingSheets}</strong>
        </div>
      </header>

      <nav className="kasir-tabs" aria-label="Menu pelayan">
        <button
          type="button"
          className={`kasir-tab ${activeTab === 'new' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('new')}
          aria-current={activeTab === 'new' ? 'page' : undefined}
        >
          <SmartphoneIcon />
          <span>Order Baru</span>
        </button>
        <button
          type="button"
          className={`kasir-tab ${activeTab === 'queue' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('queue')}
          aria-current={activeTab === 'queue' ? 'page' : undefined}
        >
          <QueueIcon />
          <span>Antrean</span>
          {activeQueueCount > 0 && <span className="nav-count">{activeQueueCount}</span>}
        </button>
        <button
          type="button"
          className={`kasir-tab ${activeTab === 'recap' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('recap')}
          aria-current={activeTab === 'recap' ? 'page' : undefined}
        >
          <WalletIcon />
          <span>Rekap Kas</span>
        </button>
      </nav>

      <main className="kasir-main">
        {activeTab === 'new' && (
          <div className="kasir-wizard">
            {step <= 3 && (
              <div className="kasir-step-bar" aria-label="Tahapan order">
                <div className={`kasir-step-pill ${step === 1 ? 'is-active' : step > 1 ? 'is-done' : ''}`}>
                  <span>1</span> Data &amp; Paket
                </div>
                <div className={`kasir-step-pill ${step === 2 ? 'is-active' : step > 2 ? 'is-done' : ''}`}>
                  <span>2</span> Pilih Bingkai
                </div>
                <div className={`kasir-step-pill ${step === 3 ? 'is-active' : ''}`}>
                  <span>3</span> Bayar
                </div>
              </div>
            )}

            {step === 1 && (
              <form className="kasir-card" onSubmit={handleStep1Next}>
                <h2>Data Pelanggan &amp; Paket</h2>
                <p className="panel-subtitle">
                  Catat nama pelanggan lalu pilih paket foto yang diinginkan.
                </p>

                <div className="kasir-field-stack">
                  <div className="field-group">
                    <label htmlFor="kasir-customer-name">Nama Pelanggan / Keluarga</label>
                    <input
                      id="kasir-customer-name"
                      type="text"
                      placeholder="Contoh: Keluarga Budi"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      maxLength={60}
                      required
                      className="kasir-input"
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="kasir-customer-note">Catatan Singkat (Opsional)</label>
                    <input
                      id="kasir-customer-note"
                      type="text"
                      placeholder="Contoh: 5 orang, minta cetak cepat"
                      value={customerNote}
                      onChange={(e) => setCustomerNote(e.target.value)}
                      maxLength={120}
                      className="kasir-input"
                    />
                  </div>
                </div>

                <div className="kasir-section-label">Pilih Paket Foto</div>
                <div className="kasir-package-grid" role="radiogroup" aria-label="Paket foto">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={packageType === 'print_only'}
                    className={`kasir-package-card ${packageType === 'print_only' ? 'is-selected' : ''}`}
                    onClick={() => setPackageType('print_only')}
                  >
                    <span className="kasir-pkg-title">Cetak Saja 4R</span>
                    <strong className="kasir-pkg-price">{formatRupiah(settings.pricePrintOnly)}</strong>
                    <span className="kasir-pkg-desc">1 lembar cetak 4R Glossy sesuai bingkai pilihan.</span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={packageType === 'print_softfile'}
                    className={`kasir-package-card ${packageType === 'print_softfile' ? 'is-selected' : ''}`}
                    onClick={() => setPackageType('print_softfile')}
                  >
                    <span className="kasir-pkg-title">Cetak 4R + Softfile QR</span>
                    <strong className="kasir-pkg-price">{formatRupiah(settings.priceWithSoftfile)}</strong>
                    <span className="kasir-pkg-desc">Cetak fisik 4R plus download file asli &amp; hasil via QR Google Drive.</span>
                  </button>
                </div>

                <button type="submit" className="btn btn-primary btn-lg kasir-full-btn">
                  <span>Lanjut Pilih Bingkai</span>
                </button>
              </form>
            )}

            {step === 2 && (
              <div className="kasir-frame-step">
                <div className="kasir-card">
                  <h2>Pilih Bingkai Natal</h2>
                  <p className="panel-subtitle">
                    Tunjukkan layar ini agar <strong>{customerName || 'pelanggan'}</strong> dapat memilih bingkai favorit.
                  </p>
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
                      1 Foto Besar
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={frameFilter === 'strip'}
                      className={`filter-pill ${frameFilter === 'strip' ? 'is-active' : ''}`}
                      onClick={() => setFrameFilter('strip')}
                    >
                      Potong Tengah
                    </button>
                  </div>

                  <div className="kasir-frame-grid">
                    {filteredFrames.map((frame) => {
                      const isActive = frame.id === selectedFrame.id;
                      return (
                        <button
                          key={frame.id}
                          type="button"
                          className={`kasir-frame-card ${isActive ? 'is-selected' : ''}`}
                          onClick={() => setSelectedFrameId(frame.id)}
                          aria-pressed={isActive}
                        >
                          <div className="kasir-frame-top">
                            <span className="frame-num">#{frame.number}</span>
                            {isActive && (
                              <span className="kasir-selected-tag">
                                <CheckIcon width={14} height={14} />
                                <span>Dipilih</span>
                              </span>
                            )}
                          </div>
                          <div className={`kasir-frame-thumb is-${frame.orientation}`}>
                            <FrameCanvas
                              frame={frame}
                              slots={emptySlots}
                              settings={settings}
                              logos={logos}
                              scale={0.16}
                              className="frame-thumb-canvas"
                            />
                          </div>
                          <strong>{frame.name}</strong>
                          <span className="kasir-frame-badge">{frame.layoutBadge}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="kasir-sticky-footer">
                  <div className="kasir-sticky-summary">
                    <strong>#{selectedFrame.number} {selectedFrame.name}</strong>
                    <span>
                      {packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja'} |{' '}
                      <strong>{formatRupiah(currentPrice)}</strong>
                    </span>
                  </div>
                  <div className="kasir-sticky-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>
                      <ChevronLeftIcon />
                      <span>Kembali</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-accent btn-lg"
                      disabled={isSubmitting}
                      onClick={() => void handleCreateUnpaidOrder()}
                    >
                      {isSubmitting ? 'Menyiapkan...' : 'Lanjut Pembayaran'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {step === 3 && activeOrder && (
              <div className="kasir-card kasir-payment-card">
                <div className="kasir-order-summary-head">
                  <div>
                    <span className="kasir-code-pill">{activeOrder.orderCode}</span>
                    <h2>Pembayaran: {activeOrder.customerName}</h2>
                    <p className="panel-subtitle">
                      Bingkai #{activeOrder.frameNumber} {activeOrder.frameName} |{' '}
                      {activeOrder.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R'}
                    </p>
                  </div>
                  <div className="kasir-total-box">
                    <span>Total Bayar</span>
                    <strong>{formatRupiah(activeOrder.price)}</strong>
                  </div>
                </div>

                <div className="kasir-method-tabs" role="tablist" aria-label="Pilih metode pembayaran">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === 'qris'}
                    className={`kasir-method-tab ${paymentMethod === 'qris' ? 'is-active' : ''}`}
                    onClick={() => setPaymentMethod('qris')}
                  >
                    <QrIcon />
                    <span>QRIS</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === 'cash'}
                    className={`kasir-method-tab ${paymentMethod === 'cash' ? 'is-active' : ''}`}
                    onClick={() => setPaymentMethod('cash')}
                  >
                    <WalletIcon />
                    <span>Cash / Tunai</span>
                  </button>
                </div>

                {paymentMethod === 'qris' ? (
                  <div className="kasir-qris-stage">
                    {settings.qrisImageUrl ? (
                      <>
                        <div className="kasir-qris-frame">
                          <img
                            src={settings.qrisImageUrl}
                            alt="Kode QRIS Pembayaran"
                            className="kasir-qris-img"
                          />
                        </div>
                        <strong className="kasir-qris-label">
                          {settings.qrisAccountLabel || 'Panitia HBG 2026'}
                        </strong>
                        <p className="kasir-qris-hint">
                          Tunjukkan QRIS ini kepada pelanggan untuk scan dan transfer <strong>{formatRupiah(activeOrder.price)}</strong>. Pastikan pembayaran sudah masuk sebelum menekan konfirmasi.
                        </p>
                      </>
                    ) : (
                      <div className="empty-state-box">
                        <QrIcon width={32} height={32} />
                        <h3>Gambar QRIS Belum Diunggah</h3>
                        <p>
                          Minta operator laptop mengunggah gambar QRIS di tab Pengaturan &amp; Katalog bagian Akses Halaman Pelayan (/kasir), atau pilih metode Cash / Tunai.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="kasir-cash-stage">
                    <WalletIcon width={34} height={34} />
                    <h3>Pembayaran Tunai (Cash)</h3>
                    <p>Terima uang tunai sebesar:</p>
                    <strong className="kasir-cash-amount">{formatRupiah(activeOrder.price)}</strong>
                    <p className="panel-subtitle">
                      Setelah uang diterima, tekan tombol konfirmasi di bawah agar pesanan langsung masuk antrean laptop.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-confirm btn-lg kasir-full-btn"
                  disabled={isSubmitting}
                  onClick={() => void handleConfirmPaid()}
                >
                  <CheckIcon />
                  <span>
                    {isSubmitting
                      ? 'Mengirim ke Laptop...'
                      : `Konfirmasi Sudah Bayar (${paymentMethod === 'qris' ? 'QRIS' : 'Cash'})`}
                  </span>
                </button>

                <div className="kasir-secondary-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isSubmitting}
                    onClick={() => void handleEditDraftOrder()}
                  >
                    Ubah Pesanan
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isSubmitting}
                    onClick={() => void handleCancelOrder(activeOrder.id, true)}
                  >
                    <TrashIcon />
                    <span>Batalkan Order</span>
                  </button>
                </div>
              </div>
            )}

            {step === 4 && activeOrder && (
              <div className="kasir-card kasir-success-card" role="status">
                <div className="kasir-success-icon">
                  <CheckIcon width={32} height={32} />
                </div>
                <p className="kasir-success-eyebrow">Pembayaran Terkonfirmasi</p>
                <strong className="kasir-success-code">{activeOrder.orderCode}</strong>
                <h2>{activeOrder.customerName}</h2>
                <p className="panel-subtitle">
                  Bingkai #{activeOrder.frameNumber} {activeOrder.frameName} |{' '}
                  {activeOrder.packageType === 'print_softfile' ? 'Cetak + Softfile QR' : 'Cetak Saja 4R'} |{' '}
                  <strong>{activeOrder.paymentMethod === 'qris' ? 'QRIS' : 'Cash'} ({formatRupiah(activeOrder.price)})</strong>
                </p>
                <div className="inline-alert is-success">
                  <CheckIcon />
                  <span>Pesanan sudah masuk ke antrean Studio Laptop secara otomatis.</span>
                </div>
                <div className="kasir-success-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg kasir-full-btn"
                    onClick={resetWizard}
                  >
                    + Layani Pelanggan Berikutnya
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary kasir-full-btn"
                    onClick={() => {
                      resetWizard();
                      setActiveTab('queue');
                    }}
                  >
                    Lihat Daftar Antrean
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'queue' && (
          <div className="kasir-card">
            <div className="section-head-row">
              <div>
                <h2>Daftar Antrean &amp; Status ({orders.length})</h2>
                <p className="panel-subtitle">
                  Status diperbarui otomatis saat laptop memproses dan mencetak foto.
                </p>
              </div>
            </div>

            {orders.length === 0 ? (
              <div className="empty-state-box">
                <QueueIcon width={28} height={28} />
                <h3>Belum Ada Pesanan</h3>
                <p>Buat order pertama di tab Order Baru untuk mengirim pelanggan ke antrean laptop.</p>
              </div>
            ) : (
              <div className="kasir-order-list">
                {orders.map((order) => {
                  const queuePos =
                    order.status === 'queued'
                      ? queuedFifo.findIndex((q) => q.id === order.id) + 1
                      : 0;
                  return (
                    <article key={order.id} className={`kasir-order-item is-${order.status}`}>
                      <div className="kasir-order-top">
                        <div className="kasir-order-id">
                          <span className="kasir-code-pill">{order.orderCode}</span>
                          <strong>{order.customerName}</strong>
                        </div>
                        <span className={`order-status-badge is-${order.status}`}>
                          {queuePos > 0 ? `Antrean #${queuePos}` : statusLabel(order.status)}
                        </span>
                      </div>
                      <p className="kasir-order-meta">
                        Bingkai #{order.frameNumber}: {order.frameName} |{' '}
                        {order.packageType === 'print_softfile' ? '+ Softfile QR' : 'Cetak Saja'}
                      </p>
                      <p className="kasir-order-meta">
                        <strong>{order.paymentMethod === 'qris' ? 'QRIS' : 'Cash'}</strong> |{' '}
                        <strong>{formatRupiah(order.price)}</strong> | {formatTime(order.createdAt)}
                        {order.customerNote ? ` | ${order.customerNote}` : ''}
                      </p>
                      {(order.status === 'unpaid' || order.status === 'queued') && (
                        <div className="kasir-order-actions">
                          {order.status === 'unpaid' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleResumeOrderPayment(order)}
                            >
                              Lanjut Bayar
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isSubmitting}
                            onClick={() => void handleCancelOrder(order.id)}
                          >
                            Batalkan
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'recap' && (
          <div className="kasir-card">
            <h2>Rekap Pembayaran Kasir</h2>
            <p className="panel-subtitle">
              Dihitung otomatis dari {paidOrders.length} pesanan yang sudah dikonfirmasi lunas (QRIS dan Cash).
            </p>

            <div className="kasir-recap-grid">
              <div className="quota-stat is-highlight">
                <span className="quota-stat-label">Total Pemasukan Kasir</span>
                <strong className="quota-stat-number">{formatRupiah(totalPaidRevenue)}</strong>
                <span className="kasir-stat-sub">{paidOrders.length} transaksi lunas</span>
              </div>
              <div className="quota-stat">
                <span className="quota-stat-label">Total QRIS</span>
                <strong className="quota-stat-number">{formatRupiah(totalQris)}</strong>
                <span className="kasir-stat-sub">{qrisOrders.length} transaksi</span>
              </div>
              <div className="quota-stat">
                <span className="quota-stat-label">Total Cash / Tunai</span>
                <strong className="quota-stat-number">{formatRupiah(totalCash)}</strong>
                <span className="kasir-stat-sub">{cashOrders.length} transaksi</span>
              </div>
              <div className="quota-stat">
                <span className="quota-stat-label">Rincian Paket Lunas</span>
                <strong className="quota-stat-number">{printOnlyCount} / {softfileCount}</strong>
                <span className="kasir-stat-sub">Cetak Saja / + Softfile QR</span>
              </div>
            </div>
          </div>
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
