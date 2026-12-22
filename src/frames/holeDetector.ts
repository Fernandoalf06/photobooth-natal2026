import type { CustomSlotRect, FrameCategory } from '../types';

/**
 * Automatically detects interior transparent rectangles (photo slots) inside a
 * graphic designer's PNG overlay. Uses flood-fill from image borders first so
 * transparent rounded outer corners are never mistaken for photo slots.
 */
export function detectTransparentSlots(
  img: HTMLImageElement,
  category: FrameCategory
): CustomSlotRect[] {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW <= 0 || natH <= 0) return [];

  const maxDim = 450;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const sw = Math.max(16, Math.round(natW * scale));
  const sh = Math.max(16, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(img, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);

  const total = sw * sh;
  const isTransparent = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (data[i * 4 + 3] < 25) {
      isTransparent[i] = 1;
    }
  }

  // Flood-fill outer border-connected transparent pixels
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (idx: number) => {
    if (visited[idx] || !isTransparent[idx]) return;
    visited[idx] = 1;
    queue[tail] = idx;
    tail += 1;
  };

  for (let x = 0; x < sw; x += 1) {
    enqueue(x);
    enqueue((sh - 1) * sw + x);
  }
  for (let y = 0; y < sh; y += 1) {
    enqueue(y * sw);
    enqueue(y * sw + (sw - 1));
  }

  while (head < tail) {
    const idx = queue[head];
    head += 1;
    const x = idx % sw;
    const y = (idx - x) / sw;
    if (x > 0) enqueue(idx - 1);
    if (x < sw - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - sw);
    if (y < sh - 1) enqueue(idx + sw);
  }

  // BFS remaining interior transparent regions
  const minArea = total * 0.028;
  const minW = sw * 0.1;
  const minH = sh * 0.07;
  const rawRects: Array<{ x: number; y: number; w: number; h: number }> = [];

  for (let start = 0; start < total; start += 1) {
    if (!isTransparent[start] || visited[start]) continue;
    head = 0;
    tail = 0;
    visited[start] = 1;
    queue[tail] = start;
    tail += 1;

    let minX = sw;
    let maxX = 0;
    let minY = sh;
    let maxY = 0;
    let count = 0;

    while (head < tail) {
      const idx = queue[head];
      head += 1;
      count += 1;
      const x = idx % sw;
      const y = (idx - x) / sw;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && isTransparent[idx - 1] && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        queue[tail] = idx - 1;
        tail += 1;
      }
      if (x < sw - 1 && isTransparent[idx + 1] && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        queue[tail] = idx + 1;
        tail += 1;
      }
      if (y > 0 && isTransparent[idx - sw] && !visited[idx - sw]) {
        visited[idx - sw] = 1;
        queue[tail] = idx - sw;
        tail += 1;
      }
      if (y < sh - 1 && isTransparent[idx + sw] && !visited[idx + sw]) {
        visited[idx + sw] = 1;
        queue[tail] = idx + sw;
        tail += 1;
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (count >= minArea && bw >= minW && bh >= minH) {
      rawRects.push({ x: minX, y: minY, w: bw, h: bh });
    }
  }

  // Scale back to full image dimensions with +2px bleed under the PNG frame edge
  const scaled: CustomSlotRect[] = rawRects.map((r) => {
    const x = Math.max(0, Math.floor(r.x / scale) - 2);
    const y = Math.max(0, Math.floor(r.y / scale) - 2);
    const right = Math.min(natW, Math.ceil((r.x + r.w) / scale) + 2);
    const bottom = Math.min(natH, Math.ceil((r.y + r.h) / scale) + 2);
    return {
      x,
      y,
      w: Math.max(10, right - x),
      h: Math.max(10, bottom - y),
      radius: 0,
    };
  });

  // Sort predictably
  const midX = natW / 2;
  if (category === 'strip') {
    scaled.sort((a, b) => {
      const aCol = a.x + a.w / 2 < midX ? 0 : 1;
      const bCol = b.x + b.w / 2 < midX ? 0 : 1;
      if (aCol !== bCol) return aCol - bCol;
      return a.y - b.y;
    });
  } else {
    scaled.sort((a, b) => {
      if (Math.abs(a.y - b.y) > natH * 0.08) return a.y - b.y;
      return a.x - b.x;
    });
  }

  return scaled;
}
