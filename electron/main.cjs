const path = require('node:path');
const os = require('node:os');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, clipboard, dialog, ipcMain, session, shell } = require('electron');

const PRINT_CACHE_DIR = path.join(os.tmpdir(), 'photobooth-natal2026-print');

let mainWindow = null;
let serverHandle = null;

function resolveStorageDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'Photobooth-Natal-2026-Data');
  }
  if (app.isPackaged) {
    return path.join(app.getPath('documents'), 'Photobooth-Natal-2026');
  }
  return path.resolve(__dirname, '..');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createAppWindow() {
  const appDir = app.getAppPath();
  const storageDir = resolveStorageDir();

  // Auto-grant camera and clipboard permissions for our local workstation server
  const allowedLocalPermissions = new Set(['media', 'clipboard-sanitized-write', 'clipboard-read']);
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const reqUrl = details?.requestingUrl || '';
    if (allowedLocalPermissions.has(permission) && (!reqUrl || reqUrl.startsWith('http://127.0.0.1'))) {
      callback(true);
      return;
    }
    callback(permission === 'media');
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (
      allowedLocalPermissions.has(permission) &&
      (!requestingOrigin || requestingOrigin.startsWith('http://127.0.0.1'))
    ) {
      return true;
    }
    return false;
  });

  const serverEntryUrl = pathToFileURL(path.join(appDir, 'server', 'index.mjs')).href;
  const { startServer } = await import(serverEntryUrl);
  serverHandle = await startServer({
    appDir,
    storageDir,
    port: 3026,
    host: '127.0.0.1',
  });

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 680,
    title: 'Photobooth Natal 2026 | GKOI Maranatha',
    icon: path.join(appDir, 'build', 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#F7F5F0',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith('http://127.0.0.1')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  await mainWindow.loadURL(serverHandle.url);
  mainWindow.maximize();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('clipboard:write', (_event, text) => {
  clipboard.writeText(String(text ?? ''));
  return true;
});

ipcMain.handle('dialog:pick-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Pilih Watch Folder Kamera DSLR',
    buttonLabel: 'Pilih Folder Ini',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('print:get-printers', async () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { printers: [], error: 'Jendela aplikasi belum siap.' };
    }
    const list = await mainWindow.webContents.getPrintersAsync();
    return {
      printers: list.map((p) => ({
        name: p.name,
        displayName: p.displayName || p.name,
        isDefault: Boolean(p.isDefault),
        status: p.status,
      })),
      error: '',
    };
  } catch (err) {
    return {
      printers: [],
      error: err instanceof Error ? err.message : 'Gagal membaca daftar printer Windows.',
    };
  }
});

ipcMain.handle('print:html', async (_event, payload) => {
  const html = typeof payload?.html === 'string' ? payload.html : '';
  const orientation = payload?.orientation === 'landscape' ? 'landscape' : 'portrait';
  const silent = Boolean(payload?.silent);
  const deviceName = typeof payload?.deviceName === 'string' ? payload.deviceName.trim() : '';
  const copies = Math.max(1, Math.min(20, Number(payload?.copies) || 1));
  const paperKind = payload?.paperKind === 'a4' ? 'a4' : '4r';
  if (!html) {
    return { success: false, cancelled: false, error: 'Konten cetak kosong.' };
  }

  const tmpPath = path.join(
    os.tmpdir(),
    `photobooth-print-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`
  );
  let printWin = null;

  try {
    await fsp.writeFile(tmpPath, html, 'utf8');

    printWin = new BrowserWindow({
      show: false,
      width: 800,
      height: 1000,
      parent: mainWindow || undefined,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    await printWin.loadFile(tmpPath);

    await printWin.webContents.executeJavaScript(`
      Promise.all(
        Array.from(document.images).map((img) => {
          if (img.complete) {
            return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
          }
          return new Promise((resolve) => {
            img.addEventListener('load', () => {
              if (typeof img.decode === 'function') {
                img.decode().catch(() => {}).finally(resolve);
              } else {
                resolve();
              }
            }, { once: true });
            img.addEventListener('error', resolve, { once: true });
          });
        })
      );
    `);

    const printOptions = {
      silent,
      printBackground: true,
      margins: { marginType: 'none' },
      landscape: orientation === 'landscape',
      copies,
    };
    if (deviceName) {
      printOptions.deviceName = deviceName;
    }
    if (silent) {
      printOptions.pageSize = paperKind === 'a4' ? 'A4' : { width: 101600, height: 152400 };
    }

    return await new Promise((resolve) => {
      printWin.webContents.print(printOptions, (success, failureReason) => {
        const reasonText = String(failureReason || '');
        const cancelled = !success && /cancel/i.test(reasonText);
        if (printWin && !printWin.isDestroyed()) {
          printWin.destroy();
        }
        void fsp.unlink(tmpPath).catch(() => {});
        resolve({
          success: Boolean(success),
          cancelled,
          error: success ? '' : reasonText || 'Pencetakan gagal atau dibatalkan.',
        });
      });
    });
  } catch (err) {
    if (printWin && !printWin.isDestroyed()) {
      printWin.destroy();
    }
    void fsp.unlink(tmpPath).catch(() => {});
    return {
      success: false,
      cancelled: false,
      error: err instanceof Error ? err.message : 'Gagal membuka dialog cetak.',
    };
  }
});

async function cleanupOldPrintFiles() {
  try {
    await fsp.mkdir(PRINT_CACHE_DIR, { recursive: true });
    const entries = await fsp.readdir(PRINT_CACHE_DIR, { withFileTypes: true });
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(PRINT_CACHE_DIR, entry.name);
      const stat = await fsp.stat(fullPath).catch(() => null);
      if (stat && stat.mtimeMs < cutoff) {
        await fsp.unlink(fullPath).catch(() => {});
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

ipcMain.handle('print:pdf-preview', async (_event, payload) => {
  const html = typeof payload?.html === 'string' ? payload.html : '';
  const paperKind = payload?.paperKind === '4r' ? '4r' : 'a4';
  const landscape = Boolean(payload?.landscape);
  if (!html) {
    return { success: false, cancelled: false, error: 'Konten pratinjau kosong.' };
  }

  const safePdfName = path
    .basename(String(payload?.fileName || `Pratinjau-Photobooth-${Date.now()}.pdf`))
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const tmpHtmlPath = path.join(
    os.tmpdir(),
    `photobooth-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`
  );
  let printWin = null;

  try {
    await fsp.mkdir(PRINT_CACHE_DIR, { recursive: true });
    await fsp.writeFile(tmpHtmlPath, html, 'utf8');

    printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      parent: mainWindow || undefined,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    await printWin.loadFile(tmpHtmlPath);
    await printWin.webContents.executeJavaScript(`
      Promise.all(
        Array.from(document.images).map((img) => {
          if (img.complete) {
            return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
          }
          return new Promise((resolve) => {
            img.addEventListener('load', () => {
              if (typeof img.decode === 'function') {
                img.decode().catch(() => {}).finally(resolve);
              } else {
                resolve();
              }
            }, { once: true });
            img.addEventListener('error', resolve, { once: true });
          });
        })
      );
    `);

    const pdfBuffer = await printWin.webContents.printToPDF({
      pageSize: paperKind === 'a4' ? 'A4' : { width: 4, height: 6 },
      landscape,
      printBackground: true,
      preferCSSPageSize: true,
    });

    const pdfPath = path.join(PRINT_CACHE_DIR, safePdfName);
    await fsp.writeFile(pdfPath, pdfBuffer);
    const openError = await shell.openPath(pdfPath);
    if (openError) {
      return { success: false, cancelled: false, error: openError };
    }
    return { success: true };
  } catch (err) {
    return {
      success: false,
      cancelled: false,
      error: err instanceof Error ? err.message : 'Gagal membuat pratinjau PDF.',
    };
  } finally {
    if (printWin && !printWin.isDestroyed()) {
      printWin.destroy();
    }
    void fsp.unlink(tmpHtmlPath).catch(() => {});
  }
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  void cleanupOldPrintFiles();
  void createAppWindow().catch((err) => {
    dialog.showErrorBox(
      'Gagal Membuka Photobooth Natal 2026',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  });
});

app.on('window-all-closed', async () => {
  if (serverHandle) {
    try {
      await serverHandle.close();
    } catch {
      // ignore close errors
    }
    serverHandle = null;
  }
  app.quit();
});
