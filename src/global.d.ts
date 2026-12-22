export interface PrintResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
}

export interface PrinterInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: number;
}

export interface ElectronPrintPayload {
  html: string;
  orientation: 'portrait' | 'landscape';
  silent?: boolean;
  deviceName?: string;
  copies?: number;
  paperKind?: '4r' | 'a4';
}

export interface ElectronBridge {
  isElectron: boolean;
  copyText: (text: string) => Promise<boolean>;
  pickWatchFolder: () => Promise<string | null>;
  getPrinters: () => Promise<{ printers: PrinterInfo[]; error?: string }>;
  printHtml: (payload: ElectronPrintPayload) => Promise<PrintResult>;
  printPdfPreview: (payload: {
    html: string;
    fileName?: string;
    paperKind?: '4r' | 'a4';
    landscape?: boolean;
  }) => Promise<PrintResult>;
}

declare global {
  interface Window {
    electronAPI?: ElectronBridge;
  }
}

export {};
