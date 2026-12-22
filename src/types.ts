export type FrameCategory = 'single' | 'strip';
export type FrameOrientation = 'landscape' | 'portrait';
export type StripSlotMode = 'independent' | 'duplicate';
export type PhotoSourceMode = 'camera' | 'watch' | 'upload';
export type AppTab = 'studio' | 'history' | 'settings';

export interface AppSettings {
  churchName: string;
  themeTitle: string;
  bibleVerse: string;
  eventDate: string;
  showChurchLogo: boolean;
  showCommitteeLogo: boolean;
  churchLogoUrl: string;
  committeeLogoUrl: string;
  totalQuota: number;
  autoRotateLandscapeForPrint: boolean;
  showCutGuide: boolean;
  watchFolderPath: string;
  watchAutoInsert: boolean;
}

export interface SessionRecord {
  id: string;
  sessionNumber: number;
  createdAt: string;
  frameId: string;
  frameNumber: number;
  frameName: string;
  frameCategory: FrameCategory;
  sourceMode: string;
  framedUrl: string;
  framedFileName: string;
  rawUrls: string[];
  printCount: number;
  printedAt: string[];
}

export interface QuotaAdjustment {
  id: string;
  createdAt: string;
  delta: number;
  reason: string;
  resultingUsedSheets: number;
}

export interface ServerPaths {
  rootDir: string;
  outputDir: string;
  framedDir: string;
  rawDir: string;
  watchFolderPath: string;
}

export interface AppState {
  settings: AppSettings;
  usedSheets: number;
  sessions: SessionRecord[];
  adjustments: QuotaAdjustment[];
  paths: ServerPaths;
}

export interface WatchFile {
  name: string;
  size: number;
  mtimeMs: number;
  url: string;
}

export interface WatchStatus {
  watchFolderPath: string;
  exists: boolean;
  files: WatchFile[];
}

export interface PhotoTransform {
  zoom: number;    // 1..3 (1 = default cover fit)
  offsetX: number; // -1..1 horizontal pan within overflow
  offsetY: number; // -1..1 vertical pan within overflow
}

export interface PhotoSlot {
  id: string;
  dataUrl: string;
  sourceLabel: string;
  transform?: PhotoTransform;
}

export interface FrameDefinition {
  id: string;
  number: number; // 1..10 (keyboard shortcut 1..9, 0 for 10)
  shortcutKey: string;
  name: string;
  category: FrameCategory;
  orientation: FrameOrientation;
  width: number;  // 1800 or 1200 @ 300 DPI
  height: number; // 1200 or 1800 @ 300 DPI
  slotCount: number;
  description: string;
  layoutBadge: string;
  palettePreview: [string, string, string];
}

export interface LoadedLogos {
  churchImg: HTMLImageElement | null;
  committeeImg: HTMLImageElement | null;
}
