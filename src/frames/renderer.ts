import type {
  AppSettings,
  FrameDefinition,
  LoadedLogos,
  PhotoSlot,
  PhotoTransform,
  StripSlotMode,
} from '../types';
import { getEffectiveSlotCount } from './definitions';

export interface SlotRect {
  slotIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getFrameSlotRects(
  frame: FrameDefinition,
  stripMode: StripSlotMode = 'independent'
): SlotRect[] {
  if (frame.isCustom && frame.customSlots && frame.customSlots.length > 0) {
    const count = frame.customSlots.length;
    const isDupStrip =
      frame.category === 'strip' &&
      stripMode === 'duplicate' &&
      count >= 2 &&
      count % 2 === 0;
    const half = count / 2;
    return frame.customSlots.map((rect, idx) => ({
      slotIndex: isDupStrip && idx >= half ? idx - half : idx,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    }));
  }

  switch (frame.id) {
    case 'classic-red-gold':
      return [{ slotIndex: 0, x: 72, y: 64, w: 1656, h: 944 }];
    case 'holy-night-bethlehem':
      return [{ slotIndex: 0, x: 74, y: 102, w: 1652, h: 904 }];
    case 'evergreen-pine-snow':
      return [{ slotIndex: 0, x: 72, y: 178, w: 1056, h: 1320 }];
    case 'warm-polaroid-christmas':
      return [{ slotIndex: 0, x: 76, y: 76, w: 1048, h: 1280 }];
    case 'joyful-ornaments':
      return [{ slotIndex: 0, x: 72, y: 72, w: 1220, h: 1056 }];
    case 'strip-classic-festive':
    case 'strip-pine-lights':
    case 'strip-minimal-white-gold':
    case 'strip-starlight-navy':
    case 'strip-candy-cane': {
      const cfg =
        frame.id === 'strip-classic-festive'
          ? { count: 3, x: 42, startY: 120, w: 516, h: 420, gap: 24 }
          : frame.id === 'strip-pine-lights'
          ? { count: 3, x: 42, startY: 136, w: 516, h: 414, gap: 24 }
          : frame.id === 'strip-minimal-white-gold'
          ? { count: 3, x: 42, startY: 140, w: 516, h: 416, gap: 22 }
          : frame.id === 'strip-starlight-navy'
          ? { count: 4, x: 42, startY: 114, w: 516, h: 312, gap: 20 }
          : { count: 3, x: 44, startY: 122, w: 512, h: 414, gap: 22 };
      const rightOffset = stripMode === 'independent' ? cfg.count : 0;
      const rects: SlotRect[] = [];
      for (let i = 0; i < cfg.count; i += 1) {
        rects.push({
          slotIndex: i,
          x: cfg.x,
          y: cfg.startY + i * (cfg.h + cfg.gap),
          w: cfg.w,
          h: cfg.h,
        });
      }
      for (let i = 0; i < cfg.count; i += 1) {
        rects.push({
          slotIndex: rightOffset + i,
          x: 600 + cfg.x,
          y: cfg.startY + i * (cfg.h + cfg.gap),
          w: cfg.w,
          h: cfg.h,
        });
      }
      return rects;
    }
    default:
      return [{ slotIndex: 0, x: 72, y: 64, w: 1656, h: 944 }];
  }
}

let activeTransforms: Array<PhotoTransform | undefined> = [];
let activeHighlightSlot: number | undefined;

const SERIF_FONT = '"Fraunces", "Playfair Display", Georgia, serif';
const EDITORIAL_FONT = '"Playfair Display", "Fraunces", Georgia, serif';
const SANS_FONT = '"Plus Jakarta Sans", "Segoe UI", Arial, sans-serif';

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat gambar: ${url}`));
    img.src = url;
  });
}

const overlayCache = new Map<string, HTMLImageElement>();

export async function preloadOverlayImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const cached = overlayCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }
  try {
    const img = await loadImage(url);
    overlayCache.set(url, img);
    return img;
  } catch {
    return null;
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawPhotoSlot(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  slotIndex: number,
  options: {
    radius?: number;
    placeholderBg?: string;
    placeholderStroke?: string;
    placeholderText?: string;
    borderColor?: string;
    borderWidth?: number;
  } = {}
): void {
  const {
    radius = 12,
    placeholderBg = '#ECE7DC',
    placeholderStroke = '#C9C0B0',
    placeholderText = '#596070',
    borderColor,
    borderWidth = 0,
  } = options;

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const imgAspect = img.naturalWidth / img.naturalHeight;
    const boxAspect = w / h;
    let baseW = w;
    let baseH = h;

    if (imgAspect > boxAspect) {
      baseH = h;
      baseW = h * imgAspect;
    } else {
      baseW = w;
      baseH = w / imgAspect;
    }

    const transform = activeTransforms[slotIndex];
    const zoom = clamp(transform?.zoom ?? 1, 1, 3);
    const offsetX = clamp(transform?.offsetX ?? 0, -1, 1);
    const offsetY = clamp(transform?.offsetY ?? 0, -1, 1);

    const drawW = baseW * zoom;
    const drawH = baseH * zoom;
    const maxPanX = Math.max(0, (drawW - w) / 2);
    const maxPanY = Math.max(0, (drawH - h) / 2);

    const drawX = x - (drawW - w) / 2 + offsetX * maxPanX;
    const drawY = y - (drawH - h) / 2 + offsetY * maxPanY;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  } else {
    ctx.fillStyle = placeholderBg;
    ctx.fillRect(x, y, w, h);

    // Subtle inner camera target crosshairs
    ctx.strokeStyle = placeholderStroke;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 10]);
    ctx.strokeRect(x + 18, y + 18, w - 36, h - 36);
    ctx.setLineDash([]);

    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.fillStyle = placeholderText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelSize = Math.max(22, Math.round(Math.min(w, h) * 0.085));
    ctx.font = `700 ${labelSize}px ${SANS_FONT}`;
    ctx.fillText(`Foto ${slotIndex + 1}`, cx, cy - labelSize * 0.35);

    ctx.font = `500 ${Math.round(labelSize * 0.62)}px ${SANS_FONT}`;
    ctx.fillText('Siap diambil atau diunggah', cx, cy + labelSize * 0.65);
  }
  ctx.restore();

  if (borderColor && borderWidth > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.stroke();
    ctx.restore();
  }

  // Interactive focus ring only during live Studio editing (never during export)
  if (activeHighlightSlot === slotIndex) {
    ctx.save();
    drawRoundedRectPath(ctx, x + 4, y + 4, w - 8, h - 8, Math.max(2, radius - 2));
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = '#B92B27';
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 10]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  initialSize: number,
  minSize: number,
  fontTemplate: (size: number) => string,
  color: string,
  align: CanvasTextAlign = 'center'
): number {
  const clean = text.trim();
  if (!clean) return initialSize;
  let size = initialSize;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  while (size > minSize) {
    ctx.font = fontTemplate(size);
    if (ctx.measureText(clean).width <= maxWidth) break;
    size -= 1;
  }
  ctx.font = fontTemplate(size);
  ctx.fillStyle = color;
  ctx.fillText(clean, x, y, maxWidth);
  return size;
}

function drawLogoEmblem(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  size: number,
  onDarkBg: boolean
): void {
  if (!img || img.naturalWidth === 0) return;
  ctx.save();
  if (onDarkBg) {
    const pad = size * 0.14;
    ctx.fillStyle = 'rgba(255, 252, 245, 0.94)';
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2 + pad, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(218, 174, 88, 0.65)';
    ctx.lineWidth = Math.max(1.5, size * 0.03);
    ctx.stroke();
  }
  const ratio = img.naturalWidth / img.naturalHeight;
  let drawW = size;
  let drawH = size;
  if (ratio > 1) {
    drawH = size / ratio;
  } else {
    drawW = size * ratio;
  }
  ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  ctx.restore();
}

function drawLogosPair(
  ctx: CanvasRenderingContext2D,
  logos: LoadedLogos,
  settings: AppSettings,
  centerX: number,
  centerY: number,
  logoSize: number,
  gap: number,
  onDarkBg: boolean
): void {
  const items: HTMLImageElement[] = [];
  if (settings.showChurchLogo && logos.churchImg) items.push(logos.churchImg);
  if (settings.showCommitteeLogo && logos.committeeImg) items.push(logos.committeeImg);
  if (items.length === 0) return;
  if (items.length === 1) {
    drawLogoEmblem(ctx, items[0], centerX, centerY, logoSize, onDarkBg);
    return;
  }
  const offset = logoSize / 2 + gap / 2;
  drawLogoEmblem(ctx, items[0], centerX - offset, centerY, logoSize, onDarkBg);
  drawLogoEmblem(ctx, items[1], centerX + offset, centerY, logoSize, onDarkBg);
}

// --- Custom Vector Christmas Ornaments ---

function drawHollyCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  rotationRad = 0
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotationRad);
  ctx.scale(scale, scale);

  const drawLeaf = (angle: number, fill: string) => {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(18, -16, 44, -8);
    ctx.quadraticCurveTo(36, 4, 52, 8);
    ctx.quadraticCurveTo(32, 18, 22, 12);
    ctx.quadraticCurveTo(10, 14, 0, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(4, 1);
    ctx.lineTo(42, 3);
    ctx.stroke();
    ctx.restore();
  };

  drawLeaf(-0.55, '#1B5E3A');
  drawLeaf(0.45, '#247147');
  drawLeaf(2.55, '#195032');

  const berries = [
    [-5, -4, 6.2],
    [6, -3, 5.8],
    [0, 5, 6.4],
  ];
  for (const [bx, by, br] of berries) {
    ctx.fillStyle = '#C92A2A';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.arc(bx - 2, by - 2, br * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBethlehemStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  color: string,
  withHalo = true
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (withHalo) {
    const grad = ctx.createRadialGradient(0, 0, outerR * 0.1, 0, 0, outerR * 2.1);
    grad.addColorStop(0, 'rgba(246, 211, 118, 0.42)');
    grad.addColorStop(1, 'rgba(246, 211, 118, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  const points = 8;
  for (let i = 0; i < points * 2; i += 1) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const isCardinal = i % 4 === 0;
    const isDiagonal = i % 4 === 2;
    const r = i % 2 === 0
      ? (isCardinal ? outerR * 1.15 : isDiagonal ? outerR * 0.72 : outerR)
      : outerR * 0.22;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSnowflake(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  alpha = 0.5
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = Math.max(1.5, r * 0.11);
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.24, -r * 0.74);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.24, -r * 0.74);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBauble(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  stringLen: number,
  radius: number,
  color: string,
  goldColor: string
): void {
  ctx.save();
  ctx.strokeStyle = goldColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx, topY + stringLen);
  ctx.stroke();

  const cy = topY + stringLen + radius;
  ctx.fillStyle = goldColor;
  ctx.fillRect(cx - radius * 0.24, cy - radius - 8, radius * 0.48, 10);

  const grad = ctx.createRadialGradient(
    cx - radius * 0.3,
    cy - radius * 0.3,
    radius * 0.12,
    cx,
    cy,
    radius
  );
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.28, color);
  grad.addColorStop(1, '#1A0B0B');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.28, cy - radius * 0.28, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal decorative gold band
  ctx.strokeStyle = goldColor;
  ctx.lineWidth = Math.max(2, radius * 0.11);
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.92, cy);
  ctx.lineTo(cx + radius * 0.92, cy);
  ctx.stroke();
  ctx.restore();
}

function drawFairyLightsArc(
  ctx: CanvasRenderingContext2D,
  startX: number,
  endX: number,
  baseY: number,
  sag: number,
  count: number
): void {
  ctx.save();
  ctx.strokeStyle = '#335942';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(startX, baseY);
  ctx.quadraticCurveTo((startX + endX) / 2, baseY + sag, endX, baseY);
  ctx.stroke();

  const colors = ['#F7D06B', '#F08C4B', '#FFF0B8', '#D94B43'];
  for (let i = 1; i < count; i += 1) {
    const t = i / count;
    const x = (1 - t) * (1 - t) * startX + 2 * (1 - t) * t * ((startX + endX) / 2) + t * t * endX;
    const y = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * (baseY + sag) + t * t * baseY;
    const c = colors[i % colors.length];

    const halo = ctx.createRadialGradient(x, y + 7, 1, x, y + 7, 18);
    halo.addColorStop(0, 'rgba(255, 224, 130, 0.72)');
    halo.addColorStop(1, 'rgba(255, 224, 130, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y + 7, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(x, y + 8, 5.2, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// --- 5 Single Full 4R Frames ---

function renderClassicRedGold(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos
): void {
  const W = 1800;
  const H = 1200;

  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#6B1317');
  bgGrad.addColorStop(0.5, '#831B20');
  bgGrad.addColorStop(1, '#580E12');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Outer double gold rules
  ctx.strokeStyle = '#DFB664';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.strokeStyle = 'rgba(223, 182, 100, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(40, 40, W - 80, H - 80);

  // Photo area
  drawPhotoSlot(ctx, photos[0] || null, 72, 64, 1656, 944, 0, {
    radius: 8,
    borderColor: '#E8CA80',
    borderWidth: 5,
  });

  // Corner holly embellishments
  drawHollyCluster(ctx, 84, 72, 1.15, 0.15);
  drawHollyCluster(ctx, W - 84, 72, 1.15, 2.95);

  // Footer band (y: 1024..1156)
  drawLogosPair(ctx, logos, settings, 164, 1094, 74, 18, true);

  drawFittedText(
    ctx,
    `"${settings.themeTitle}"`,
    900,
    1066,
    1120,
    38,
    24,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    '#FDF7EB'
  );
  drawFittedText(
    ctx,
    `${settings.churchName}  |  ${settings.bibleVerse}  |  ${settings.eventDate}`,
    900,
    1120,
    1160,
    22,
    15,
    (s) => `600 ${s}px ${SANS_FONT}`,
    '#F0D594'
  );

  // Right-side festive badge text
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#F7E7C4';
  ctx.font = `italic 600 28px ${EDITORIAL_FONT}`;
  ctx.fillText('Natal 2026', W - 78, 1094);
  ctx.restore();
}

function renderHolyNightBethlehem(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos
): void {
  const W = 1800;
  const H = 1200;

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0E1C38');
  grad.addColorStop(0.55, '#162A52');
  grad.addColorStop(1, '#0C1730');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle starfield around perimeter
  const starCoords = [
    [95, 86, 12], [210, 62, 8], [1580, 68, 10], [1708, 92, 13],
    [54, 480, 7], [1746, 510, 8], [142, 1070, 9], [1655, 1085, 11],
  ];
  for (const [sx, sy, sr] of starCoords) {
    drawBethlehemStar(ctx, sx, sy, sr, '#F0CA74', false);
  }

  // Gold hairline frame
  ctx.strokeStyle = '#C9A24D';
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, W - 60, H - 60);

  // Top center Star of Bethlehem
  drawBethlehemStar(ctx, 900, 66, 26, '#F5D684', true);

  drawPhotoSlot(ctx, photos[0] || null, 74, 102, 1652, 904, 0, {
    radius: 10,
    borderColor: '#E5C16C',
    borderWidth: 4,
  });

  drawLogosPair(ctx, logos, settings, 162, 1092, 74, 18, true);

  drawFittedText(
    ctx,
    settings.themeTitle,
    900,
    1064,
    1120,
    38,
    24,
    (s) => `700 ${s}px ${EDITORIAL_FONT}`,
    '#FFFFFF'
  );
  drawFittedText(
    ctx,
    `${settings.churchName}  •  ${settings.bibleVerse}  •  ${settings.eventDate}`,
    900,
    1118,
    1180,
    22,
    15,
    (s) => `500 ${s}px ${SANS_FONT}`,
    '#E8CC88'
  );

  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#E8CC88';
  ctx.font = `600 24px ${SERIF_FONT}`;
  ctx.fillText('Merry Christmas', W - 74, 1078);
  ctx.font = `500 18px ${SANS_FONT}`;
  ctx.fillStyle = '#B8C6E0';
  ctx.fillText('Panitia HBG 2026', W - 74, 1114);
  ctx.restore();
}

function renderEvergreenPineSnow(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos
): void {
  const W = 1200;
  const H = 1800;

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#163B2B');
  grad.addColorStop(0.5, '#1E4C37');
  grad.addColorStop(1, '#123123');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Cream border mat inside dark green
  ctx.strokeStyle = '#DFC384';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Snowflakes in upper corners
  drawSnowflake(ctx, 106, 98, 28, '#FFFFFF', 0.45);
  drawSnowflake(ctx, W - 106, 98, 28, '#FFFFFF', 0.45);
  drawSnowflake(ctx, 168, 146, 16, '#E8F3EE', 0.35);
  drawSnowflake(ctx, W - 168, 146, 16, '#E8F3EE', 0.35);

  // Top header
  drawFittedText(
    ctx,
    settings.churchName,
    600,
    92,
    840,
    30,
    20,
    (s) => `700 ${s}px ${SANS_FONT}`,
    '#F5E0A9'
  );
  drawFittedText(
    ctx,
    'Perayaan Natal 2026',
    600,
    136,
    780,
    34,
    22,
    (s) => `italic 600 ${s}px ${EDITORIAL_FONT}`,
    '#FFFFFF'
  );

  // Portrait photo slot
  drawPhotoSlot(ctx, photos[0] || null, 72, 178, 1056, 1320, 0, {
    radius: 12,
    borderColor: '#FAF5EA',
    borderWidth: 10,
  });

  // Footer
  drawLogosPair(ctx, logos, settings, 180, 1642, 82, 18, true);

  drawFittedText(
    ctx,
    `"${settings.themeTitle}"`,
    700,
    1588,
    780,
    36,
    22,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    '#FFFFFF'
  );
  drawFittedText(
    ctx,
    settings.bibleVerse,
    700,
    1642,
    760,
    24,
    17,
    (s) => `700 ${s}px ${SANS_FONT}`,
    '#F3D487'
  );
  drawFittedText(
    ctx,
    settings.eventDate,
    700,
    1692,
    780,
    21,
    15,
    (s) => `500 ${s}px ${SANS_FONT}`,
    '#D6E6DD'
  );
}

function renderWarmPolaroidChristmas(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos
): void {
  const W = 1200;
  const H = 1800;

  ctx.fillStyle = '#F6F1E6';
  ctx.fillRect(0, 0, W, H);

  // Subtle classic gold inner rule
  ctx.strokeStyle = '#D6C8AE';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // Clean Polaroid photo frame
  drawPhotoSlot(ctx, photos[0] || null, 76, 76, 1048, 1280, 0, {
    radius: 4,
    borderColor: '#E2D9C7',
    borderWidth: 3,
  });

  // Top-left & top-right holly accents overlapping frame corner neatly
  drawHollyCluster(ctx, 94, 94, 1.05, 0.25);

  // Generous Polaroid caption area below photo
  drawLogosPair(ctx, logos, settings, 600, 1448, 86, 28, false);

  drawFittedText(
    ctx,
    `"${settings.themeTitle}"`,
    600,
    1546,
    1020,
    40,
    24,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    '#172B59'
  );
  drawFittedText(
    ctx,
    `${settings.churchName}  |  ${settings.bibleVerse}`,
    600,
    1614,
    1000,
    26,
    18,
    (s) => `700 ${s}px ${SANS_FONT}`,
    '#B92B27'
  );
  drawFittedText(
    ctx,
    settings.eventDate,
    600,
    1672,
    1000,
    23,
    16,
    (s) => `500 ${s}px ${SANS_FONT}`,
    '#4A5162'
  );
}

function renderJoyfulOrnaments(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos
): void {
  const W = 1800;
  const H = 1200;

  ctx.fillStyle = '#FFF9EE';
  ctx.fillRect(0, 0, W, H);

  // Crimson & pine accent frame border
  ctx.strokeStyle = '#B92B27';
  ctx.lineWidth = 14;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.strokeStyle = '#1E563B';
  ctx.lineWidth = 3;
  ctx.strokeRect(44, 44, W - 88, H - 88);

  // Photo on left/center-left, festive card panel on right
  drawPhotoSlot(ctx, photos[0] || null, 72, 72, 1220, 1056, 0, {
    radius: 12,
    borderColor: '#D8CDBB',
    borderWidth: 3,
  });

  // Right festive panel (x: 1320..1730)
  const panelCx = 1525;
  drawBauble(ctx, 1410, 44, 70, 38, '#B92B27', '#D6A448');
  drawBauble(ctx, 1525, 44, 112, 46, '#1E563B', '#D6A448');
  drawBauble(ctx, 1640, 44, 62, 34, '#C88D2A', '#FFF6DF');

  drawFittedText(
    ctx,
    'Selamat Natal',
    panelCx,
    330,
    370,
    44,
    28,
    (s) => `italic 700 ${s}px ${EDITORIAL_FONT}`,
    '#B92B27'
  );
  drawFittedText(
    ctx,
    '2026',
    panelCx,
    392,
    360,
    46,
    30,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    '#172B59'
  );

  // Divider line
  ctx.strokeStyle = '#D8C7A6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(1375, 444);
  ctx.lineTo(1675, 444);
  ctx.stroke();

  drawFittedText(
    ctx,
    settings.churchName,
    panelCx,
    494,
    380,
    26,
    18,
    (s) => `700 ${s}px ${SANS_FONT}`,
    '#172B59'
  );
  drawFittedText(
    ctx,
    `"${settings.themeTitle}"`,
    panelCx,
    556,
    390,
    24,
    16,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    '#1E563B'
  );
  drawFittedText(
    ctx,
    settings.bibleVerse,
    panelCx,
    608,
    360,
    22,
    16,
    (s) => `600 ${s}px ${SANS_FONT}`,
    '#B92B27'
  );
  drawFittedText(
    ctx,
    settings.eventDate,
    panelCx,
    662,
    380,
    18,
    13,
    (s) => `500 ${s}px ${SANS_FONT}`,
    '#4A5162'
  );

  drawLogosPair(ctx, logos, settings, panelCx, 850, 108, 22, false);
  drawHollyCluster(ctx, panelCx, 1055, 1.15, 0);
}

// --- 5 Cut-in-Half 2-Strip Collage Frames (Each strip is 600x1800; supports independent or duplicate slots) ---

function renderTwoStrips(
  ctx: CanvasRenderingContext2D,
  settings: AppSettings,
  rightPhotoOffset: number,
  drawOneStrip: (sctx: CanvasRenderingContext2D, photoOffset: number) => void
): void {
  const halfW = 600;
  const fullH = 1800;

  // Draw left half (0..600)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, halfW, fullH);
  ctx.clip();
  drawOneStrip(ctx, 0);
  ctx.restore();

  // Draw right half (600..1200)
  ctx.save();
  ctx.beginPath();
  ctx.rect(halfW, 0, halfW, fullH);
  ctx.clip();
  ctx.translate(halfW, 0);
  drawOneStrip(ctx, rightPhotoOffset);
  ctx.restore();

  if (settings.showCutGuide) {
    ctx.save();
    // Dashed center guide
    ctx.strokeStyle = 'rgba(130, 130, 130, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(halfW, 0);
    ctx.lineTo(halfW, fullH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top and bottom solid crop ticks for paper trimmer alignment
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(halfW, 0);
    ctx.lineTo(halfW, 24);
    ctx.moveTo(halfW, fullH - 24);
    ctx.lineTo(halfW, fullH);
    ctx.stroke();
    ctx.restore();
  }
}

function drawStripHeaderFooterLight(
  ctx: CanvasRenderingContext2D,
  settings: AppSettings,
  logos: LoadedLogos,
  accentColor: string,
  inkColor: string,
  onDarkBg: boolean
): void {
  // Bottom identity footer inside a 600px strip
  drawLogosPair(ctx, logos, settings, 300, 1545, 58, 16, onDarkBg);
  drawFittedText(
    ctx,
    settings.churchName,
    300,
    1608,
    520,
    24,
    16,
    (s) => `700 ${s}px ${SANS_FONT}`,
    accentColor
  );
  drawFittedText(
    ctx,
    `"${settings.themeTitle}"`,
    300,
    1646,
    530,
    21,
    14,
    (s) => `700 ${s}px ${SERIF_FONT}`,
    inkColor
  );
  drawFittedText(
    ctx,
    `${settings.bibleVerse} | ${settings.eventDate}`,
    300,
    1694,
    530,
    15,
    11,
    (s) => `500 ${s}px ${SANS_FONT}`,
    onDarkBg ? '#D8DFEF' : '#4A5162'
  );
}

function renderClassicFestiveStrip(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  stripMode: StripSlotMode
): void {
  const rightOffset = stripMode === 'independent' ? 3 : 0;
  renderTwoStrips(ctx, settings, rightOffset, (sctx, photoOffset) => {
    const bg = sctx.createLinearGradient(0, 0, 0, 1800);
    bg.addColorStop(0, '#72161B');
    bg.addColorStop(0.5, '#8A1E24');
    bg.addColorStop(1, '#611015');
    sctx.fillStyle = bg;
    sctx.fillRect(0, 0, 600, 1800);

    sctx.strokeStyle = '#DFB664';
    sctx.lineWidth = 3;
    sctx.strokeRect(20, 20, 560, 1760);

    drawFittedText(
      sctx,
      'Natal 2026',
      300,
      72,
      460,
      36,
      24,
      (s) => `italic 700 ${s}px ${EDITORIAL_FONT}`,
      '#FDF6E4'
    );
    drawHollyCluster(sctx, 64, 62, 0.72, 0.2);
    drawHollyCluster(sctx, 536, 62, 0.72, 2.9);

    const slotW = 516;
    const slotH = 420;
    const startY = 120;
    const gap = 24;
    for (let i = 0; i < 3; i += 1) {
      const slotIdx = photoOffset + i;
      drawPhotoSlot(sctx, photos[slotIdx] || null, 42, startY + i * (slotH + gap), slotW, slotH, slotIdx, {
        radius: 8,
        borderColor: '#E8CA80',
        borderWidth: 3,
      });
    }

    drawStripHeaderFooterLight(sctx, settings, logos, '#F5D890', '#FFFFFF', true);
  });
}

function renderPineLightsStrip(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  stripMode: StripSlotMode
): void {
  const rightOffset = stripMode === 'independent' ? 3 : 0;
  renderTwoStrips(ctx, settings, rightOffset, (sctx, photoOffset) => {
    const bg = sctx.createLinearGradient(0, 0, 0, 1800);
    bg.addColorStop(0, '#163A2B');
    bg.addColorStop(1, '#102A1F');
    sctx.fillStyle = bg;
    sctx.fillRect(0, 0, 600, 1800);

    sctx.strokeStyle = '#C9A75A';
    sctx.lineWidth = 2.5;
    sctx.strokeRect(20, 20, 560, 1760);

    drawFairyLightsArc(sctx, 28, 572, 42, 34, 8);
    drawFittedText(
      sctx,
      'Joy to the World',
      300,
      102,
      480,
      28,
      20,
      (s) => `italic 700 ${s}px ${EDITORIAL_FONT}`,
      '#F7DF9C'
    );

    const slotW = 516;
    const slotH = 414;
    const startY = 136;
    const gap = 24;
    for (let i = 0; i < 3; i += 1) {
      const slotIdx = photoOffset + i;
      drawPhotoSlot(sctx, photos[slotIdx] || null, 42, startY + i * (slotH + gap), slotW, slotH, slotIdx, {
        radius: 10,
        borderColor: '#F3ECD8',
        borderWidth: 5,
      });
    }

    drawStripHeaderFooterLight(sctx, settings, logos, '#F4D585', '#FFFFFF', true);
  });
}

function renderMinimalWhiteGoldStrip(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  stripMode: StripSlotMode
): void {
  const rightOffset = stripMode === 'independent' ? 3 : 0;
  renderTwoStrips(ctx, settings, rightOffset, (sctx, photoOffset) => {
    sctx.fillStyle = '#FAF7F0';
    sctx.fillRect(0, 0, 600, 1800);

    sctx.strokeStyle = '#C89B3C';
    sctx.lineWidth = 2.5;
    sctx.strokeRect(24, 24, 552, 1752);

    drawBethlehemStar(sctx, 300, 72, 16, '#C89B3C', false);
    drawFittedText(
      sctx,
      'NATAL 2026',
      300,
      110,
      440,
      20,
      15,
      (s) => `700 ${s}px ${SANS_FONT}`,
      '#172B59'
    );

    const slotW = 516;
    const slotH = 416;
    const startY = 140;
    const gap = 22;
    for (let i = 0; i < 3; i += 1) {
      const slotIdx = photoOffset + i;
      drawPhotoSlot(sctx, photos[slotIdx] || null, 42, startY + i * (slotH + gap), slotW, slotH, slotIdx, {
        radius: 4,
        borderColor: '#D6CCBA',
        borderWidth: 2,
      });
    }

    drawStripHeaderFooterLight(sctx, settings, logos, '#B92B27', '#172B59', false);
  });
}

function renderStarlightNavyStrip(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  stripMode: StripSlotMode
): void {
  const rightOffset = stripMode === 'independent' ? 4 : 0;
  renderTwoStrips(ctx, settings, rightOffset, (sctx, photoOffset) => {
    const bg = sctx.createLinearGradient(0, 0, 0, 1800);
    bg.addColorStop(0, '#0E1C38');
    bg.addColorStop(0.5, '#172B59');
    bg.addColorStop(1, '#0D1933');
    sctx.fillStyle = bg;
    sctx.fillRect(0, 0, 600, 1800);

    sctx.strokeStyle = '#DFB664';
    sctx.lineWidth = 2.5;
    sctx.strokeRect(20, 20, 560, 1760);

    drawBethlehemStar(sctx, 84, 72, 14, '#F5D684', false);
    drawBethlehemStar(sctx, 516, 72, 14, '#F5D684', false);
    drawFittedText(
      sctx,
      'Starlight Christmas',
      300,
      74,
      360,
      28,
      20,
      (s) => `italic 700 ${s}px ${EDITORIAL_FONT}`,
      '#FFF6DF'
    );

    // 4 photo slots cleanly stacked per strip
    const slotW = 516;
    const slotH = 312;
    const startY = 114;
    const gap = 20;
    for (let i = 0; i < 4; i += 1) {
      const slotIdx = photoOffset + i;
      drawPhotoSlot(sctx, photos[slotIdx] || null, 42, startY + i * (slotH + gap), slotW, slotH, slotIdx, {
        radius: 8,
        borderColor: '#E5C370',
        borderWidth: 2.5,
      });
    }

    drawStripHeaderFooterLight(sctx, settings, logos, '#F5D684', '#FFFFFF', true);
  });
}

function renderCandyCaneStrip(
  ctx: CanvasRenderingContext2D,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  stripMode: StripSlotMode
): void {
  const rightOffset = stripMode === 'independent' ? 3 : 0;
  renderTwoStrips(ctx, settings, rightOffset, (sctx, photoOffset) => {
    // Diagonal candy cane border pattern around edge
    sctx.fillStyle = '#FFFFFF';
    sctx.fillRect(0, 0, 600, 1800);

    sctx.save();
    sctx.fillStyle = '#B92B27';
    for (let y = -600; y < 2400; y += 56) {
      sctx.beginPath();
      sctx.moveTo(0, y);
      sctx.lineTo(600, y - 360);
      sctx.lineTo(600, y - 332);
      sctx.lineTo(0, y + 28);
      sctx.closePath();
      sctx.fill();
    }
    sctx.restore();

    // Inner clean alabaster card panel
    sctx.fillStyle = '#FFFDF9';
    drawRoundedRectPath(sctx, 22, 22, 556, 1756, 14);
    sctx.fill();
    sctx.strokeStyle = '#1E563B';
    sctx.lineWidth = 3;
    sctx.stroke();

    drawFittedText(
      sctx,
      'Merry Christmas 2026',
      300,
      74,
      460,
      30,
      20,
      (s) => `700 ${s}px ${SERIF_FONT}`,
      '#B92B27'
    );
    drawHollyCluster(sctx, 58, 66, 0.72, 0.2);
    drawHollyCluster(sctx, 542, 66, 0.72, 2.9);

    const slotW = 512;
    const slotH = 414;
    const startY = 122;
    const gap = 22;
    for (let i = 0; i < 3; i += 1) {
      const slotIdx = photoOffset + i;
      drawPhotoSlot(sctx, photos[slotIdx] || null, 44, startY + i * (slotH + gap), slotW, slotH, slotIdx, {
        radius: 10,
        borderColor: '#1E563B',
        borderWidth: 3,
      });
    }

    drawStripHeaderFooterLight(sctx, settings, logos, '#1E563B', '#172B59', false);
  });
}

// --- Main Render Dispatcher ---

function renderCustomOverlayFrame(
  ctx: CanvasRenderingContext2D,
  frame: FrameDefinition,
  photos: Array<HTMLImageElement | null>,
  settings: AppSettings,
  stripMode: StripSlotMode,
  overlayImg: HTMLImageElement | null
): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, frame.width, frame.height);

  const customSlots = frame.customSlots || [];
  const count = customSlots.length;
  const isDupStrip =
    frame.category === 'strip' &&
    stripMode === 'duplicate' &&
    count >= 2 &&
    count % 2 === 0;
  const half = count / 2;

  // Draw photos underneath the transparent PNG overlay (suppress highlight until AFTER overlay is drawn)
  const savedHighlight = activeHighlightSlot;
  activeHighlightSlot = undefined;
  try {
    for (let i = 0; i < count; i += 1) {
      const slot = customSlots[i];
      const photoIdx = isDupStrip && i >= half ? i - half : i;
      drawPhotoSlot(ctx, photos[photoIdx] || null, slot.x, slot.y, slot.w, slot.h, photoIdx, {
        radius: slot.radius || 0,
      });
    }
  } finally {
    activeHighlightSlot = savedHighlight;
  }

  // Draw graphic designer's transparent PNG frame overlay ON TOP
  if (overlayImg && overlayImg.naturalWidth > 0) {
    ctx.drawImage(overlayImg, 0, 0, frame.width, frame.height);
  }

  // Optional center cut guide for 2-strip custom frames
  if (frame.category === 'strip' && settings.showCutGuide) {
    const midX = frame.width / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 130, 130, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, frame.height);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(midX, 0);
    ctx.lineTo(midX, 24);
    ctx.moveTo(midX, frame.height - 24);
    ctx.lineTo(midX, frame.height);
    ctx.stroke();
    ctx.restore();
  }

  // Draw active interactive focus ring on top of overlay during live editing
  if (activeHighlightSlot !== undefined) {
    for (let i = 0; i < count; i += 1) {
      const slot = customSlots[i];
      const photoIdx = isDupStrip && i >= half ? i - half : i;
      if (photoIdx !== activeHighlightSlot) continue;
      ctx.save();
      drawRoundedRectPath(ctx, slot.x + 4, slot.y + 4, Math.max(4, slot.w - 8), Math.max(4, slot.h - 8), Math.max(0, (slot.radius || 0) - 2));
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#B92B27';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }
}

export function renderFrameToCanvas(
  canvas: HTMLCanvasElement,
  frame: FrameDefinition,
  photoImages: Array<HTMLImageElement | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  scale = 1,
  stripMode: StripSlotMode = 'independent',
  transforms: Array<PhotoTransform | undefined> = [],
  highlightSlotIndex?: number,
  overlayImg?: HTMLImageElement | null
): void {
  const targetW = Math.max(1, Math.round(frame.width * scale));
  const targetH = Math.max(1, Math.round(frame.height * scale));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const prevTransforms = activeTransforms;
  const prevHighlight = activeHighlightSlot;
  activeTransforms = transforms;
  activeHighlightSlot = highlightSlotIndex;

  ctx.save();
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, frame.width, frame.height);

  try {
    if (frame.isCustom && frame.overlayUrl) {
      const resolvedOverlay = overlayImg !== undefined ? overlayImg : (overlayCache.get(frame.overlayUrl) || null);
      renderCustomOverlayFrame(ctx, frame, photoImages, settings, stripMode, resolvedOverlay);
      return;
    }

    switch (frame.id) {
      case 'classic-red-gold':
        renderClassicRedGold(ctx, photoImages, settings, logos);
        break;
      case 'holy-night-bethlehem':
        renderHolyNightBethlehem(ctx, photoImages, settings, logos);
        break;
      case 'evergreen-pine-snow':
        renderEvergreenPineSnow(ctx, photoImages, settings, logos);
        break;
      case 'warm-polaroid-christmas':
        renderWarmPolaroidChristmas(ctx, photoImages, settings, logos);
        break;
      case 'joyful-ornaments':
        renderJoyfulOrnaments(ctx, photoImages, settings, logos);
        break;
      case 'strip-classic-festive':
        renderClassicFestiveStrip(ctx, photoImages, settings, logos, stripMode);
        break;
      case 'strip-pine-lights':
        renderPineLightsStrip(ctx, photoImages, settings, logos, stripMode);
        break;
      case 'strip-minimal-white-gold':
        renderMinimalWhiteGoldStrip(ctx, photoImages, settings, logos, stripMode);
        break;
      case 'strip-starlight-navy':
        renderStarlightNavyStrip(ctx, photoImages, settings, logos, stripMode);
        break;
      case 'strip-candy-cane':
        renderCandyCaneStrip(ctx, photoImages, settings, logos, stripMode);
        break;
      default:
        renderClassicRedGold(ctx, photoImages, settings, logos);
    }
  } finally {
    ctx.restore();
    activeTransforms = prevTransforms;
    activeHighlightSlot = prevHighlight;
  }
}

export async function renderHighResExport(
  frame: FrameDefinition,
  slots: Array<PhotoSlot | null>,
  settings: AppSettings,
  logos: LoadedLogos,
  options: {
    rotateLandscapeFor4RPortrait?: boolean;
    scale?: number;
    stripMode?: StripSlotMode;
  } = {}
): Promise<{
  savedDataUrl: string;
  printDataUrl: string;
  printOrientation: 'portrait' | 'landscape';
}> {
  const scale = options.scale ?? 1;
  const stripMode = options.stripMode ?? 'independent';
  const totalSlots = getEffectiveSlotCount(frame, stripMode);
  const loadedPhotos = await Promise.all(
    Array.from({ length: totalSlots }, async (_, idx) => {
      const slot = slots[idx];
      if (!slot) return null;
      try {
        return await loadImage(slot.dataUrl);
      } catch {
        return null;
      }
    })
  );
  const transforms = Array.from({ length: totalSlots }, (_, idx) => slots[idx]?.transform);
  const overlayImg = frame.isCustom && frame.overlayUrl
    ? await preloadOverlayImage(frame.overlayUrl)
    : null;

  const canvas = document.createElement('canvas');
  renderFrameToCanvas(
    canvas,
    frame,
    loadedPhotos,
    settings,
    logos,
    scale,
    stripMode,
    transforms,
    undefined,
    overlayImg
  );
  const savedDataUrl = canvas.toDataURL('image/png');

  if (frame.orientation === 'landscape' && options.rotateLandscapeFor4RPortrait) {
    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = canvas.height;
    rotCanvas.height = canvas.width;
    const rctx = rotCanvas.getContext('2d');
    if (rctx) {
      rctx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
      rctx.rotate(Math.PI / 2);
      rctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      return {
        savedDataUrl,
        printDataUrl: rotCanvas.toDataURL('image/png'),
        printOrientation: 'portrait',
      };
    }
  }

  return {
    savedDataUrl,
    printDataUrl: savedDataUrl,
    printOrientation: frame.orientation,
  };
}
