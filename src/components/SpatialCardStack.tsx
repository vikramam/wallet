"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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

const SPRING_TRANSITION =
  "transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease, box-shadow 420ms cubic-bezier(0.22, 1, 0.36, 1)";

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

  const [activeIndex, setActiveIndex] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ down: false, startY: 0, swiped: false });
  const wheelLockRef = useRef(false);

  useEffect(() => {
    setActiveIndex(0);
  }, [n]);

  // Reverse scroll wheel cycling on stack
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || dropped || n <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (wheelLockRef.current) return;
      const delta =
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 12) return;
      wheelLockRef.current = true;
      setTimeout(() => {
        wheelLockRef.current = false;
      }, 220);

      setActiveIndex((prev) =>
        delta > 0 ? (prev - 1 + n) % n : (prev + 1) % n
      );
    };

    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", handleWheel);
    };
  }, [dropped, n]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (dropped || n <= 1) return;
    pointerRef.current = { down: true, startY: e.clientY, swiped: false };
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointerRef.current.down || dropped || n <= 1) return;
    const deltaY = e.clientY - pointerRef.current.startY;
    pointerRef.current.down = false;
    if (Math.abs(deltaY) < 28) return;

    pointerRef.current.swiped = true;
    setTimeout(() => {
      pointerRef.current.swiped = false;
    }, 60);

    // Reversed swipe direction: swipe down -> previous card, swipe up -> next card
    setActiveIndex((prev) =>
      deltaY > 0 ? (prev - 1 + n) % n : (prev + 1) % n
    );
  }

  const cardHeight = 200;
  const dropGap = 14;
  const visibleCap = Math.min(DEPTH_SLOTS.length, n);
  const baseShift = (DEPTH_SLOTS.length - visibleCap) * 44;
  const stackedStageHeight =
    n === 0
      ? 0
      : visibleCap > 0
      ? DEPTH_SLOTS[0].y - baseShift + cardHeight + 18
      : cardHeight + 18;
  const stageHeight = dropped ? n * (cardHeight + dropGap) : stackedStageHeight;

  return (
    <div className="relative z-10 isolate space-y-2">
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          pointerRef.current.down = false;
        }}
        style={{
          height: `${stageHeight}px`,
          perspective: "1200px",
          touchAction: dropped ? "pan-y" : "pan-x",
          transition: "height 420ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className="relative w-full select-none"
      >
        {documents.map((doc, idx) => {
          const depthIndex = n > 0 ? (idx - activeIndex + n) % n : 0;

          let transform: string;
          let opacity: number;
          let zIndex: number;
          let boxShadow: string;
          let pointerEvents: "auto" | "none" = "auto";

          if (dropped) {
            transform = `translate3d(0, ${idx * (cardHeight + dropGap)}px, 0) scale(1)`;
            opacity = 1;
            zIndex = 10 + idx;
            boxShadow =
              "0 14px 28px -10px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.45)";
          } else if (depthIndex < visibleCap) {
            const slot = DEPTH_SLOTS[depthIndex];
            const y = slot.y - baseShift;
            transform = `translate3d(0, ${y}px, 0) scale(${slot.scale})`;
            opacity = slot.opacity;
            zIndex = 50 - depthIndex;
            boxShadow = slot.shadow;
          } else {
            // Hidden overflow queue parked smoothly behind deepest slot
            transform = "translate3d(0, -16px, 0) scale(0.80)";
            opacity = 0;
            zIndex = 40;
            boxShadow = "none";
            pointerEvents = "none";
          }

          return (
            <div
              key={doc.id}
              onClick={() => {
                if (pointerRef.current.swiped) return;
                if (dropped || depthIndex === 0 || n === 1) {
                  onOpenDoc(doc);
                } else {
                  setActiveIndex(idx);
                }
              }}
              style={{
                height: `${cardHeight}px`,
                transformOrigin: "top center",
                transform,
                opacity,
                zIndex,
                boxShadow,
                pointerEvents,
                transition: SPRING_TRANSITION,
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
          );
        })}
      </div>

      {!dropped && n > 1 && (
        <p
          className="text-center text-xs font-medium"
          style={{ color: "var(--text-secondary)" }}
        >
          Tap any peeking card or swipe up/down to cycle stack
        </p>
      )}
    </div>
  );
}
