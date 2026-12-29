"use client";

import { useEffect, useRef, useState } from "react";
import { Share2, X, ZoomIn, ZoomOut } from "lucide-react";

interface PdfViewerModalProps {
  blob: Blob;
  title: string;
  onClose: () => void;
  onShare?: () => void;
}

/**
 * In-app offline PDF viewer using pdfjs-dist canvas rendering,
 * compatible with both PWA and Capacitor Android WebView.
 */
export function PdfViewerModal({
  blob,
  title,
  onClose,
  onShare,
}: PdfViewerModalProps) {
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [gestureActive, setGestureActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const touchPanRef = useRef<{ active: boolean; startX: number; origX: number }>({
    active: false,
    startX: 0,
    origX: 0,
  });
  const lastTapRef = useRef<number>(0);

  const clampZoom = (next: number) => Math.max(0.75, Math.min(3.5, next));
  const applyZoom = (next: number) => {
    const z = clampZoom(next);
    setZoom(z);
    if (z <= 1.02) setPanX(0);
  };

  useEffect(() => {
    let cancelled = false;
    let pdfDoc: { numPages: number; getPage: (n: number) => Promise<unknown>; destroy?: () => Promise<void> } | null = null;

    async function renderPdf() {
      setLoading(true);
      setError("");
      try {
        const pdfjs = await import("pdfjs-dist");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = "/wasm/pdf.worker.min.mjs";
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const loadingTask = pdfjs.getDocument({ data: bytes });
        pdfDoc = await loadingTask.promise;
        if (cancelled || !pdfDoc) return;

        setNumPages(pdfDoc.numPages);
        const host = containerRef.current;
        if (!host) return;
        host.innerHTML = "";

        const containerWidth = Math.max(280, host.clientWidth - 24);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) break;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const page = (await pdfDoc.getPage(pageNum)) as any;
          const baseVp = page.getViewport({ scale: 1 });
          const fitScale = containerWidth / baseVp.width;
          const viewport = page.getViewport({ scale: fitScale });

          const wrapper = document.createElement("div");
          wrapper.className = "flex flex-col items-center gap-1.5";

          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className = "rounded-xl bg-white shadow-lg";

          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            await page.render({ canvasContext: ctx, viewport }).promise;
          }

          const caption = document.createElement("span");
          caption.textContent = `Page ${pageNum} of ${pdfDoc.numPages}`;
          caption.className = "text-[11px] font-semibold text-white/60";

          wrapper.appendChild(canvas);
          wrapper.appendChild(caption);
          host.appendChild(wrapper);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not render PDF."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void renderPdf();

    return () => {
      cancelled = true;
      pdfDoc?.destroy?.().catch(() => {});
    };
  }, [blob]);

  return (
    <div className="fixed inset-0 z-[80] bg-black/95 text-white flex flex-col select-none modal-backdrop-in">
      {/* Top Toolbar */}
      <header
        className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.12)" }}
      >
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">{title}</div>
          <div className="text-[11px] text-white/60">
            {numPages > 0 ? `${numPages} page${numPages === 1 ? "" : "s"}` : "Loading PDF..."}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => applyZoom(+(zoom - 0.25).toFixed(2))}
            aria-label="Zoom out"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[11px] font-bold w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => applyZoom(+(zoom + 0.25).toFixed(2))}
            aria-label="Zoom in"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {onShare && (
            <button
              type="button"
              onClick={onShare}
              aria-label="Share or download PDF"
              className="px-3 h-8 rounded-full bg-[#326AFD] text-white text-xs font-bold flex items-center gap-1.5 ml-1"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF viewer"
            className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Scrollable + Pinch-Zoomable Pages */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-y-auto overflow-x-hidden p-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        style={{ touchAction: "pan-y" }}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            setGestureActive(true);
            touchPanRef.current.active = false;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchRef.current = { dist: Math.hypot(dx, dy), startZoom: zoom };
          } else if (e.touches.length === 1) {
            const now = Date.now();
            if (now - lastTapRef.current < 260) {
              applyZoom(zoom > 1.25 ? 1 : 2);
              lastTapRef.current = 0;
              return;
            }
            lastTapRef.current = now;
            if (zoom > 1.02) {
              setGestureActive(true);
              touchPanRef.current = {
                active: true,
                startX: e.touches[0].clientX,
                origX: panX,
              };
            }
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            e.preventDefault();
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const ratio = Math.hypot(dx, dy) / Math.max(1, pinchRef.current.dist);
            applyZoom(pinchRef.current.startZoom * ratio);
          } else if (e.touches.length === 1 && touchPanRef.current.active && zoom > 1.02) {
            const nextX = touchPanRef.current.origX + (e.touches[0].clientX - touchPanRef.current.startX);
            const maxPan = ((viewportRef.current?.clientWidth || 320) * (zoom - 1)) / 2;
            setPanX(Math.max(-maxPan, Math.min(maxPan, nextX)));
          }
        }}
        onTouchEnd={() => {
          pinchRef.current = null;
          touchPanRef.current.active = false;
          setGestureActive(false);
        }}
      >
        {loading && (
          <div className="py-12 text-center text-xs font-semibold text-white/70">
            Rendering PDF pages...
          </div>
        )}
        {error && (
          <div className="my-8 mx-auto max-w-sm rounded-2xl p-4 bg-rose-500/15 text-rose-300 text-xs font-semibold text-center">
            {error}
          </div>
        )}
        <div
          ref={containerRef}
          className={`space-y-4 mx-auto max-w-2xl origin-top will-change-transform ${
            gestureActive ? "" : "transition-transform duration-150 ease-out"
          }`}
          style={{
            transform: `translate3d(${panX}px, 0, 0) scale(${zoom})`,
          }}
        />
      </div>
    </div>
  );
}
