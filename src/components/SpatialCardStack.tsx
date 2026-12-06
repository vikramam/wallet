"use client";

import React, { useEffect, useMemo, useRef } from "react";
import type { FamilyProfile, VaultDocument } from "@/types/vault";
import { SpatialCardArt } from "@/components/SpatialCardArt";

interface SpatialCardStackProps {
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  revealIds: boolean;
  dropped?: boolean;
  onOpenDoc: (doc: VaultDocument) => void;
}

interface DepthSlot {
  scale: number;
  y: number;
  opacity: number;
  shadow: string;
}

const DEPTH_SLOTS: DepthSlot[] = [
  {
    scale: 1.0,
    y: 176,
    opacity: 1.0,
    shadow:
      "0 22px 40px -12px rgba(15, 23, 42, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.45)",
  },
  {
    scale: 0.96,
    y: 132,
    opacity: 1.0,
    shadow:
      "0 14px 28px -10px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.50)",
  },
  {
    scale: 0.92,
    y: 88,
    opacity: 0.98,
    shadow:
      "0 10px 20px -8px rgba(15, 23, 42, 0.11), inset 0 1px 0 rgba(255, 255, 255, 0.55)",
  },
  {
    scale: 0.88,
    y: 44,
    opacity: 0.95,
    shadow:
      "0 6px 14px -6px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.60)",
  },
  {
    scale: 0.84,
    y: 0,
    opacity: 0.9,
    shadow:
      "0 4px 10px -4px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.65)",
  },
];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutBack(t: number): number {
  const c1 = 1.1;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function SpatialCardStack({
  documents,
  profiles,
  revealIds,
  dropped = false,
  onOpenDoc,
}: SpatialCardStackProps) {
  const n = documents.length;

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.name])),
    [profiles]
  );

  const targetPosRef = useRef(0);
  const renderPosRef = useRef(0);
  const droppedRef = useRef(dropped);
  const spreadTargetRef = useRef(dropped ? 1 : 0);
  const spreadRenderRef = useRef(dropped ? 1 : 0);
  const isDraggingRef = useRef(false);
  const justDraggedRef = useRef(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dragStartRef = useRef({ x: 0, y: 0, pos: 0, move: 0 });
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    droppedRef.current = dropped;
    spreadTargetRef.current = dropped ? 1 : 0;
    if (dropped) {
      targetPosRef.current = Math.round(targetPosRef.current);
    }
  }, [dropped]);

  useEffect(() => {
    targetPosRef.current = 0;
    renderPosRef.current = 0;
  }, [n]);

  const cardHeight = 200;
  const dropGap = 14;
  const visibleCap = Math.min(DEPTH_SLOTS.length, n);
  const baseShift = (DEPTH_SLOTS.length - visibleCap) * 44;

  // Continuous 60fps spring interpolation for buttery card entry/exit tracking
  useEffect(() => {
    if (n === 0) return;
    let rafId = 0;

    const tick = () => {
      const posEase = isDraggingRef.current ? 0.36 : 0.14;
      let nextPos = lerp(renderPosRef.current, targetPosRef.current, posEase);
      if (
        !isDraggingRef.current &&
        Math.abs(targetPosRef.current - nextPos) < 0.0006
      ) {
        nextPos = targetPosRef.current;
      }
      renderPosRef.current = nextPos;

      let spread = lerp(
        spreadRenderRef.current,
        spreadTargetRef.current,
        0.12
      );
      if (Math.abs(spreadTargetRef.current - spread) < 0.001) {
        spread = spreadTargetRef.current;
      }
      spreadRenderRef.current = spread;

      const stageEl = stageRef.current;
      const stackedH =
        visibleCap > 0
          ? DEPTH_SLOTS[0].y - baseShift + cardHeight + 24
          : cardHeight + 24;
      const droppedH = n * (cardHeight + dropGap);
      if (stageEl) {
        stageEl.style.height = `${lerp(stackedH, droppedH, spread).toFixed(1)}px`;
      }

      const staggerSpan = n > 1 ? Math.min(0.08, 0.4 / n) : 0;

      for (let i = 0; i < n; i++) {
        const el = cardRefs.current[i];
        if (!el) continue;

        let sY = 0;
        let sScale = 1;
        let sOp = 1;
        let sZ = 50;
        let sShadow = DEPTH_SLOTS[0].shadow;
        let sPointer: "auto" | "none" = "auto";

        if (n > 1) {
          const depth = mod(i - nextPos, n);
          const exitThreshold = n - 0.85;

          if (depth > exitThreshold) {
            // Foreground card gliding smoothly downward & fading out (or rising back up on reverse)
            const exitT = n - depth;
            sY = DEPTH_SLOTS[0].y - baseShift + exitT * 92;
            sScale = 1 - exitT * 0.04;
            sOp = clamp01(1 - exitT / 0.65);
            sZ = 60;
            sShadow = DEPTH_SLOTS[0].shadow;
            sPointer = sOp > 0.25 ? "auto" : "none";
          } else if (depth <= visibleCap - 1) {
            // Interpolate continuously between adjacent cascade slots
            const lo = Math.floor(depth);
            const hi = Math.min(visibleCap - 1, lo + 1);
            const frac = depth - lo;
            const slotA = DEPTH_SLOTS[lo];
            const slotB = DEPTH_SLOTS[hi];
            sY = lerp(slotA.y - baseShift, slotB.y - baseShift, frac);
            sScale = lerp(slotA.scale, slotB.scale, frac);
            sOp = lerp(slotA.opacity, slotB.opacity, frac);
            sZ = Math.round(50 - depth);
            sShadow = DEPTH_SLOTS[Math.round(depth)].shadow;
          } else {
            // Smooth fade-in / fade-out behind deepest visible card (reaches exact 0 at exitThreshold for any n >= 2)
            const backSlot = DEPTH_SLOTS[visibleCap - 1];
            const fadeSpan = Math.max(0.05, exitThreshold - (visibleCap - 1));
            const backT = clamp01((depth - (visibleCap - 1)) / fadeSpan);
            sY = lerp(backSlot.y - baseShift, -16, backT);
            sScale = lerp(backSlot.scale, 0.8, backT);
            sOp = lerp(backSlot.opacity, 0, backT);
            sZ = backT < 0.5 ? 46 : 40;
            sShadow = backT < 0.7 ? backSlot.shadow : "none";
            sPointer = sOp > 0.15 ? "auto" : "none";
          }
        }

        const rawDrop = clamp01(
          spread * (1 + Math.max(0, n - 1) * staggerSpan) - i * staggerSpan
        );
        const dropT = droppedRef.current ? easeOutBack(rawDrop) : rawDrop;

        const finalY = lerp(sY, i * (cardHeight + dropGap), dropT);
        const finalScale = lerp(sScale, 1, dropT);
        const finalOp = clamp01(lerp(sOp, 1, clamp01(spread * 2)));
        const finalZ = spread > 0.45 ? 10 + i : sZ;

        el.style.transform = `translate3d(0, ${finalY.toFixed(2)}px, 0) scale(${finalScale.toFixed(4)})`;
        el.style.opacity = finalOp.toFixed(3);
        el.style.zIndex = String(finalZ);
        el.style.boxShadow =
          spread > 0.45
            ? "0 14px 28px -10px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.45)"
            : sShadow;
        el.style.pointerEvents = spread > 0.45 ? "auto" : sPointer;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [n, visibleCap, baseShift, cardHeight, dropGap]);

  // Smooth continuous wheel scroll (reversed direction matching user preference)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || dropped || n <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta =
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      // Reversed scroll: wheel down (-) brings previous card back up; wheel up (+) deals front card forward
      targetPosRef.current -= delta / 240;
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      snapTimerRef.current = setTimeout(() => {
        targetPosRef.current = Math.round(targetPosRef.current);
      }, 130);
    };

    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", handleWheel);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    };
  }, [dropped, n]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (dropped || n <= 1) return;
    isDraggingRef.current = true;
    justDraggedRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      pos: targetPosRef.current,
      move: 0,
    };
    stageRef.current?.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!isDraggingRef.current || dropped) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    dragStartRef.current.move = Math.max(
      dragStartRef.current.move,
      Math.hypot(dx, dy)
    );
    if (dragStartRef.current.move > 8) {
      justDraggedRef.current = true;
    }
    const delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    // Live 1:1 finger drag in reversed direction
    targetPosRef.current = dragStartRef.current.pos - delta / 145;
  }

  function onPointerUp() {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    targetPosRef.current = Math.round(targetPosRef.current);
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 60);
  }

  function focusCard(idx: number) {
    if (n <= 1) return;
    const cur = mod(Math.round(targetPosRef.current), n);
    const diff = mod(idx - cur + n / 2, n) - n / 2;
    targetPosRef.current = Math.round(targetPosRef.current) + diff;
  }

  const initialStageHeight = dropped
    ? n * (cardHeight + dropGap)
    : visibleCap > 0
    ? DEPTH_SLOTS[0].y - baseShift + cardHeight + 24
    : cardHeight + 24;

  return (
    <div className="relative z-10 isolate space-y-2">
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          height: `${initialStageHeight}px`,
          perspective: "1200px",
          touchAction: dropped ? "pan-y" : "none",
        }}
        className={`relative w-full select-none ${
          dropped ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        {documents.map((doc, idx) => (
          <div
            key={doc.id}
            ref={(el) => {
              cardRefs.current[idx] = el;
            }}
            onClick={() => {
              if (justDraggedRef.current) return;
              if (dropped || n === 1) {
                onOpenDoc(doc);
                return;
              }
              const cur = mod(Math.round(targetPosRef.current), n);
              if (idx === cur) {
                onOpenDoc(doc);
              } else {
                focusCard(idx);
              }
            }}
            style={{
              height: `${cardHeight}px`,
              transformOrigin: "top center",
              willChange: "transform, opacity",
            }}
            className="absolute top-0 left-0 w-full rounded-[22px] cursor-pointer"
          >
            <SpatialCardArt
              doc={doc}
              revealed={revealIds}
              profileName={profileMap.get(doc.profileId)}
            />
          </div>
        ))}
      </div>

      {!dropped && n > 1 && (
        <p
          className="text-center text-xs font-medium"
          style={{ color: "var(--text-secondary)" }}
        >
          Tap any peeking card or drag up/down to cycle stack
        </p>
      )}
    </div>
  );
}
