"use client";

import { useEffect, useRef, useState } from "react";
import { Lock, Sparkles } from "lucide-react";
import { VaultOverview } from "@/components/VaultOverview";
import type { FamilyProfile, VaultDocument } from "@/types/vault";

interface OverviewBriefingOverlayProps {
  open: boolean;
  theme: "light" | "dark";
  primaryOwnerName: string;
  documents: VaultDocument[];
  profiles: FamilyProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onSelectDoc: (doc: VaultDocument) => void;
  onOpenVehicleWallet: () => void;
  onOpenScanner: () => void;
  onLock: () => void;
  onDismiss: () => void;
}

/**
 * Full-screen Metro Vault Briefing overlay shown on app open,
 * with a fine-dust Thanos-snap disintegration into the Wallet.
 */
export function OverviewBriefingOverlay({
  open,
  theme,
  primaryOwnerName,
  documents,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSelectDoc,
  onOpenVehicleWallet,
  onOpenScanner,
  onLock,
  onDismiss,
}: OverviewBriefingOverlayProps) {
  const [snapping, setSnapping] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setSnapping(false);
    }
    return () => {
      if (animIdRef.current !== null) {
        cancelAnimationFrame(animIdRef.current);
        animIdRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  const triggerThanosSnap = () => {
    if (snapping) return;
    setSnapping(true);

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) {
      window.setTimeout(onDismiss, 450);
      return;
    }

    const rect = container.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(480, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      window.setTimeout(onDismiss, 450);
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette =
      theme === "light"
        ? ["#0F172A", "#64748B", "#10B981", "#EF4444", "#8B5CF6", "#326AFD"]
        : ["#F8FAFC", "#94A3B8", "#10B981", "#EF4444", "#8B5CF6", "#326AFD"];

    const particles: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      alpha: number;
      decay: number;
      delay: number;
      color: string;
    }> = [];

    const count = 900;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: 16 + Math.random() * (w - 32),
        y: 36 + Math.random() * (h - 60),
        vx: 0.45 + Math.random() * 2.1,
        vy: -0.45 - Math.random() * 2.0,
        r: 0.55 + Math.random() * 0.85,
        alpha: 0.65 + Math.random() * 0.35,
        decay: 0.014 + Math.random() * 0.018,
        delay: Math.random() * 14,
        color: palette[Math.floor(Math.random() * palette.length)],
      });
    }

    let frame = 0;
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of particles) {
        if (frame < p.delay) {
          alive++;
          continue;
        }
        p.x += p.vx + Math.sin(frame * 0.1 + p.y * 0.04) * 0.32;
        p.y += p.vy;
        p.alpha -= p.decay;
        if (p.alpha > 0) {
          alive++;
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      frame++;
      if (alive > 0) {
        animIdRef.current = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        animIdRef.current = null;
        onDismiss();
      }
    };

    if (animIdRef.current !== null) cancelAnimationFrame(animIdRef.current);
    tick();
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-40 max-w-md mx-auto flex flex-col overflow-hidden pointer-events-auto"
      style={{
        pointerEvents: snapping ? "none" : "auto",
      }}
    >
      <div
        className="flex-1 flex flex-col overflow-hidden transition-all duration-700 ease-out"
        style={{
          backgroundColor: "var(--bg-canvas)",
          opacity: snapping ? 0 : 1,
          filter: snapping ? "blur(8px)" : "none",
          transform: snapping
            ? "translate(16px, -20px) scale(1.015)"
            : "translate(0, 0) scale(1)",
        }}
      >
        {/* Briefing Header */}
        <header className="px-5 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2 flex items-end justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div
              className="text-sm font-extrabold tracking-tight leading-none mb-1.5 select-none truncate"
              style={{ color: "var(--text-primary)" }}
            >
              {primaryOwnerName}
              <span className="opacity-60">.</span>
            </div>
            <h1
              className="text-[24px] leading-[1.08] tracking-[-0.02em] font-extrabold"
              style={{ color: "var(--text-primary)" }}
            >
              Vault Briefing
            </h1>
          </div>

          <button
            type="button"
            onClick={onLock}
            aria-label="Lock wallet"
            className="tap-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold shrink-0"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
        </header>

        {/* Scrollable Overview Content */}
        <div className="flex-1 overflow-y-auto px-5 pt-2 pb-4">
          <VaultOverview
            documents={documents}
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSelectProfile={onSelectProfile}
            onSelectDoc={onSelectDoc}
            onOpenVehicleWallet={() => {
              onOpenVehicleWallet();
              onDismiss();
            }}
            onOpenScanner={() => {
              onDismiss();
              onOpenScanner();
            }}
          />
        </div>

        {/* Sticky Bottom CTA */}
        <div
          className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shrink-0 space-y-2"
          style={{
            borderTop: "1px solid var(--border-subtle)",
            backgroundColor: "var(--bg-canvas)",
          }}
        >
          {documents.length === 0 && (
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onOpenScanner();
              }}
              className="tap-press w-full py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 transition"
              style={{
                backgroundColor: "var(--accent-fab-bg)",
                color: "var(--accent-fab-icon)",
              }}
            >
              <span>+ Scan First Document</span>
            </button>
          )}
          <button
            type="button"
            onClick={triggerThanosSnap}
            className="tap-press w-full py-3.5 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 transition"
            style={
              documents.length === 0
                ? {
                    backgroundColor: "transparent",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }
                : {
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }
            }
          >
            <span>Open Wallet</span>
            <Sparkles className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Micro-Dust Particle Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
      />
    </div>
  );
}
