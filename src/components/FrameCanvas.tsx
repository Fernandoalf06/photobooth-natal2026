import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type {
  AppSettings,
  FrameDefinition,
  LoadedLogos,
  PhotoSlot,
  PhotoTransform,
  StripSlotMode,
} from '../types';
import { getEffectiveSlotCount } from '../frames/definitions';
import {
  DEFAULT_PHOTO_TRANSFORM,
  getFrameSlotRects,
  loadImage,
  preloadOverlayImage,
  renderFrameToCanvas,
} from '../frames/renderer';

interface FrameCanvasProps {
  frame: FrameDefinition;
  slots: Array<PhotoSlot | null>;
  settings: AppSettings;
  logos: LoadedLogos;
  scale?: number;
  stripMode?: StripSlotMode;
  highlightSlotIndex?: number;
  interactive?: boolean;
  onSelectSlot?: (slotIndex: number) => void;
  onUpdateSlotTransform?: (
    slotIndex: number,
    updater: (prev: PhotoTransform) => PhotoTransform
  ) => void;
  className?: string;
  ariaLabel?: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function FrameCanvas({
  frame,
  slots,
  settings,
  logos,
  scale = 0.42,
  stripMode = 'independent',
  highlightSlotIndex,
  interactive = false,
  onSelectSlot,
  onUpdateSlotTransform,
  className,
  ariaLabel,
}: FrameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const dragStateRef = useRef<{
    pointerId: number;
    slotIndex: number;
    slotW: number;
    slotH: number;
    lastX: number;
    lastY: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const stripModeRef = useRef(stripMode);
  stripModeRef.current = stripMode;
  const onUpdateRef = useRef(onUpdateSlotTransform);
  onUpdateRef.current = onUpdateSlotTransform;

  // Map client pointer coordinates into full 300 DPI frame coordinate space
  const clientToFrameCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const currentFrame = frameRef.current;
    return {
      fx: ((clientX - rect.left) / rect.width) * currentFrame.width,
      fy: ((clientY - rect.top) / rect.height) * currentFrame.height,
      scaleX: currentFrame.width / rect.width,
      scaleY: currentFrame.height / rect.height,
    };
  };

  useEffect(() => {
    let cancelled = false;

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const totalSlots = getEffectiveSlotCount(frame, stripMode);
      const cache = imageCacheRef.current;
      const activeUrls = new Set<string>();

      const loadedPhotos = await Promise.all(
        Array.from({ length: totalSlots }, async (_, idx) => {
          const item = slots[idx];
          if (!item?.dataUrl) return null;
          activeUrls.add(item.dataUrl);
          const cached = cache.get(item.dataUrl);
          if (cached && cached.complete && cached.naturalWidth > 0) {
            return cached;
          }
          try {
            const img = await loadImage(item.dataUrl);
            cache.set(item.dataUrl, img);
            return img;
          } catch {
            return null;
          }
        })
      );

      // Evict stale entries from cache so memory stays low across many sessions
      for (const key of Array.from(cache.keys())) {
        if (!activeUrls.has(key)) {
          cache.delete(key);
        }
      }

      if (cancelled) return;
      const overlayImg = frame.isCustom && frame.overlayUrl
        ? await preloadOverlayImage(frame.overlayUrl)
        : null;
      if (cancelled) return;
      const transforms = Array.from({ length: totalSlots }, (_, idx) => slots[idx]?.transform);
      renderFrameToCanvas(
        canvas,
        frame,
        loadedPhotos,
        settings,
        logos,
        scale,
        stripMode,
        transforms,
        highlightSlotIndex,
        overlayImg
      );

      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
        if (!cancelled && canvasRef.current) {
          renderFrameToCanvas(
            canvasRef.current,
            frame,
            loadedPhotos,
            settings,
            logos,
            scale,
            stripMode,
            transforms,
            highlightSlotIndex,
            overlayImg
          );
        }
      }
    }

    void draw();
    return () => {
      cancelled = true;
    };
  }, [frame, slots, settings, logos, scale, stripMode, highlightSlotIndex]);

  // Smooth mouse-wheel zoom over any filled slot (non-passive so page doesn't scroll)
  useEffect(() => {
    if (!interactive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (event: WheelEvent) => {
      const coords = clientToFrameCoords(event.clientX, event.clientY);
      if (!coords) return;
      const rects = getFrameSlotRects(frameRef.current, stripModeRef.current);
      const hit = rects.find(
        (r) =>
          coords.fx >= r.x &&
          coords.fx <= r.x + r.w &&
          coords.fy >= r.y &&
          coords.fy <= r.y + r.h
      );
      if (!hit || !slotsRef.current[hit.slotIndex]) return;

      event.preventDefault();
      const deltaZoom = event.deltaY < 0 ? 0.12 : -0.12;
      onUpdateRef.current?.(hit.slotIndex, (prev) => {
        const base = prev || DEFAULT_PHOTO_TRANSFORM;
        return {
          ...base,
          zoom: clamp(Number((base.zoom + deltaZoom).toFixed(2)), 1, 3),
        };
      });
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [interactive]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const coords = clientToFrameCoords(event.clientX, event.clientY);
    if (!coords) return;

    const rects = getFrameSlotRects(frame, stripMode);
    const hit = rects.find(
      (r) =>
        coords.fx >= r.x &&
        coords.fx <= r.x + r.w &&
        coords.fy >= r.y &&
        coords.fy <= r.y + r.h
    );
    if (!hit) return;

    onSelectSlot?.(hit.slotIndex);
    if (!slots[hit.slotIndex]) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      slotIndex: hit.slotIndex,
      slotW: hit.w,
      slotH: hit.h,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const coords = clientToFrameCoords(event.clientX, event.clientY);
    if (!coords) return;

    const dx = (event.clientX - drag.lastX) * coords.scaleX;
    const dy = (event.clientY - drag.lastY) * coords.scaleY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;

    const sensX = Math.max(80, drag.slotW * 0.45);
    const sensY = Math.max(80, drag.slotH * 0.45);

    onUpdateSlotTransform?.(drag.slotIndex, (prev) => {
      const base = prev || DEFAULT_PHOTO_TRANSFORM;
      return {
        ...base,
        offsetX: clamp(Number((base.offsetX + dx / sensX).toFixed(3)), -1, 1),
        offsetY: clamp(Number((base.offsetY + dy / sensY).toFixed(3)), -1, 1),
      };
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const hasAnyPhoto = slots.some(Boolean);
  const interactiveClass = interactive && hasAnyPhoto ? (isDragging ? 'is-dragging' : 'is-draggable') : '';
  const combinedClass = [className, interactiveClass].filter(Boolean).join(' ');

  return (
    <canvas
      ref={canvasRef}
      width={Math.round(frame.width * scale)}
      height={Math.round(frame.height * scale)}
      className={combinedClass}
      style={{ aspectRatio: `${frame.width} / ${frame.height}`, touchAction: interactive ? 'none' : undefined }}
      aria-label={ariaLabel || `Pratinjau bingkai ${frame.name}`}
      onPointerDown={interactive ? handlePointerDown : undefined}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerUp={interactive ? endDrag : undefined}
      onPointerCancel={interactive ? endDrag : undefined}
    />
  );
}
