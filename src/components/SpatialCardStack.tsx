"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { FamilyProfile, VaultDocument } from "@/types/vault";
import { SpatialCardArt } from "@/components/SpatialCardArt";

interface SpatialCardStackProps {
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  onOpenDoc: (doc: VaultDocument) => void;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function SpatialCardStack({
  documents,
  profiles,
  onOpenDoc,
}: SpatialCardStackProps) {
  const stackCards = useMemo(() => documents.slice(0, 6), [documents]);
  const n = stackCards.length;

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.name])),
    [profiles]
  );

  const targetPosRef = useRef<number>(Math.max(0, n - 1));
  const renderPosRef = useRef<number>(Math.max(0, n - 1));
  const isDraggingRef = useRef(false);
  const justDraggedRef = useRef(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const fanRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, n - 1));

  useEffect(() => {
    const initial = Math.max(0, n - 1);
    targetPosRef.current = initial;
    renderPosRef.current = initial;
    setActiveIndex(initial);
  }, [n]);

  // Continuous smooth lerped animation loop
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

      const rounded = mod(Math.round(next), n);
      setActiveIndex((prev) => (prev === rounded ? prev : rounded));

      if (n === 1) {
        const el = cardRefs.current[0];
        if (el) {
          el.style.zIndex = "20";
          el.style.opacity = "1";
          el.style.transform = "translate3d(42px, 46px, 0) scale(1)";
        }
      } else {
        const stepX = n <= 3 ? 28 : 24;
        const stepY = n <= 3 ? 36 : 30;
        const frontX = (n - 1) * stepX;
        const frontY = (n - 1) * stepY;

        for (let i = 0; i < n; i++) {
          const el = cardRefs.current[i];
          if (!el) continue;

          const rel = mod(next - i, n);
          let tx: number;
          let ty: number;
          let scale: number;
          let opacity: number;
          let z: number;

          if (rel > n - 0.72) {
            const exitT = n - rel;
            tx = frontX + exitT * 72;
            ty = frontY + exitT * 18;
            scale = 1 - exitT * 0.14;
            opacity = Math.max(0, 1 - exitT / 0.55);
            z = 35;
          } else {
            const pos = Math.max(0, n - 1 - rel);
            tx = pos * stepX;
            ty = pos * stepY;
            scale = 1 - rel * 0.025;
            opacity =
              rel > n - 1.0 ? Math.max(0, (n - 0.72 - rel) / 0.28) : 1;
            z = Math.round(10 + pos * 4);
          }

          el.style.zIndex = String(z);
          el.style.opacity = opacity.toFixed(3);
          el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(
            2
          )}px, 0) scale(${scale.toFixed(4)})`;
        }
      }

      // Subtle living sway on the 3 fanned pastel backing layers
      const sway = Math.sin(next * 1.35) * 2.4;
      const baseAngles = [-16, -11, -6];
      const swayMult = [1, 0.7, 0.4];
      for (let f = 0; f < 3; f++) {
        const fan = fanRefs.current[f];
        if (fan) {
          fan.style.transform = `rotate(${(
            baseAngles[f] +
            sway * swayMult[f]
          ).toFixed(2)}deg)`;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [n]);

  // Pointer/Touch drag + Wheel smooth scrolling
  const dragStartRef = useRef({ x: 0, y: 0, pos: 0, move: 0 });
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || n <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta =
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      targetPosRef.current += delta / 220;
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
    if (n <= 1) return;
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
    if (!isDraggingRef.current) return;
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
    targetPosRef.current = dragStartRef.current.pos + delta / 110;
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

  return (
    <div className="space-y-4">
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative h-[296px] w-full max-w-[360px] mx-auto select-none touch-none cursor-grab active:cursor-grabbing"
      >
        {/* 3 Fanned Pastel Backing Layers */}
        <div
          ref={(el) => {
            fanRefs.current[0] = el;
          }}
          className="fan-bg-card pointer-events-none absolute left-[46px] top-[128px] w-[212px] h-[132px] rounded-[18px] shadow-md"
          style={{
            background: "linear-gradient(135deg, #FDE8C8, #F3C48A)",
            transform: "rotate(-16deg)",
            zIndex: 1,
          }}
        />
        <div
          ref={(el) => {
            fanRefs.current[1] = el;
          }}
          className="fan-bg-card pointer-events-none absolute left-[40px] top-[112px] w-[216px] h-[134px] rounded-[18px] shadow-md"
          style={{
            background: "linear-gradient(135deg, #F8D7E3, #E7A7BD)",
            transform: "rotate(-11deg)",
            zIndex: 2,
          }}
        />
        <div
          ref={(el) => {
            fanRefs.current[2] = el;
          }}
          className="fan-bg-card pointer-events-none absolute left-[34px] top-[96px] w-[220px] h-[136px] rounded-[18px] shadow-md"
          style={{
            background: "linear-gradient(135deg, #B8D4EE, #7BA8D7)",
            transform: "rotate(-6deg)",
            zIndex: 3,
          }}
        />

        {/* Interactive Cascading Cards */}
        {stackCards.map((doc, idx) => (
          <div
            key={doc.id}
            ref={(el) => {
              cardRefs.current[idx] = el;
            }}
            onClick={() => {
              if (justDraggedRef.current) return;
              const cur = mod(Math.round(targetPosRef.current), n);
              if (idx === cur || n === 1) {
                onOpenDoc(doc);
              } else {
                focusCard(idx);
              }
            }}
            className="cascade-card absolute left-[16px] top-[6px] w-[224px] h-[140px] rounded-[18px] cursor-pointer"
            style={{ boxShadow: "var(--card-shadow)" }}
          >
            <SpatialCardArt
              doc={doc}
              profileName={profileMap.get(doc.profileId)}
            />
          </div>
        ))}
      </div>

      {/* Pagination Pill-Dot Indicator */}
      {n > 1 && (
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
                  width: active ? "20px" : "5px",
                  height: "5px",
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
