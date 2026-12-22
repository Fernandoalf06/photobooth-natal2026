import type { AppSettings, AppState, SessionRecord, WatchFile, WatchStatus } from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(data.error || `Permintaan gagal (${response.status}).`);
  }
  return data as T;
}

export function fetchAppState(): Promise<AppState> {
  return requestJson<AppState>('/api/state');
}

export function updateSettings(patch: Partial<AppSettings>): Promise<AppState> {
  return requestJson<AppState>('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function uploadLogo(slot: 'church' | 'committee', dataUrl: string): Promise<AppState> {
  return requestJson<AppState>(`/api/logos/${slot}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl }),
  });
}

export function resetLogo(slot: 'church' | 'committee'): Promise<AppState> {
  return requestJson<AppState>(`/api/logos/${slot}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reset: true }),
  });
}

export function saveSession(payload: {
  framedDataUrl: string;
  rawPhotos: string[];
  frameId: string;
  frameNumber: number;
  frameName: string;
  frameCategory: 'single' | 'strip';
  sourceMode: string;
  countAsPrint: boolean;
  sheetsUsed?: number;
}): Promise<{ session: SessionRecord; state: AppState }> {
  return requestJson<{ session: SessionRecord; state: AppState }>('/api/sessions/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function saveSessionRawPhoto(
  sessionId: string,
  slotIndex: number,
  dataUrl: string
): Promise<AppState> {
  return requestJson<AppState>(`/api/sessions/${encodeURIComponent(sessionId)}/raw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slotIndex, dataUrl }),
  });
}

export function recordReprint(sessionId: string, copies = 1): Promise<AppState> {
  return requestJson<AppState>(`/api/sessions/${encodeURIComponent(sessionId)}/reprint`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ copies }),
  });
}

export function deleteSession(sessionId: string, refund = false): Promise<AppState> {
  return requestJson<AppState>(`/api/sessions/${encodeURIComponent(sessionId)}?refund=${refund ? 'true' : 'false'}`, {
    method: 'DELETE',
  });
}

export function adjustQuota(delta: number, reason: string): Promise<AppState> {
  return requestJson<AppState>('/api/quota/adjust', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ delta, reason }),
  });
}

export function fetchWatchStatus(): Promise<WatchStatus> {
  return requestJson<WatchStatus>('/api/watch/status');
}

export function openSystemFolder(target: 'output' | 'watch'): Promise<{ opened: boolean; path: string }> {
  return requestJson<{ opened: boolean; path: string }>('/api/system/open-folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target }),
  });
}

export function subscribeWatchEvents(handlers: {
  onConnected: (watchFolderPath: string) => void;
  onNewPhoto: (file: WatchFile) => void;
  onReset: () => void;
  onError: () => void;
}): () => void {
  const es = new EventSource('/api/watch/events');
  es.addEventListener('connected', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { watchFolderPath: string };
      handlers.onConnected(data.watchFolderPath);
    } catch {
      handlers.onConnected('');
    }
  });
  es.addEventListener('new-photo', (event) => {
    try {
      const file = JSON.parse((event as MessageEvent).data) as WatchFile;
      handlers.onNewPhoto(file);
    } catch {
      // Ignore malformed SSE payload
    }
  });
  es.addEventListener('watch-reset', () => {
    handlers.onReset();
  });
  es.onerror = () => {
    handlers.onError();
  };
  return () => {
    es.close();
  };
}
