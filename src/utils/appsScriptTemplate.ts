export function generateGoogleAppsScript(secret: string, defaultFolderId = ''): string {
  const safeSecret = JSON.stringify(secret || 'GANTI-KODE-RAHASIA');
  const safeFolder = JSON.stringify(defaultFolderId || '');

  return `// Google Apps Script Bridge untuk Photobooth Natal 2026 - GKOI Maranatha
// Cara pasang:
// 1. Buka https://script.google.com lalu klik "New project"
// 2. Hapus kode lama dan tempel seluruh script ini, lalu klik Save
// 3. Klik "Deploy" > "New deployment" > pilih jenis "Web app"
// 4. Execute as: "Me" | Who has access: "Anyone"
// 5. Klik Deploy, setujui izin Google Drive, lalu salin URL Web App ke Pengaturan Photobooth

var API_SECRET = ${safeSecret};
var DEFAULT_PARENT_FOLDER_ID = ${safeFolder};

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getParentFolder(overrideId) {
  var id = (overrideId || DEFAULT_PARENT_FOLDER_ID || '').trim();
  if (id) {
    return DriveApp.getFolderById(id);
  }
  return DriveApp.getRootFolder();
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (API_SECRET && payload.secret !== API_SECRET) {
      return jsonResponse({ ok: false, error: 'Secret tidak cocok. Periksa Pengaturan aplikasi.' });
    }

    var action = payload.action || '';

    if (action === 'ping') {
      var parent = getParentFolder(payload.parentFolderId);
      return jsonResponse({
        ok: true,
        folderId: parent.getId(),
        folderName: parent.getName()
      });
    }

    if (action === 'create-folder') {
      var targetParent = getParentFolder(payload.parentFolderId);
      var folderName = String(payload.folderName || ('Photobooth-' + Date.now()));
      var folder = targetParent.createFolder(folderName);
      folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return jsonResponse({
        ok: true,
        folderId: folder.getId(),
        folderUrl: folder.getUrl()
      });
    }

    if (action === 'upload-file') {
      var folderId = String(payload.folderId || '');
      if (!folderId) {
        return jsonResponse({ ok: false, error: 'folderId kosong.' });
      }
      var dest = DriveApp.getFolderById(folderId);
      var mimeType = String(payload.mimeType || 'image/png');
      var fileName = String(payload.fileName || ('foto-' + Date.now() + '.png'));
      var bytes = Utilities.base64Decode(String(payload.base64 || ''));
      var blob = Utilities.newBlob(bytes, mimeType, fileName);
      var file = dest.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      return jsonResponse({
        ok: true,
        fileId: file.getId(),
        fileUrl: file.getUrl()
      });
    }

    return jsonResponse({ ok: false, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
`;
}
