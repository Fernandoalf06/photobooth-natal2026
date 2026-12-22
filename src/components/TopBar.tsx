import type { AppSettings, AppTab } from '../types';
import { CameraIcon, HistoryIcon, SettingsIcon } from './Icons';

interface TopBarProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  settings: AppSettings;
  usedSheets: number;
  sessionCount: number;
  queuedOrderCount?: number;
}

export function TopBar({
  activeTab,
  onChangeTab,
  settings,
  usedSheets,
  sessionCount,
  queuedOrderCount = 0,
}: TopBarProps) {
  const remaining = Math.max(0, settings.totalQuota - usedSheets);
  const ratio = settings.totalQuota > 0 ? Math.min(100, Math.round((usedSheets / settings.totalQuota) * 100)) : 0;
  const quotaTone = remaining <= 10 ? 'critical' : remaining <= 20 ? 'warning' : 'normal';

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <div className="brand-logos">
          {settings.showChurchLogo && (
            <img
              src={settings.churchLogoUrl}
              alt="Logo GKOI Maranatha"
              width={42}
              height={42}
              fetchPriority="high"
              className="brand-logo"
            />
          )}
          {settings.showCommitteeLogo && (
            <img
              src={settings.committeeLogoUrl}
              alt="Logo Panitia HBG 2026"
              width={36}
              height={46}
              fetchPriority="high"
              className="brand-logo"
            />
          )}
        </div>
        <div className="brand-copy">
          <h1>Photobooth Natal 2026</h1>
          <p className="brand-subtitle">
            {settings.churchName} | &ldquo;{settings.themeTitle}&rdquo; ({settings.bibleVerse})
          </p>
        </div>
      </div>

      <nav className="topbar-nav" aria-label="Navigasi utama operator">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'studio' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('studio')}
          aria-current={activeTab === 'studio' ? 'page' : undefined}
        >
          <CameraIcon />
          <span>Studio Foto</span>
          {queuedOrderCount > 0 && (
            <span className="nav-count is-alert" title={`${queuedOrderCount} pelanggan menunggu di antrean`}>
              {queuedOrderCount}
            </span>
          )}
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'history' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('history')}
          aria-current={activeTab === 'history' ? 'page' : undefined}
        >
          <HistoryIcon />
          <span>Riwayat &amp; Kuota</span>
          {sessionCount > 0 && <span className="nav-count">{sessionCount}</span>}
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'settings' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('settings')}
          aria-current={activeTab === 'settings' ? 'page' : undefined}
        >
          <SettingsIcon />
          <span>Pengaturan &amp; Katalog</span>
        </button>
      </nav>

      <div className={`quota-pill is-${quotaTone}`} title="Sisa kuota kertas cetak 4R Glossy">
        <div className="quota-pill-row">
          <span className="quota-label">Sisa Kertas 4R</span>
          <strong className="quota-value">
            {remaining} / {settings.totalQuota}
          </strong>
        </div>
        <div className="quota-meter" aria-hidden="true">
          <div className="quota-meter-fill" style={{ width: `${ratio}%` }} />
        </div>
      </div>
    </header>
  );
}
