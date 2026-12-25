"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import type { FamilyProfile, VaultDocument } from "@/types/vault";
import { SpatialCardArt } from "@/components/SpatialCardArt";
import { findLinkedInsuranceForRc, findLinkedPucForRc } from "@/lib/vault-db";

interface SpatialCardStackProps {
  documents: VaultDocument[];
  allDocuments?: VaultDocument[];
  profiles: FamilyProfile[];
  revealIds: boolean;
  dropped?: boolean;
  onOpenDoc: (doc: VaultDocument) => void;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutBack(t: number): number {
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function SpatialCardStack({
  documents,
  allDocuments,
  profiles,
  revealIds,
  dropped = false,
  onOpenDoc,
}: SpatialCardStackProps) {
  const stackCards = useMemo(
    () => (dropped ? documents : documents.slice(0, 8)),
    [documents, dropped]
  );
  const n = stackCards.length;

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.name])),
    [profiles]
  );

  const targetPosRef = useRef<number>(Math.max(0, n - 1));
  const renderPosRef = useRef<number>(Math.max(0, n - 1));
  const droppedRef = useRef<boolean>(dropped);
  const spreadTargetRef = useRef<number>(dropped ? 1 : 0);
  const spreadRenderRef = useRef<number>(dropped ? 1 : 0);
  const isDraggingRef = useRef(false);
  const justDraggedRef = useRef(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, n - 1));
  const lastHapticIdxRef = useRef<number>(Math.max(0, n - 1));
  const [compactViewport, setCompactViewport] = useState(false);

  useEffect(() => {
    const checkHeight = () => {
      setCompactViewport(window.innerHeight < 700);
    };
    checkHeight();
    window.addEventListener("resize", checkHeight);
    return () => window.removeEventListener("resize", checkHeight);
  }, []);

  useEffect(() => {
    droppedRef.current = dropped;
    spreadTargetRef.current = dropped ? 1 : 0;
    if (dropped) {
      targetPosRef.current = Math.round(targetPosRef.current);
    }
  }, [dropped]);

  useEffect(() => {
    const initial = Math.max(0, n - 1);
    targetPosRef.current = initial;
    renderPosRef.current = initial;
    lastHapticIdxRef.current = initial;
    setActiveIndex(initial);
  }, [n]);

  // Generous vertical peek (36-42px per card), scaled slightly tighter on compact phones
  const stepY = compactViewport ? (n <= 4 ? 34 : 30) : n <= 4 ? 42 : 36;
  const stepX = 0;
  const cardHeight = compactViewport ? 172 : 186;
  const dropGap = compactViewport ? 12 : 14;

  useEffect(() => {
    if (n === 0) return;
    let rafId = 0;

    const tick = () => {
      const ease = isDraggingRef.current ? 0.42 : 0.14;
      let next =
        renderPosRef.current + (targetPosRef.current - renderPosRef.current) * ease;
      if (
        !isDraggingRef.current &&
        Math.abs(targetPosRef.current - next) < 0.0008
      ) {
        next = targetPosRef.current;
      }
      renderPosRef.current = next;

      let spread =
        spreadRenderRef.current +
        (spreadTargetRef.current - spreadRenderRef.current) * 0.11;
      if (Math.abs(spreadTargetRef.current - spread) < 0.001) {
        spread = spreadTargetRef.current;
      }
      spreadRenderRef.current = spread;

      const stageEl = stageRef.current;
      const stageW = stageEl?.clientWidth || 340;
      const stackedStageH =
        n <= 1 ? cardHeight + 8 : cardHeight + (n - 1) * stepY + 12;
      const droppedStageH = n * (cardHeight + dropGap);
      if (stageEl) {
        stageEl.style.height = `${(
          stackedStageH +
          (droppedStageH - stackedStageH) * spread
        ).toFixed(1)}px`;
      }

      const rounded = mod(Math.round(next), n);
      if (rounded !== lastHapticIdxRef.current) {
        lastHapticIdxRef.current = rounded;
        if (!droppedRef.current && n > 1 && spread < 0.25) {
          if (Capacitor.isNativePlatform()) {
            void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
          } else if (
            typeof navigator !== "undefined" &&
            typeof navigator.vibrate === "function"
          ) {
            try {
              navigator.vibrate(10);
            } catch {
              // Ignore browsers that block vibration
            }
          }
        }
      }
      setActiveIndex((prev) => (prev === rounded ? prev : rounded));

      const frontX = (n - 1) * stepX;
      const frontY = (n - 1) * stepY;
      const staggerSpan = n > 1 ? Math.min(0.09, 0.45 / n) : 0;

      for (let i = 0; i < n; i++) {
        const el = cardRefs.current[i];
        if (!el) continue;

        let sTx = 0;
        let sTy = 0;
        let sScale = 1;
        let sOp = 1;
        let sZ = 20;

        if (n > 1) {
          const rel = mod(next - i, n);
          if (rel > n - 0.72) {
            const exitT = n - rel;
            sTx = frontX + exitT * 36;
            sTy = frontY + exitT * 48;
            sScale = 1 - exitT * 0.12;
            sOp = Math.max(0, 1 - exitT / 0.55);
            sZ = 35;
          } else {
            const pos = Math.max(0, n - 1 - rel);
            sTx = pos * stepX;
            sTy = pos * stepY;
            sScale = 1 - rel * 0.018;
            sOp =
              rel > n - 1.0 ? Math.max(0, (n - 0.72 - rel) / 0.28) : 1;
            sZ = Math.round(10 + pos * 4);
          }
        }

        const rawLocalT = clamp01(
          spread * (1 + Math.max(0, n - 1) * staggerSpan) - i * staggerSpan
        );
        const dropT = droppedRef.current ? easeOutBack(rawLocalT) : rawLocalT;

        const tx = sTx + (0 - sTx) * dropT;
        const ty = sTy + (i * (cardHeight + dropGap) - sTy) * dropT;
        const scale = sScale + (1 - sScale) * dropT;
        const opacity = sOp + (1 - sOp) * clamp01(spread * 2);

        const stackedW = n > 1 ? stageW - (n - 1) * stepX : stageW;
        const w = stackedW + (stageW - stackedW) * clamp01(dropT);

        el.style.width = `${w.toFixed(1)}px`;
        el.style.zIndex = String(spread > 0.5 ? 10 + i : sZ);
        el.style.opacity = opacity.toFixed(3);
        el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(
          2
        )}px, 0) scale(${scale.toFixed(4)})`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [n, stepX, stepY, cardHeight, dropGap]);

  const dragStartRef = useRef({ x: 0, y: 0, pos: 0, move: 0 });
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || n <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      if (droppedRef.current) return;
      e.preventDefault();
      const delta =
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      targetPosRef.current -= delta / 220;
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      snapTimerRef.current = setTimeout(() => {
        targetPosRef.current = Math.round(targetPosRef.current);
      }, 140);
    };

    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", handleWheel);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    };
  }, [n]);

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
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    targetPosRef.current = dragStartRef.current.pos - delta / 110;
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
    : n <= 1
    ? cardHeight + 8
    : cardHeight + (n - 1) * stepY + 12;

  return (
    <div className="relative z-10 isolate space-y-3">
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          height: `${initialStageHeight}px`,
          touchAction: dropped ? "pan-y" : "none",
        }}
        className={`relative w-full select-none ${
          dropped ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        {stackCards.map((doc, idx) => (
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
              width: n > 1 && !dropped ? `calc(100% - ${(n - 1) * stepX}px)` : "100%",
              boxShadow: "var(--card-shadow)",
              transformOrigin: "top center",
            }}
            className="cascade-card absolute left-0 top-0 rounded-[22px] cursor-pointer"
          >
            <SpatialCardArt
              doc={doc}
              revealed={revealIds}
              profileName={profileMap.get(doc.profileId)}
              linkedInsurance={
                doc.type === "rc"
                  ? findLinkedInsuranceForRc(doc, allDocuments || documents)
                  : null
              }
              linkedPuc={
                doc.type === "rc"
                  ? findLinkedPucForRc(doc, allDocuments || documents)
                  : null
              }
            />
          </div>
        ))}
      </div>

      {/* Pagination Pill-Dot Indicator (hidden when dropped into full list) */}
      {!dropped && n > 1 && (
        <div className="flex items-center justify-center gap-2 pt-1">
          {stackCards.map((doc, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={doc.id}
                type="button"
                aria-label={`Focus ${doc.title}`}
                onClick={() => focusCard(idx)}
                className="rounded-full transition-all duration-300"
                style={{
                  width: active ? "22px" : "6px",
                  height: "6px",
                  backgroundColor: active
                    ? "var(--text-primary)"
                    : "var(--bg-thumb)",
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
