export interface OptimizedPhotoResult {
  dataUrl: string;
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar dari HP.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format gambar tidak dapat dibaca browser.'));
    img.src = src;
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const markerIdx = dataUrl.indexOf(';base64,');
  if (markerIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - (markerIdx + 8);
  return Math.max(0, Math.floor((base64Len * 3) / 4));
}

export async function optimizePhonePhotoToJpegDataUrl(
  file: File,
  maxDimension = 2400,
  quality = 0.92
): Promise<OptimizedPhotoResult> {
  const originalBytes = file.size || 0;
  let objectUrl = '';

  try {
    objectUrl = URL.createObjectURL(file);
    let img: HTMLImageElement;
    try {
      img = await loadImageElement(objectUrl);
    } catch {
      const fallbackUrl = await readFileAsDataUrl(file);
      img = await loadImageElement(fallbackUrl);
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    const longest = Math.max(srcW, srcH);
    const ratio = longest > maxDimension ? maxDimension / longest : 1;
    const targetW = Math.max(1, Math.round(srcW * ratio));
    const targetH = Math.max(1, Math.round(srcH * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas tidak tersedia di browser.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      dataUrl,
      width: targetW,
      height: targetH,
      originalBytes,
      optimizedBytes: estimateDataUrlBytes(dataUrl),
    };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
