import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

const MAX_BODY_BYTES = 250 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs': return 'application/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.webmanifest': return 'application/manifest+json; charset=utf-8';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.svg': return 'image/svg+xml';
    case '.woff2': return 'font/woff2';
    case '.woff': return 'font/woff';
    case '.ttf': return 'font/ttf';
    default: return 'application/octet-stream';
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('Ukuran data melebihi batas 250 MB.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        const err = new Error('Format JSON tidak valid.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseRawBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('Ukuran file foto melebihi batas 50 MB.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

function detectImageExtFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function decodeDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const markerIdx = dataUrl.indexOf(';base64,');
  if (markerIdx === -1) return null;
  const mime = dataUrl.slice(5, markerIdx).toLowerCase();
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/jpg' && mime !== 'image/webp') {
    return null;
  }
  const base64 = dataUrl.slice(markerIdx + 8);
  if (!base64) return null;
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  return { ext, buffer: Buffer.from(base64, 'base64') };
}

function safeResolveWithin(baseDir, relativePath) {
  const cleanRel = String(relativePath || '').replace(/^[/\\]+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  const normalizedBase = path.resolve(baseDir) + path.sep;
  if (resolved !== path.resolve(baseDir) && !resolved.startsWith(normalizedBase)) {
    return null;
  }
  return resolved;
}

function formatSessionTimestamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

async function serveFile(res, filePath, cacheControl = 'no-cache', preferBuffer = false) {
  try {
    if (preferBuffer) {
      const content = await fsp.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': getMimeType(filePath),
        'Content-Length': content.length,
        'Cache-Control': cacheControl,
      });
      res.end(content);
      return;
    }

    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      sendError(res, 404, 'File tidak ditemukan.');
      return;
    }
    res.writeHead(200, {
      'Content-Type': getMimeType(filePath),
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    sendError(res, 404, 'File tidak ditemukan.');
  }
}

async function listWatchFiles(watchDir) {
  try {
    const stat = await fsp.stat(watchDir);
    if (!stat.isDirectory()) {
      return { exists: false, files: [] };
    }
    const entries = await fsp.readdir(watchDir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!IMAGE_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(watchDir, entry.name);
      try {
        const fstat = await fsp.stat(fullPath);
        if (fstat.size === 0) continue;
        files.push({
          name: entry.name,
          size: fstat.size,
          mtimeMs: fstat.mtimeMs,
          url: `/api/watch/file?name=${encodeURIComponent(entry.name)}&t=${Math.floor(fstat.mtimeMs)}`,
        });
      } catch {
        // File might still be transferring; ignore for this pass.
      }
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return { exists: true, files };
  } catch {
    return { exists: false, files: [] };
  }
}

function getLanNetworkInfo(port) {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (!addr || addr.internal || addr.family !== 'IPv4') continue;
      if (addr.address.startsWith('169.254.')) continue;

      let score = 0;
      if (/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|Tailscale|ZeroTier|Bluetooth/i.test(name)) {
        score -= 100;
      }
      if (/Wi-?Fi|WLAN|Wireless/i.test(name)) {
        score += 40;
      } else if (/Ethernet|Local Area Connection/i.test(name)) {
        score += 20;
      }
      if (addr.address.startsWith('192.168.')) {
        score += 15;
      } else if (addr.address.startsWith('10.')) {
        score += 10;
      } else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)) {
        score += 5;
      }
      candidates.push({ address: addr.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const uniqueIps = [];
  for (const item of candidates) {
    if (!uniqueIps.includes(item.address)) {
      uniqueIps.push(item.address);
    }
  }

  return {
    port,
    lanUrls: uniqueIps.map((ip) => `http://${ip}:${port}`),
    kasirUrls: uniqueIps.map((ip) => `http://${ip}:${port}/kasir`),
    kameraUrls: uniqueIps.map((ip) => `http://${ip}:${port}/kamera`),
  };
}

export async function startServer(options = {}) {
  const appDir = path.resolve(options.appDir || DEFAULT_ROOT_DIR);
  const storageDir = path.resolve(options.storageDir || DEFAULT_ROOT_DIR);
  const requestedPort = Number(options.port ?? process.env.PORT ?? 3026);
  const host = options.host || process.env.HOST || '0.0.0.0';
  let boundPort = requestedPort;

  const DATA_DIR = path.join(storageDir, 'data');
  const CUSTOM_LOGOS_DIR = path.join(DATA_DIR, 'logos');
  const CUSTOM_FRAMES_DIR = path.join(DATA_DIR, 'frames');
  const QRIS_DIR = path.join(DATA_DIR, 'qris');
  const OUTPUT_DIR = path.join(storageDir, 'output');
  const FRAMED_DIR = path.join(OUTPUT_DIR, 'framed');
  const RAW_DIR = path.join(OUTPUT_DIR, 'raw');
  const DEFAULT_WATCH_DIR = path.join(storageDir, 'watch-folder');
  const STATE_FILE = path.join(DATA_DIR, 'state.json');

  const DIST_DIR = path.join(appDir, 'dist');
  const PUBLIC_DIR = path.join(appDir, 'public');

  const DEFAULT_SETTINGS = {
    churchName: 'GKOI MARANATHA',
    themeTitle: 'TERANG DI TENGAH KEGELAPAN',
    bibleVerse: 'Yohanes 1:15',
    eventDate: 'Kamis, 24 Desember 2026, 17:00 WIB',
    showChurchLogo: true,
    showCommitteeLogo: true,
    churchLogoUrl: '/logos/logo-gkoi.png',
    committeeLogoUrl: '/logos/logo-hbg.png',
    totalQuota: 100,
    autoRotateLandscapeForPrint: true,
    showCutGuide: true,
    watchFolderPath: DEFAULT_WATCH_DIR,
    watchAutoInsert: true,
    pricePrintOnly: 15000,
    priceWithSoftfile: 20000,
    googleDriveScriptUrl: '',
    googleDriveFolderId: '',
    googleDriveApiSecret: crypto.randomBytes(8).toString('hex'),
    qrisImageUrl: '',
    qrisAccountLabel: 'Panitia HBG 2026 - GKOI Maranatha',
    cashierPinEnabled: false,
    cashierPin: '2026',
  };

  function createInitialState() {
    return {
      settings: { ...DEFAULT_SETTINGS },
      usedSheets: 0,
      sessions: [],
      adjustments: [],
      customFrames: [],
      orders: [],
    };
  }

  let writeQueue = Promise.resolve();
  function writeState(nextState) {
    writeQueue = writeQueue.then(async () => {
      const tempFile = `${STATE_FILE}.tmp`;
      await fsp.writeFile(tempFile, JSON.stringify(nextState, null, 2), 'utf8');
      await fsp.rename(tempFile, STATE_FILE);
    });
    return writeQueue;
  }

  async function readState() {
    try {
      const raw = await fsp.readFile(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      const initial = createInitialState();
      const mergedSettings = { ...initial.settings, ...(parsed.settings || {}) };
      if (!mergedSettings.googleDriveApiSecret) {
        mergedSettings.googleDriveApiSecret = crypto.randomBytes(8).toString('hex');
      }
      if (!mergedSettings.cashierPin || !/^\d{4}$/.test(String(mergedSettings.cashierPin))) {
        mergedSettings.cashierPin = '2026';
      }
      const sessions = Array.isArray(parsed.sessions)
        ? parsed.sessions.map((s) => ({
            ...s,
            packageType: s.packageType === 'print_softfile' ? 'print_softfile' : 'print_only',
            price: typeof s.price === 'number'
              ? s.price
              : s.packageType === 'print_softfile'
              ? mergedSettings.priceWithSoftfile
              : mergedSettings.pricePrintOnly,
            driveStatus: s.driveStatus || (s.driveFolderUrl ? 'uploaded' : s.packageType === 'print_softfile' ? 'pending' : 'none'),
          }))
        : [];
      const validOrderStatuses = new Set(['unpaid', 'queued', 'in_progress', 'completed', 'cancelled']);
      const orders = Array.isArray(parsed.orders)
        ? parsed.orders.map((o, idx) => ({
            ...o,
            orderNumber: typeof o.orderNumber === 'number' && o.orderNumber > 0 ? o.orderNumber : idx + 1,
            orderCode: o.orderCode || `A-${String(o.orderNumber || idx + 1).padStart(3, '0')}`,
            customerName: String(o.customerName || 'Tamu'),
            packageType: o.packageType === 'print_softfile' ? 'print_softfile' : 'print_only',
            price: typeof o.price === 'number' ? o.price : mergedSettings.pricePrintOnly,
            frameCategory: o.frameCategory === 'strip' ? 'strip' : 'single',
            paymentMethod: o.paymentMethod === 'cash' ? 'cash' : 'qris',
            status: validOrderStatuses.has(o.status) ? o.status : 'queued',
            ...(typeof o.driveFolderUrl === 'string' && o.driveFolderUrl ? { driveFolderUrl: o.driveFolderUrl } : {}),
            ...(o.driveStatus ? { driveStatus: o.driveStatus } : {}),
            ...(typeof o.driveError === 'string' && o.driveError ? { driveError: o.driveError } : {}),
          }))
        : [];
      return {
        settings: mergedSettings,
        usedSheets: typeof parsed.usedSheets === 'number' && parsed.usedSheets >= 0 ? parsed.usedSheets : 0,
        sessions,
        adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : [],
        customFrames: Array.isArray(parsed.customFrames) ? parsed.customFrames : [],
        orders,
      };
    } catch {
      const initial = createInitialState();
      await writeState(initial);
      return initial;
    }
  }

  await Promise.all([
    fsp.mkdir(DATA_DIR, { recursive: true }),
    fsp.mkdir(CUSTOM_LOGOS_DIR, { recursive: true }),
    fsp.mkdir(CUSTOM_FRAMES_DIR, { recursive: true }),
    fsp.mkdir(QRIS_DIR, { recursive: true }),
    fsp.mkdir(FRAMED_DIR, { recursive: true }),
    fsp.mkdir(RAW_DIR, { recursive: true }),
    fsp.mkdir(DEFAULT_WATCH_DIR, { recursive: true }),
  ]);

  const sseClients = new Set();
  const ordersSseClients = new Set();
  let activeWatchDir = DEFAULT_WATCH_DIR;
  const knownWatchState = new Map();
  let studioStatus = {
    updatedAt: new Date().toISOString(),
    frameId: 'classic-red-gold',
    frameNumber: 1,
    frameName: 'Classic Red & Gold',
    frameCategory: 'single',
    frameOrientation: 'landscape',
    totalSlots: 1,
    filledCount: 0,
    activeSlotIndex: 0,
    filledSlots: [false],
    orderCode: '',
    customerName: '',
    packageType: 'print_only',
    acceptRemoteCamera: true,
  };

  function broadcastSse(eventName, data) {
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function broadcastOrdersEvent(eventName, data) {
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of ordersSseClients) {
      try {
        res.write(payload);
      } catch {
        ordersSseClients.delete(res);
      }
    }
  }

  async function seedWatchSnapshot(watchDir) {
    knownWatchState.clear();
    const { exists, files } = await listWatchFiles(watchDir);
    if (!exists) return;
    for (const f of files) {
      knownWatchState.set(f.name, {
        size: f.size,
        mtimeMs: f.mtimeMs,
        stableCount: 2,
        emitted: true,
      });
    }
  }

  async function pollWatchFolder() {
    try {
      const stat = await fsp.stat(activeWatchDir).catch(() => null);
      if (!stat || !stat.isDirectory()) return;
      const entries = await fsp.readdir(activeWatchDir, { withFileTypes: true });
      const currentNames = new Set();

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!IMAGE_EXTENSIONS.has(ext)) continue;
        currentNames.add(entry.name);

        const fullPath = path.join(activeWatchDir, entry.name);
        let fstat;
        try {
          fstat = await fsp.stat(fullPath);
        } catch {
          continue;
        }
        if (fstat.size <= 0) continue;

        const prev = knownWatchState.get(entry.name);
        if (!prev) {
          knownWatchState.set(entry.name, {
            size: fstat.size,
            mtimeMs: fstat.mtimeMs,
            stableCount: 1,
            emitted: false,
          });
        } else if (prev.size !== fstat.size || prev.mtimeMs !== fstat.mtimeMs) {
          knownWatchState.set(entry.name, {
            size: fstat.size,
            mtimeMs: fstat.mtimeMs,
            stableCount: 1,
            emitted: false,
          });
        } else if (!prev.emitted) {
          prev.stableCount += 1;
          if (prev.stableCount >= 2) {
            prev.emitted = true;
            broadcastSse('new-photo', {
              name: entry.name,
              size: fstat.size,
              mtimeMs: fstat.mtimeMs,
              url: `/api/watch/file?name=${encodeURIComponent(entry.name)}&t=${Math.floor(fstat.mtimeMs)}`,
            });
          }
        }
      }

      for (const name of knownWatchState.keys()) {
        if (!currentNames.has(name)) {
          knownWatchState.delete(name);
        }
      }
    } catch {
      // Keep polling resilient across transient filesystem locks.
    }
  }

  async function updateWatcherTarget(nextDir) {
    const resolved = path.resolve(nextDir || DEFAULT_WATCH_DIR);
    if (resolved !== activeWatchDir) {
      activeWatchDir = resolved;
      await seedWatchSnapshot(activeWatchDir);
      broadcastSse('watch-reset', { watchFolderPath: activeWatchDir });
    }
  }

  function buildStateResponse(state) {
    return {
      ...state,
      networkInfo: getLanNetworkInfo(boundPort),
      paths: {
        rootDir: storageDir,
        outputDir: OUTPUT_DIR,
        framedDir: FRAMED_DIR,
        rawDir: RAW_DIR,
        watchFolderPath: path.resolve(state.settings.watchFolderPath || DEFAULT_WATCH_DIR),
        customFramesDir: CUSTOM_FRAMES_DIR,
      },
    };
  }

  async function callAppsScript(scriptUrl, payload) {
    const cleanUrl = String(scriptUrl || '').trim();
    if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
      throw new Error('URL Google Apps Script belum valid (harus diawali https://script.google.com/).');
    }
    const resp = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });
    const text = await resp.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Respon Apps Script bukan JSON. Pastikan akses Web App disetel ke "Anyone".');
    }
    if (!resp.ok || parsed.ok === false) {
      throw new Error(parsed.error || `Gagal menghubungi Google Apps Script (${resp.status}).`);
    }
    return parsed;
  }

  async function handleApi(req, res, reqUrl) {
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/api/state') {
      const state = await readState();
      return sendJson(res, 200, buildStateResponse(state));
    }

    if (req.method === 'PATCH' && pathname === '/api/settings') {
      const body = await parseJsonBody(req);
      const state = await readState();
      const nextSettings = {
        ...state.settings,
        ...(typeof body.churchName === 'string' ? { churchName: body.churchName.slice(0, 80) } : {}),
        ...(typeof body.themeTitle === 'string' ? { themeTitle: body.themeTitle.slice(0, 120) } : {}),
        ...(typeof body.bibleVerse === 'string' ? { bibleVerse: body.bibleVerse.slice(0, 80) } : {}),
        ...(typeof body.eventDate === 'string' ? { eventDate: body.eventDate.slice(0, 100) } : {}),
        ...(typeof body.showChurchLogo === 'boolean' ? { showChurchLogo: body.showChurchLogo } : {}),
        ...(typeof body.showCommitteeLogo === 'boolean' ? { showCommitteeLogo: body.showCommitteeLogo } : {}),
        ...(typeof body.totalQuota === 'number' && Number.isFinite(body.totalQuota)
          ? { totalQuota: Math.max(1, Math.min(10000, Math.round(body.totalQuota))) }
          : {}),
        ...(typeof body.autoRotateLandscapeForPrint === 'boolean'
          ? { autoRotateLandscapeForPrint: body.autoRotateLandscapeForPrint }
          : {}),
        ...(typeof body.showCutGuide === 'boolean' ? { showCutGuide: body.showCutGuide } : {}),
        ...(typeof body.watchFolderPath === 'string' && body.watchFolderPath.trim()
          ? { watchFolderPath: path.resolve(body.watchFolderPath.trim()) }
          : {}),
        ...(typeof body.watchAutoInsert === 'boolean' ? { watchAutoInsert: body.watchAutoInsert } : {}),
        ...(typeof body.pricePrintOnly === 'number' && Number.isFinite(body.pricePrintOnly)
          ? { pricePrintOnly: Math.max(0, Math.round(body.pricePrintOnly)) }
          : {}),
        ...(typeof body.priceWithSoftfile === 'number' && Number.isFinite(body.priceWithSoftfile)
          ? { priceWithSoftfile: Math.max(0, Math.round(body.priceWithSoftfile)) }
          : {}),
        ...(typeof body.googleDriveScriptUrl === 'string'
          ? { googleDriveScriptUrl: body.googleDriveScriptUrl.trim().slice(0, 400) }
          : {}),
        ...(typeof body.googleDriveFolderId === 'string'
          ? { googleDriveFolderId: body.googleDriveFolderId.trim().slice(0, 120) }
          : {}),
        ...(typeof body.googleDriveApiSecret === 'string' && body.googleDriveApiSecret.trim()
          ? { googleDriveApiSecret: body.googleDriveApiSecret.trim().slice(0, 100) }
          : {}),
        ...(typeof body.qrisAccountLabel === 'string'
          ? { qrisAccountLabel: body.qrisAccountLabel.trim().slice(0, 100) }
          : {}),
        ...(typeof body.cashierPinEnabled === 'boolean'
          ? { cashierPinEnabled: body.cashierPinEnabled }
          : {}),
        ...(typeof body.cashierPin === 'string'
          ? (() => {
              const digits = body.cashierPin.replace(/\D/g, '').slice(0, 4);
              return digits.length === 4 ? { cashierPin: digits } : {};
            })()
          : {}),
      };

      const nextState = { ...state, settings: nextSettings };
      await writeState(nextState);
      await updateWatcherTarget(nextSettings.watchFolderPath);
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'POST' && pathname === '/api/qris') {
      const body = await parseJsonBody(req);
      const state = await readState();
      if (body.reset === true) {
        const nextState = {
          ...state,
          settings: { ...state.settings, qrisImageUrl: '' },
        };
        await writeState(nextState);
        broadcastOrdersEvent('state-updated', { at: Date.now() });
        return sendJson(res, 200, buildStateResponse(nextState));
      }

      const decoded = decodeDataUrl(body.dataUrl);
      if (!decoded) {
        return sendError(res, 400, 'Format gambar QRIS harus PNG, JPEG, atau WebP.');
      }

      const fileName = `qris-${Date.now()}.${decoded.ext}`;
      await fsp.writeFile(path.join(QRIS_DIR, fileName), decoded.buffer);
      const nextState = {
        ...state,
        settings: { ...state.settings, qrisImageUrl: `/api/qris/${fileName}` },
      };
      await writeState(nextState);
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'GET' && pathname.startsWith('/api/qris/')) {
      const fileName = path.basename(pathname.slice('/api/qris/'.length));
      const resolved = safeResolveWithin(QRIS_DIR, fileName);
      if (!resolved) return sendError(res, 400, 'Nama file QRIS tidak valid.');
      return serveFile(res, resolved, 'public, max-age=31536000');
    }

    if (req.method === 'POST' && pathname === '/api/kasir/verify-pin') {
      const body = await parseJsonBody(req);
      const state = await readState();
      if (!state.settings.cashierPinEnabled) {
        return sendJson(res, 200, { ok: true });
      }
      const pin = String(body.pin || '').trim();
      return sendJson(res, 200, { ok: pin === state.settings.cashierPin });
    }

    if (req.method === 'GET' && pathname === '/api/orders/events') {
      const state = await readState();
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ orders: state.orders, studioStatus })}\n\n`);
      ordersSseClients.add(res);
      req.on('close', () => {
        ordersSseClients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/studio/status') {
      return sendJson(res, 200, { studioStatus });
    }

    if (req.method === 'POST' && pathname === '/api/studio/status') {
      const body = await parseJsonBody(req);
      const totalSlots = Math.max(1, Math.min(16, Math.round(Number(body.totalSlots) || 1)));
      const filledSlots = Array.isArray(body.filledSlots)
        ? body.filledSlots.slice(0, totalSlots).map(Boolean)
        : Array.from({ length: totalSlots }, () => false);
      while (filledSlots.length < totalSlots) filledSlots.push(false);
      const filledCount = filledSlots.filter(Boolean).length;
      const activeSlotIndex = Math.max(
        0,
        Math.min(totalSlots - 1, Math.round(Number(body.activeSlotIndex) || 0))
      );

      studioStatus = {
        updatedAt: new Date().toISOString(),
        frameId: String(body.frameId || studioStatus.frameId).slice(0, 80),
        frameNumber: Math.max(1, Math.round(Number(body.frameNumber) || 1)),
        frameName: String(body.frameName || 'Bingkai Natal').slice(0, 80),
        frameCategory: body.frameCategory === 'strip' ? 'strip' : 'single',
        frameOrientation: body.frameOrientation === 'portrait' ? 'portrait' : 'landscape',
        totalSlots,
        filledCount,
        activeSlotIndex,
        filledSlots,
        orderCode: typeof body.orderCode === 'string' ? body.orderCode.trim().slice(0, 20) : '',
        customerName: typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 60) : '',
        packageType: body.packageType === 'print_softfile' ? 'print_softfile' : 'print_only',
        acceptRemoteCamera: body.acceptRemoteCamera !== false,
      };
      broadcastOrdersEvent('studio-status', studioStatus);
      return sendJson(res, 200, { studioStatus });
    }

    if (req.method === 'POST' && pathname === '/api/camera/upload') {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let decoded = null;
      let sourceLabel = 'iPhone /kamera';

      if (contentType.includes('application/json')) {
        const body = await parseJsonBody(req);
        decoded = decodeDataUrl(body.dataUrl);
        if (typeof body.source === 'string' && body.source.trim()) {
          sourceLabel = body.source.trim().slice(0, 40);
        }
      } else {
        const rawBuf = await parseRawBody(req);
        const ext = detectImageExtFromBuffer(rawBuf);
        if (ext) {
          decoded = { ext, buffer: rawBuf };
          sourceLabel = 'iOS Shortcut';
        }
      }

      if (!decoded || !decoded.buffer || decoded.buffer.length === 0) {
        return sendError(res, 400, 'File foto tidak valid. Gunakan format JPEG, PNG, atau WebP.');
      }

      const state = await readState();
      await updateWatcherTarget(state.settings.watchFolderPath || DEFAULT_WATCH_DIR);
      await fsp.mkdir(activeWatchDir, { recursive: true });

      const now = new Date();
      const stamp = formatSessionTimestamp(now);
      const uniqueSuffix = Math.random().toString(36).slice(2, 6);
      const fileName = `iPhone_${stamp}_${uniqueSuffix}.${decoded.ext}`;
      const fullPath = path.join(activeWatchDir, fileName);
      await fsp.writeFile(fullPath, decoded.buffer);
      const fstat = await fsp.stat(fullPath);

      knownWatchState.set(fileName, {
        size: fstat.size,
        mtimeMs: fstat.mtimeMs,
        stableCount: 2,
        emitted: true,
      });

      const filePayload = {
        name: fileName,
        size: fstat.size,
        mtimeMs: fstat.mtimeMs,
        url: `/api/watch/file?name=${encodeURIComponent(fileName)}&t=${Math.floor(fstat.mtimeMs)}`,
        source: sourceLabel,
      };

      broadcastSse('new-photo', filePayload);
      broadcastOrdersEvent('camera-photo', filePayload);
      return sendJson(res, 201, {
        ok: true,
        file: filePayload,
        studioStatus,
      });
    }

    if (req.method === 'GET' && pathname === '/api/orders') {
      const state = await readState();
      return sendJson(res, 200, { orders: state.orders });
    }

    if (req.method === 'POST' && pathname === '/api/orders') {
      const body = await parseJsonBody(req);
      const customerName = String(body.customerName || '').trim().slice(0, 60);
      if (!customerName) {
        return sendError(res, 400, 'Nama pelanggan wajib diisi.');
      }

      const state = await readState();
      const packageType = body.packageType === 'print_softfile' ? 'print_softfile' : 'print_only';
      const price = packageType === 'print_softfile'
        ? state.settings.priceWithSoftfile
        : state.settings.pricePrintOnly;
      const paymentMethod = body.paymentMethod === 'cash' ? 'cash' : 'qris';
      const markAsPaid = body.markAsPaid === true;
      const nowIso = new Date().toISOString();
      const maxNum = state.orders.reduce((m, o) => Math.max(m, o.orderNumber || 0), 0);
      const orderNumber = maxNum + 1;
      const orderCode = `A-${String(orderNumber).padStart(3, '0')}`;

      const order = {
        id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orderNumber,
        orderCode,
        createdAt: nowIso,
        ...(markAsPaid ? { paidAt: nowIso } : {}),
        customerName,
        customerNote: typeof body.customerNote === 'string' ? body.customerNote.trim().slice(0, 120) : '',
        packageType,
        price,
        frameId: String(body.frameId || 'classic-red-gold').slice(0, 80),
        frameNumber: Math.max(1, Math.round(Number(body.frameNumber || 1))),
        frameName: String(body.frameName || 'Bingkai Natal').slice(0, 80),
        frameCategory: body.frameCategory === 'strip' ? 'strip' : 'single',
        paymentMethod,
        status: markAsPaid ? 'queued' : 'unpaid',
      };

      const nextState = {
        ...state,
        orders: [order, ...state.orders],
      };
      await writeState(nextState);
      broadcastOrdersEvent('orders-updated', { orders: nextState.orders });
      return sendJson(res, 201, { order, state: buildStateResponse(nextState) });
    }

    if (req.method === 'PATCH' && /^\/api\/orders\/[^/]+\/status$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const body = await parseJsonBody(req);
      const allowedStatuses = new Set(['unpaid', 'queued', 'in_progress', 'completed', 'cancelled']);
      const nextStatus = String(body.status || '');
      if (!allowedStatuses.has(nextStatus)) {
        return sendError(res, 400, 'Status order tidak valid.');
      }

      const state = await readState();
      const index = state.orders.findIndex((o) => o.id === id);
      if (index === -1) {
        return sendError(res, 404, 'Order tidak ditemukan.');
      }

      const target = state.orders[index];
      const nowIso = new Date().toISOString();
      const updatedOrder = {
        ...target,
        status: nextStatus,
        ...(body.paymentMethod === 'cash' || body.paymentMethod === 'qris'
          ? { paymentMethod: body.paymentMethod }
          : {}),
        ...(typeof body.sessionId === 'string' && body.sessionId
          ? { sessionId: body.sessionId }
          : {}),
        ...(nextStatus === 'queued' && !target.paidAt ? { paidAt: nowIso } : {}),
        ...(nextStatus === 'in_progress' ? { startedAt: nowIso } : {}),
        ...(nextStatus === 'completed' ? { completedAt: nowIso } : {}),
      };

      const nextOrders = [...state.orders];
      nextOrders[index] = updatedOrder;
      const nextState = { ...state, orders: nextOrders };
      await writeState(nextState);
      broadcastOrdersEvent('orders-updated', { orders: nextOrders });
      return sendJson(res, 200, { order: updatedOrder, state: buildStateResponse(nextState) });
    }

    if (req.method === 'DELETE' && /^\/api\/orders\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const state = await readState();
      const target = state.orders.find((o) => o.id === id);
      if (!target) {
        return sendError(res, 404, 'Order tidak ditemukan.');
      }
      const nextOrders = state.orders.filter((o) => o.id !== id);
      const nextState = { ...state, orders: nextOrders };
      await writeState(nextState);
      broadcastOrdersEvent('orders-updated', { orders: nextOrders });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'POST' && (pathname === '/api/logos/church' || pathname === '/api/logos/committee')) {
      const slot = pathname.endsWith('/church') ? 'church' : 'committee';
      const body = await parseJsonBody(req);
      const state = await readState();

      if (body.reset === true) {
        const defaultUrl = slot === 'church' ? '/logos/logo-gkoi.png' : '/logos/logo-hbg.png';
        const nextSettings = {
          ...state.settings,
          ...(slot === 'church' ? { churchLogoUrl: defaultUrl } : { committeeLogoUrl: defaultUrl }),
        };
        const nextState = { ...state, settings: nextSettings };
        await writeState(nextState);
        return sendJson(res, 200, buildStateResponse(nextState));
      }

      const decoded = decodeDataUrl(body.dataUrl);
      if (!decoded) {
        return sendError(res, 400, 'Format file logo harus PNG, JPEG, atau WebP.');
      }

      const fileName = `${slot}-${Date.now()}.${decoded.ext}`;
      const destPath = path.join(CUSTOM_LOGOS_DIR, fileName);
      await fsp.writeFile(destPath, decoded.buffer);
      const logoUrl = `/api/logos/${fileName}`;

      const nextSettings = {
        ...state.settings,
        ...(slot === 'church' ? { churchLogoUrl: logoUrl } : { committeeLogoUrl: logoUrl }),
      };
      const nextState = { ...state, settings: nextSettings };
      await writeState(nextState);
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'GET' && pathname.startsWith('/api/logos/')) {
      const fileName = path.basename(pathname.slice('/api/logos/'.length));
      const resolved = safeResolveWithin(CUSTOM_LOGOS_DIR, fileName);
      if (!resolved) return sendError(res, 400, 'Nama file logo tidak valid.');
      return serveFile(res, resolved, 'public, max-age=31536000');
    }

    if (req.method === 'POST' && pathname === '/api/sessions/save') {
      const body = await parseJsonBody(req);
      const decodedFramed = decodeDataUrl(body.framedDataUrl);
      if (!decodedFramed) {
        return sendError(res, 400, 'Gambar hasil bingkai tidak valid.');
      }

      const state = await readState();
      const sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const maxSessionNum = state.sessions.reduce(
        (max, s) => Math.max(max, Number(s.sessionNumber) || 0),
        0
      );
      const sessionNum = maxSessionNum + 1;
      const sessionTag = `Sesi-${String(sessionNum).padStart(3, '0')}`;
      const now = new Date();
      const stamp = formatSessionTimestamp(now);
      const rawDirName = `${stamp}_${sessionTag}_${sessionId.slice(-5)}`;
      const frameShortcut = String(body.frameNumber || '01').padStart(2, '0');
      const framedFileName = `${stamp}_${sessionTag}_bingkai-${frameShortcut}.${decodedFramed.ext}`;
      const framedDest = path.join(FRAMED_DIR, framedFileName);
      await fsp.writeFile(framedDest, decodedFramed.buffer);

      const rawSessionDir = path.join(RAW_DIR, rawDirName);
      await fsp.mkdir(rawSessionDir, { recursive: true });
      const rawUrls = [];
      const rawInputs = Array.isArray(body.rawPhotos) ? body.rawPhotos : [];
      for (let i = 0; i < rawInputs.length; i += 1) {
        const decodedRaw = decodeDataUrl(rawInputs[i]);
        if (!decodedRaw) continue;
        const rawName = `slot-${i + 1}.${decodedRaw.ext}`;
        await fsp.writeFile(path.join(rawSessionDir, rawName), decodedRaw.buffer);
        rawUrls.push(`/saved/raw/${rawDirName}/${rawName}`);
      }

      const countAsPrint = Boolean(body.countAsPrint);
      const sheetsUsed = countAsPrint ? Math.max(1, Number(body.sheetsUsed || 1)) : 0;
      const packageType = body.packageType === 'print_softfile' ? 'print_softfile' : 'print_only';
      const price = packageType === 'print_softfile'
        ? state.settings.priceWithSoftfile
        : state.settings.pricePrintOnly;

      const linkedOrderId = typeof body.orderId === 'string' && body.orderId.trim() ? body.orderId.trim() : undefined;
      const linkedOrderCode = typeof body.orderCode === 'string' && body.orderCode.trim() ? body.orderCode.trim().slice(0, 20) : undefined;
      const linkedCustomerName = typeof body.customerName === 'string' && body.customerName.trim()
        ? body.customerName.trim().slice(0, 60)
        : undefined;
      const linkedPaymentMethod = body.paymentMethod === 'qris' || body.paymentMethod === 'cash'
        ? body.paymentMethod
        : 'direct';

      const record = {
        id: sessionId,
        sessionNumber: sessionNum,
        createdAt: now.toISOString(),
        frameId: String(body.frameId || ''),
        frameNumber: Number(body.frameNumber || 1),
        frameName: String(body.frameName || ''),
        frameCategory: body.frameCategory === 'strip' ? 'strip' : 'single',
        sourceMode: String(body.sourceMode || 'camera'),
        framedUrl: `/saved/framed/${framedFileName}`,
        framedFileName,
        rawDirName,
        rawUrls,
        printCount: countAsPrint ? sheetsUsed : 0,
        printedAt: countAsPrint ? [now.toISOString()] : [],
        packageType,
        price,
        driveStatus: packageType === 'print_softfile' ? 'pending' : 'none',
        ...(linkedCustomerName ? { customerName: linkedCustomerName } : {}),
        ...(linkedOrderId ? { orderId: linkedOrderId } : {}),
        ...(linkedOrderCode ? { orderCode: linkedOrderCode } : {}),
        paymentMethod: linkedPaymentMethod,
      };

      let updatedOrders = state.orders;
      let orderChanged = false;
      if (linkedOrderId) {
        updatedOrders = state.orders.map((o) => {
          if (o.id !== linkedOrderId) return o;
          orderChanged = true;
          return {
            ...o,
            status: 'completed',
            completedAt: now.toISOString(),
            sessionId: record.id,
            driveStatus: packageType === 'print_softfile' ? 'pending' : 'none',
          };
        });
      }

      const nextState = {
        ...state,
        usedSheets: state.usedSheets + sheetsUsed,
        sessions: [record, ...state.sessions],
        orders: updatedOrders,
      };
      await writeState(nextState);
      if (orderChanged) {
        broadcastOrdersEvent('orders-updated', { orders: nextState.orders });
      }
      return sendJson(res, 201, {
        session: record,
        state: buildStateResponse(nextState),
      });
    }

    if (req.method === 'POST' && /^\/api\/sessions\/[^/]+\/raw$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const body = await parseJsonBody(req);
      const decodedRaw = decodeDataUrl(body.dataUrl);
      if (!decodedRaw) {
        return sendError(res, 400, 'Data foto asli tidak valid.');
      }

      const state = await readState();
      const index = state.sessions.findIndex((s) => s.id === id);
      if (index === -1) {
        return sendError(res, 404, 'Sesi tidak ditemukan.');
      }

      const target = state.sessions[index];
      const rawDirName = target.rawDirName || `Sesi-${String(target.sessionNumber).padStart(3, '0')}`;
      const rawSessionDir = safeResolveWithin(RAW_DIR, rawDirName);
      if (!rawSessionDir) {
        return sendError(res, 400, 'Nama folder foto asli tidak valid.');
      }
      await fsp.mkdir(rawSessionDir, { recursive: true });

      const slotIndex = Math.max(1, Math.min(20, Number(body.slotIndex || 1)));
      const rawName = `slot-${slotIndex}.${decodedRaw.ext}`;
      await fsp.writeFile(path.join(rawSessionDir, rawName), decodedRaw.buffer);
      const rawUrl = `/saved/raw/${rawDirName}/${rawName}`;

      const updatedSessions = [...state.sessions];
      const prevUrls = Array.isArray(target.rawUrls) ? target.rawUrls : [];
      updatedSessions[index] = {
        ...target,
        rawUrls: prevUrls.includes(rawUrl) ? prevUrls : [...prevUrls, rawUrl],
      };

      const nextState = { ...state, sessions: updatedSessions };
      await writeState(nextState);
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'POST' && /^\/api\/sessions\/[^/]+\/reprint$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      let copies = 1;
      try {
        const body = await parseJsonBody(req);
        if (typeof body?.copies === 'number' && Number.isFinite(body.copies)) {
          copies = Math.max(1, Math.min(50, Math.round(body.copies)));
        }
      } catch {
        copies = 1;
      }

      const state = await readState();
      const index = state.sessions.findIndex((s) => s.id === id);
      if (index === -1) {
        return sendError(res, 404, 'Sesi tidak ditemukan.');
      }

      const nowIso = new Date().toISOString();
      const updatedSessions = [...state.sessions];
      const target = updatedSessions[index];
      updatedSessions[index] = {
        ...target,
        printCount: (target.printCount || 0) + copies,
        printedAt: [...(target.printedAt || []), ...Array.from({ length: copies }, () => nowIso)],
      };

      const nextState = {
        ...state,
        usedSheets: state.usedSheets + copies,
        sessions: updatedSessions,
      };
      await writeState(nextState);
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'POST' && pathname === '/api/drive/test') {
      const body = await parseJsonBody(req);
      const state = await readState();
      const scriptUrl = String(body.scriptUrl ?? state.settings.googleDriveScriptUrl ?? '').trim();
      const parentFolderId = String(body.parentFolderId ?? state.settings.googleDriveFolderId ?? '').trim();
      const secret = String(body.secret ?? state.settings.googleDriveApiSecret ?? '').trim();
      try {
        const resData = await callAppsScript(scriptUrl, {
          action: 'ping',
          secret,
          parentFolderId,
        });
        return sendJson(res, 200, {
          ok: true,
          folderId: resData.folderId || '',
          folderName: resData.folderName || 'Google Drive',
        });
      } catch (err) {
        return sendJson(res, 502, {
          ok: false,
          error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Drive.',
        });
      }
    }

    if (req.method === 'POST' && /^\/api\/sessions\/[^/]+\/drive-upload$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const state = await readState();
      const index = state.sessions.findIndex((s) => s.id === id);
      if (index === -1) {
        return sendError(res, 404, 'Sesi tidak ditemukan.');
      }

      const target = state.sessions[index];
      const scriptUrl = state.settings.googleDriveScriptUrl;
      const secret = state.settings.googleDriveApiSecret;
      const parentFolderId = state.settings.googleDriveFolderId;

      if (!scriptUrl) {
        return sendError(
          res,
          400,
          'URL Google Apps Script belum diisi. Atur di tab Pengaturan & Katalog, atau tempel link folder Google Drive secara manual.'
        );
      }

      const sessionTag = `Sesi-${String(target.sessionNumber).padStart(3, '0')}`;
      const orderSlug = target.orderCode
        ? target.orderCode.replace(/[^a-zA-Z0-9-]+/g, '').slice(0, 16)
        : '';
      const customerSlug = target.customerName
        ? target.customerName.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
        : '';
      const driveFolderName = orderSlug && customerSlug
        ? `Natal2026_${orderSlug}_${customerSlug}_${sessionTag}`
        : customerSlug
        ? `Natal2026_${sessionTag}_${customerSlug}_${target.id.slice(-5)}`
        : `Natal2026_${sessionTag}_${target.id.slice(-5)}`;
      try {
        const folderRes = await callAppsScript(scriptUrl, {
          action: 'create-folder',
          secret,
          parentFolderId,
          folderName: driveFolderName,
        });
        const driveFolderId = folderRes.folderId;
        const driveFolderUrl = folderRes.folderUrl;
        if (!driveFolderId || !driveFolderUrl) {
          throw new Error('Apps Script tidak mengembalikan folderUrl.');
        }

        // Upload 300 DPI framed output
        const framedPath = path.join(FRAMED_DIR, path.basename(target.framedFileName));
        if (fs.existsSync(framedPath)) {
          const framedBuf = await fsp.readFile(framedPath);
          await callAppsScript(scriptUrl, {
            action: 'upload-file',
            secret,
            folderId: driveFolderId,
            fileName: `HASIL_${path.basename(target.framedFileName)}`,
            mimeType: getMimeType(framedPath),
            base64: framedBuf.toString('base64'),
          });
        }

        // Upload strictly the exact raw photos belonging to this session (target.rawUrls)
        const sessionRawUrls = Array.isArray(target.rawUrls) ? target.rawUrls : [];
        const uploadedRawPaths = new Set();
        for (const rawUrl of sessionRawUrls) {
          if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/saved/raw/')) continue;
          const relPath = rawUrl.slice('/saved/raw/'.length);
          const fullPath = safeResolveWithin(RAW_DIR, relPath);
          if (!fullPath || uploadedRawPaths.has(fullPath)) continue;
          const stat = await fsp.stat(fullPath).catch(() => null);
          if (!stat || !stat.isFile()) continue;
          uploadedRawPaths.add(fullPath);
          const buf = await fsp.readFile(fullPath);
          await callAppsScript(scriptUrl, {
            action: 'upload-file',
            secret,
            folderId: driveFolderId,
            fileName: `ASLI_${path.basename(fullPath)}`,
            mimeType: getMimeType(fullPath),
            base64: buf.toString('base64'),
          });
        }

        const latest = await readState();
        const latestIdx = latest.sessions.findIndex((s) => s.id === id);
        if (latestIdx === -1) {
          return sendError(res, 404, 'Sesi tidak ditemukan setelah upload.');
        }
        const updatedSessions = [...latest.sessions];
        const updatedSession = {
          ...updatedSessions[latestIdx],
          packageType: 'print_softfile',
          price: latest.settings.priceWithSoftfile,
          driveFolderUrl,
          driveStatus: 'uploaded',
          driveError: '',
        };
        updatedSessions[latestIdx] = updatedSession;

        let linkedOrder = null;
        const updatedOrders = latest.orders.map((o) => {
          const isMatch =
            (updatedSession.orderId && o.id === updatedSession.orderId) ||
            o.sessionId === updatedSession.id;
          if (!isMatch) return o;
          linkedOrder = {
            ...o,
            packageType: 'print_softfile',
            price: latest.settings.priceWithSoftfile,
            driveFolderUrl,
            driveStatus: 'uploaded',
            driveError: '',
          };
          return linkedOrder;
        });

        const nextState = { ...latest, sessions: updatedSessions, orders: updatedOrders };
        await writeState(nextState);
        broadcastOrdersEvent('orders-updated', { orders: nextState.orders });
        broadcastOrdersEvent('state-updated', { at: Date.now() });
        broadcastOrdersEvent('qr-ready', {
          sessionId: updatedSession.id,
          sessionNumber: updatedSession.sessionNumber,
          orderId: linkedOrder?.id || updatedSession.orderId,
          orderCode: linkedOrder?.orderCode || updatedSession.orderCode,
          customerName:
            linkedOrder?.customerName ||
            updatedSession.customerName ||
            `Sesi #${updatedSession.sessionNumber}`,
          frameNumber: updatedSession.frameNumber,
          frameName: updatedSession.frameName,
          driveFolderUrl,
        });
        return sendJson(res, 200, {
          session: updatedSession,
          state: buildStateResponse(nextState),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal upload ke Google Drive.';
        const latest = await readState();
        const latestIdx = latest.sessions.findIndex((s) => s.id === id);
        if (latestIdx !== -1) {
          const updatedSessions = [...latest.sessions];
          const erroredSession = {
            ...updatedSessions[latestIdx],
            packageType: 'print_softfile',
            price: latest.settings.priceWithSoftfile,
            driveStatus: 'error',
            driveError: message,
          };
          updatedSessions[latestIdx] = erroredSession;
          const updatedOrders = latest.orders.map((o) => {
            const isMatch =
              (erroredSession.orderId && o.id === erroredSession.orderId) ||
              o.sessionId === erroredSession.id;
            if (!isMatch) return o;
            return {
              ...o,
              packageType: 'print_softfile',
              price: latest.settings.priceWithSoftfile,
              driveStatus: 'error',
              driveError: message,
            };
          });
          await writeState({ ...latest, sessions: updatedSessions, orders: updatedOrders });
          broadcastOrdersEvent('orders-updated', { orders: updatedOrders });
          broadcastOrdersEvent('state-updated', { at: Date.now() });
        }
        return sendError(res, 502, message);
      }
    }

    if (req.method === 'PATCH' && /^\/api\/sessions\/[^/]+\/drive-link$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split('/')[3]);
      const body = await parseJsonBody(req);
      const driveFolderUrl = String(body.driveFolderUrl || '').trim();
      if (!/^https?:\/\//i.test(driveFolderUrl)) {
        return sendError(res, 400, 'Link Google Drive harus diawali https://');
      }
      const state = await readState();
      const index = state.sessions.findIndex((s) => s.id === id);
      if (index === -1) {
        return sendError(res, 404, 'Sesi tidak ditemukan.');
      }
      const updatedSessions = [...state.sessions];
      const target = updatedSessions[index];
      const upgradePackage = body.upgradePackage !== false;
      const updatedSession = {
        ...target,
        driveFolderUrl,
        driveStatus: 'uploaded',
        driveError: '',
        packageType: upgradePackage ? 'print_softfile' : target.packageType,
        price: upgradePackage ? state.settings.priceWithSoftfile : target.price,
      };
      updatedSessions[index] = updatedSession;

      let linkedOrder = null;
      const updatedOrders = state.orders.map((o) => {
        const isMatch =
          (updatedSession.orderId && o.id === updatedSession.orderId) ||
          o.sessionId === updatedSession.id;
        if (!isMatch) return o;
        linkedOrder = {
          ...o,
          driveFolderUrl,
          driveStatus: 'uploaded',
          driveError: '',
          packageType: upgradePackage ? 'print_softfile' : o.packageType,
          price: upgradePackage ? state.settings.priceWithSoftfile : o.price,
        };
        return linkedOrder;
      });

      const nextState = { ...state, sessions: updatedSessions, orders: updatedOrders };
      await writeState(nextState);
      broadcastOrdersEvent('orders-updated', { orders: nextState.orders });
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      broadcastOrdersEvent('qr-ready', {
        sessionId: updatedSession.id,
        sessionNumber: updatedSession.sessionNumber,
        orderId: linkedOrder?.id || updatedSession.orderId,
        orderCode: linkedOrder?.orderCode || updatedSession.orderCode,
        customerName:
          linkedOrder?.customerName ||
          updatedSession.customerName ||
          `Sesi #${updatedSession.sessionNumber}`,
        frameNumber: updatedSession.frameNumber,
        frameName: updatedSession.frameName,
        driveFolderUrl,
      });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'GET' && pathname.startsWith('/api/custom-frames/')) {
      const fileName = path.basename(pathname.slice('/api/custom-frames/'.length));
      const resolved = safeResolveWithin(CUSTOM_FRAMES_DIR, fileName);
      if (!resolved) return sendError(res, 400, 'Nama file bingkai tidak valid.');
      return serveFile(res, resolved, 'public, max-age=31536000');
    }

    if (req.method === 'POST' && pathname === '/api/custom-frames') {
      const body = await parseJsonBody(req);
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) {
        return sendError(res, 400, 'Nama bingkai custom wajib diisi.');
      }
      const decoded = decodeDataUrl(body.pngDataUrl);
      if (!decoded || decoded.ext !== 'png') {
        return sendError(res, 400, 'File bingkai custom wajib berupa gambar PNG transparan.');
      }
      const rawSlots = Array.isArray(body.slots) ? body.slots : [];
      const slots = rawSlots
        .map((s) => ({
          x: Math.max(0, Math.round(Number(s.x) || 0)),
          y: Math.max(0, Math.round(Number(s.y) || 0)),
          w: Math.max(10, Math.round(Number(s.w) || 0)),
          h: Math.max(10, Math.round(Number(s.h) || 0)),
          radius: Math.max(0, Math.round(Number(s.radius) || 0)),
        }))
        .filter((s) => s.w >= 10 && s.h >= 10);
      if (slots.length === 0) {
        return sendError(res, 400, 'Minimal harus ada 1 kotak slot foto pada bingkai custom.');
      }

      const category = body.category === 'strip' ? 'strip' : 'single';
      const width = Math.max(400, Math.round(Number(body.width) || 1200));
      const height = Math.max(400, Math.round(Number(body.height) || 1800));
      const orientation = width > height ? 'landscape' : 'portrait';
      const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const fileName = `${id}.png`;
      await fsp.writeFile(path.join(CUSTOM_FRAMES_DIR, fileName), decoded.buffer);

      const state = await readState();
      const nextNum = 10 + state.customFrames.length + 1;
      const isEvenStrip = category === 'strip' && slots.length >= 2 && slots.length % 2 === 0;
      const baseSlotCount = isEvenStrip ? slots.length / 2 : slots.length;
      const layoutBadge =
        category === 'strip'
          ? isEvenStrip
            ? `Custom Strip (${slots.length} Foto / ${baseSlotCount} Duplikat)`
            : `Custom Strip (${slots.length} Foto)`
          : `Custom ${orientation === 'landscape' ? 'Landscape' : 'Portrait'}, ${slots.length} Foto`;

      const frame = {
        id,
        number: nextNum,
        shortcutKey: `C${state.customFrames.length + 1}`,
        name,
        category,
        orientation,
        width,
        height,
        slotCount: baseSlotCount,
        description: String(body.description || 'Bingkai custom unggahan graphic designer (PNG transparan).').slice(0, 140),
        layoutBadge,
        palettePreview: ['#172B59', '#B92B27', '#F7F5F0'],
        isCustom: true,
        overlayUrl: `/api/custom-frames/${fileName}`,
        customSlots: slots,
      };

      const nextState = {
        ...state,
        customFrames: [...state.customFrames, frame],
      };
      await writeState(nextState);
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      return sendJson(res, 201, { frame, state: buildStateResponse(nextState) });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/custom-frames/')) {
      const id = decodeURIComponent(pathname.slice('/api/custom-frames/'.length));
      const state = await readState();
      const target = state.customFrames.find((f) => f.id === id);
      if (!target) {
        return sendError(res, 404, 'Bingkai custom tidak ditemukan.');
      }
      if (target.overlayUrl) {
        const fname = path.basename(target.overlayUrl);
        const resolved = safeResolveWithin(CUSTOM_FRAMES_DIR, fname);
        if (resolved) {
          await fsp.unlink(resolved).catch(() => {});
        }
      }
      const remaining = state.customFrames
        .filter((f) => f.id !== id)
        .map((f, idx) => ({
          ...f,
          number: 11 + idx,
          shortcutKey: `C${idx + 1}`,
        }));
      const nextState = { ...state, customFrames: remaining };
      await writeState(nextState);
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/sessions/')) {
      const id = decodeURIComponent(pathname.slice('/api/sessions/'.length));
      const state = await readState();
      const target = state.sessions.find((s) => s.id === id);
      if (!target) {
        return sendError(res, 404, 'Sesi tidak ditemukan.');
      }
      const refund = reqUrl.searchParams.get('refund') === 'true' ? (target.printCount || 0) : 0;
      const nextState = {
        ...state,
        usedSheets: Math.max(0, state.usedSheets - refund),
        sessions: state.sessions.filter((s) => s.id !== id),
      };
      await writeState(nextState);
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'POST' && pathname === '/api/quota/adjust') {
      const body = await parseJsonBody(req);
      const delta = Number(body.delta);
      const reason = String(body.reason || '').trim().slice(0, 140);
      if (!Number.isFinite(delta) || delta === 0) {
        return sendError(res, 400, 'Nilai penyesuaian kuota tidak valid.');
      }
      if (!reason) {
        return sendError(res, 400, 'Isi alasan penyesuaian kuota terlebih dahulu.');
      }

      const state = await readState();
      const prevUsed = state.usedSheets;
      const nextUsed = Math.max(0, prevUsed + Math.round(delta));
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        delta: nextUsed - prevUsed,
        reason,
        resultingUsedSheets: nextUsed,
      };

      const nextState = {
        ...state,
        usedSheets: nextUsed,
        adjustments: [entry, ...state.adjustments].slice(0, 50),
      };
      await writeState(nextState);
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    if (req.method === 'GET' && pathname === '/api/watch/status') {
      const state = await readState();
      const watchDir = path.resolve(state.settings.watchFolderPath || DEFAULT_WATCH_DIR);
      await updateWatcherTarget(watchDir);
      const listing = await listWatchFiles(watchDir);
      return sendJson(res, 200, {
        watchFolderPath: watchDir,
        exists: listing.exists,
        files: listing.files,
      });
    }

    if (req.method === 'GET' && pathname === '/api/watch/file') {
      const fileName = path.basename(reqUrl.searchParams.get('name') || '');
      if (!fileName) return sendError(res, 400, 'Nama file tidak ada.');
      const state = await readState();
      const watchDir = path.resolve(state.settings.watchFolderPath || DEFAULT_WATCH_DIR);
      const resolved = safeResolveWithin(watchDir, fileName);
      if (!resolved) return sendError(res, 400, 'Path file tidak valid.');
      return serveFile(res, resolved, 'no-store');
    }

    if (req.method === 'GET' && pathname === '/api/watch/events') {
      const state = await readState();
      await updateWatcherTarget(state.settings.watchFolderPath || DEFAULT_WATCH_DIR);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ watchFolderPath: activeWatchDir })}\n\n`);
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/system/open-folder') {
      const body = await parseJsonBody(req);
      const state = await readState();
      const targetDir = body.target === 'watch'
        ? path.resolve(state.settings.watchFolderPath || DEFAULT_WATCH_DIR)
        : OUTPUT_DIR;

      try {
        await fsp.mkdir(targetDir, { recursive: true });
        if (process.platform === 'win32') {
          execFile('explorer.exe', [targetDir], () => {});
        }
        return sendJson(res, 200, { opened: true, path: targetDir });
      } catch {
        return sendError(res, 500, 'Gagal membuka folder di Explorer.');
      }
    }

    if (req.method === 'POST' && pathname === '/api/system/reset-test-data') {
      const body = await parseJsonBody(req);
      const clearOrders = body.clearOrders !== false;
      const clearSessions = body.clearSessions === true;
      const resetQuota = body.resetQuota === true;

      const state = await readState();
      const nextState = {
        ...state,
        orders: clearOrders ? [] : state.orders,
        sessions: clearSessions ? [] : state.sessions,
        usedSheets: resetQuota ? 0 : state.usedSheets,
        adjustments: resetQuota ? [] : state.adjustments,
      };
      await writeState(nextState);
      broadcastOrdersEvent('orders-updated', { orders: nextState.orders });
      broadcastOrdersEvent('state-updated', { at: Date.now() });
      return sendJson(res, 200, buildStateResponse(nextState));
    }

    return sendError(res, 404, 'Endpoint API tidak ditemukan.');
  }

  async function handleStatic(req, res, reqUrl) {
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname.startsWith('/saved/')) {
      const rel = pathname.slice('/saved/'.length);
      const resolved = safeResolveWithin(OUTPUT_DIR, rel);
      if (!resolved) return sendError(res, 400, 'Path tidak valid.');
      return serveFile(res, resolved, 'no-store');
    }

    if (pathname.startsWith('/logos/')) {
      const rel = pathname.slice('/logos/'.length);
      const resolved = safeResolveWithin(path.join(PUBLIC_DIR, 'logos'), rel);
      if (!resolved) return sendError(res, 400, 'Path tidak valid.');
      return serveFile(res, resolved, 'public, max-age=86400', true);
    }

    const hasDist = fs.existsSync(DIST_DIR);
    if (!hasDist) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Server backend Photobooth Natal 2026 aktif. Jalankan Vite dev client atau npm run build.');
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolvedDist = safeResolveWithin(DIST_DIR, relPath);
    if (resolvedDist && fs.existsSync(resolvedDist) && fs.statSync(resolvedDist).isFile()) {
      const cache = relPath.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      return serveFile(res, resolvedDist, cache, true);
    }

    return serveFile(res, path.join(DIST_DIR, 'index.html'), 'no-cache', true);
  }

  const state = await readState();
  activeWatchDir = path.resolve(state.settings.watchFolderPath || DEFAULT_WATCH_DIR);
  await fsp.mkdir(activeWatchDir, { recursive: true }).catch(() => {});
  await seedWatchSnapshot(activeWatchDir);

  const pollTimer = setInterval(() => {
    void pollWatchFolder();
  }, 1200);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${requestedPort}`}`);
      if (reqUrl.pathname.startsWith('/api/')) {
        await handleApi(req, res, reqUrl);
      } else {
        await handleStatic(req, res, reqUrl);
      }
    } catch (err) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
      if (!res.headersSent) {
        sendError(res, statusCode, message);
      }
    }
  });
  server.requestTimeout = 0;

  const listenOnPort = (portToTry) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : portToTry;
        resolve(actualPort);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(portToTry, host);
    });

  let actualPort;
  try {
    actualPort = await listenOnPort(requestedPort);
  } catch (err) {
    if (err && err.code === 'EADDRINUSE' && requestedPort !== 0) {
      actualPort = await listenOnPort(0);
    } else {
      clearInterval(pollTimer);
      throw err;
    }
  }
  boundPort = actualPort;

  const clientHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const url = `http://${clientHost}:${actualPort}`;
  return {
    server,
    port: actualPort,
    url,
    storageDir,
    close: async () => {
      clearInterval(pollTimer);
      for (const res of sseClients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      for (const res of ordersSseClients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      ordersSseClients.clear();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer()
    .then((info) => {
      console.log(`Photobooth Natal 2026 - GKOI Maranatha berjalan di ${info.url}`);
    })
    .catch((err) => {
      console.error('Gagal menjalankan server:', err);
      process.exit(1);
    });
}
