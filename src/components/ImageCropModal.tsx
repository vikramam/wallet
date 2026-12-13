"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Crop, RotateCw, X } from "lucide-react";

interface CropRect {
  x: number; // 0..1 relative to displayed image
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

type DragMode = "move" | "nw" | "ne" | "sw" | "se" | null;

interface ImageCropModalProps {
  blob: Blob;
  title?: string;
  onCancel: () => void;
  onUseFull: () => void;
  onConfirm: (croppedBlob: Blob) => void;
}

export function ImageCropModal({
  blob,
  title = "Crop & Rotate Card",
  onCancel,
  onUseFull,
  onConfirm,
}: ImageCropModalProps) {
  const [rotation, setRotation] = useState<number>(0); // 0, 90, 180, 270
  const [imgUrl, setImgUrl] = useState<string>("");
  const [crop, setCrop] = useState<CropRect>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  const [busy, setBusy] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const rotatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: CropRect;
    rect: DOMRect;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      if (!active) return;
      const rad = (rotation * Math.PI) / 180;
      const swapped = rotation === 90 || rotation === 270;
      const rotW = swapped ? img.naturalHeight : img.naturalWidth;
      const rotH = swapped ? img.naturalWidth : img.naturalHeight;
      const c = document.createElement("canvas");
      c.width = rotW;
      c.height = rotH;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.translate(rotW / 2, rotH / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      rotatedCanvasRef.current = c;
      setImgUrl(c.toDataURL("image/jpeg", 0.92));
      setCrop({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
    };
    img.src = url;
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [blob, rotation]);

  function clamp(v: number, min: number, max: number) {
    return Math.min(max, Math.max(min, v));
  }

  function handlePointerDown(mode: DragMode, e: React.PointerEvent) {
    if (!stageRef.current || !mode) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
      rect: stageRef.current.getBoundingClientRect(),
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d || !d.mode) return;
    e.preventDefault();

    const dx = (e.clientX - d.startX) / d.rect.width;
    const dy = (e.clientY - d.startY) / d.rect.height;
    const minSize = 0.14;
    const s = d.startCrop;

    if (d.mode === "move") {
      setCrop({
        x: clamp(s.x + dx, 0, 1 - s.w),
        y: clamp(s.y + dy, 0, 1 - s.h),
        w: s.w,
        h: s.h,
      });
      return;
    }

    let x0 = s.x;
    let y0 = s.y;
    let x1 = s.x + s.w;
    let y1 = s.y + s.h;

    if (d.mode.includes("w")) x0 = clamp(s.x + dx, 0, x1 - minSize);
    if (d.mode.includes("e")) x1 = clamp(s.x + s.w + dx, x0 + minSize, 1);
    if (d.mode.includes("n")) y0 = clamp(s.y + dy, 0, y1 - minSize);
    if (d.mode.includes("s")) y1 = clamp(s.y + s.h + dy, y0 + minSize, 1);

    setCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  async function applyCrop() {
    const rotCanvas = rotatedCanvasRef.current;
    if (!rotCanvas) return;
    setBusy(true);
    try {
      const rotW = rotCanvas.width;
      const rotH = rotCanvas.height;

      const sx = Math.round(crop.x * rotW);
      const sy = Math.round(crop.y * rotH);
      const sw = Math.max(1, Math.round(crop.w * rotW));
      const sh = Math.max(1, Math.round(crop.h * rotH));

      const outCanvas = document.createElement("canvas");
      outCanvas.width = sw;
      outCanvas.height = sh;
      const oCtx = outCanvas.getContext("2d");
      if (!oCtx) throw new Error("Canvas unavailable");
      oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

      const outBlob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Crop failed"))),
          "image/jpeg",
          0.95
        );
      });
      onConfirm(outBlob);
    } catch {
      onUseFull();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/95 flex flex-col select-none modal-backdrop-in"
      role="dialog"
      aria-label="Crop and rotate document"
    >
      {/* Top Bar */}
      <div className="px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 text-white border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <Crop className="w-4 h-4 text-[#60A5FA] shrink-0" />
          <span className="text-sm font-bold truncate">{title}</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel crop"
          className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Hint */}
      <div className="px-4 py-2 text-center text-[11px] text-white/80 leading-snug">
        Drag corners tightly around just the <strong>front ID card</strong>
        <br />
        (For A4 e-Aadhaar, crop only the small card at the bottom-left.)
      </div>

      {/* Interactive Crop Stage */}
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
        <div
          ref={stageRef}
          className="relative max-w-full max-h-full inline-flex items-center justify-center touch-none"
        >
          {imgUrl && (
            <img
              src={imgUrl}
              alt="Crop preview"
              draggable={false}
              className="max-w-full max-h-[62vh] object-contain rounded-lg pointer-events-none"
            />
          )}

          {/* Crop Box Overlay */}
          <div
            onPointerDown={(e) => handlePointerDown("move", e)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="absolute border-2 border-[#60A5FA] rounded-lg cursor-move"
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.w * 100}%`,
              height: `${crop.h * 100}%`,
              boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
            }}
          >
            {/* 4 Corner Resize Handles */}
            {(
              [
                { mode: "nw", cls: "-top-2.5 -left-2.5 cursor-nwse-resize" },
                { mode: "ne", cls: "-top-2.5 -right-2.5 cursor-nesw-resize" },
                { mode: "sw", cls: "-bottom-2.5 -left-2.5 cursor-nesw-resize" },
                { mode: "se", cls: "-bottom-2.5 -right-2.5 cursor-nwse-resize" },
              ] as const
            ).map((h) => (
              <div
                key={h.mode}
                onPointerDown={(e) => handlePointerDown(h.mode, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`absolute w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] shadow ${h.cls}`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 border-t border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="tap-press px-3.5 py-2 rounded-full bg-white/15 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Rotate 90°</span>
          </button>

          <button
            type="button"
            onClick={() => setCrop({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 })}
            className="tap-press px-3 py-2 rounded-full bg-white/10 text-white/85 text-xs font-semibold"
          >
            Reset
          </button>

          <button
            type="button"
            onClick={onUseFull}
            className="tap-press px-3 py-2 rounded-full bg-white/10 text-white/85 text-xs font-semibold"
          >
            Use Full
          </button>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={applyCrop}
          className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
        >
          <Check className="w-4 h-4" />
          <span>{busy ? "Cropping..." : "Crop & Scan"}</span>
        </button>
      </div>
    </div>
  );
}
