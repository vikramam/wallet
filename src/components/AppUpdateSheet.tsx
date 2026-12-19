"use client";

import React from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Download } from "lucide-react";

export const DISMISSED_UPDATE_TAG_KEY = "docvault-dismissed-update-tag";

export interface AvailableApkUpdate {
  tagName: string;
  currentVersion: string;
  sizeMb: string;
  notes: string;
  downloadUrl: string;
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForApkUpdate(
  ignoreDismissed = false
): Promise<{ update: AvailableApkUpdate | null; currentVersion: string }> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
    return { update: null, currentVersion: "" };
  }
  let currentVersion = "1.0.0";
  try {
    const info = await CapApp.getInfo();
    currentVersion = info.version || "1.0.0";
  } catch {
    return { update: null, currentVersion };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { update: null, currentVersion };
  }

  const res = await fetch(
    "https://api.github.com/repos/vikramam/wallet/releases/latest",
    { cache: "no-store" }
  );
  if (!res.ok) return { update: null, currentVersion };

  const rel = (await res.json()) as {
    tag_name?: string;
    body?: string;
    assets?: Array<{ name: string; size: number; browser_download_url: string }>;
  };

  const tagName = rel.tag_name || "";
  if (!tagName || compareVersions(tagName, currentVersion) <= 0) {
    return { update: null, currentVersion };
  }

  if (
    !ignoreDismissed &&
    typeof window !== "undefined" &&
    localStorage.getItem(DISMISSED_UPDATE_TAG_KEY) === tagName
  ) {
    return { update: null, currentVersion };
  }

  const apk =
    rel.assets?.find(
      (a) =>
        a.name.toLowerCase().includes("release") &&
        a.name.toLowerCase().endsWith(".apk")
    ) || rel.assets?.find((a) => a.name.toLowerCase().endsWith(".apk"));

  if (!apk?.browser_download_url) {
    return { update: null, currentVersion };
  }

  const notes = (rel.body || "Performance improvements and bug fixes.")
    .replace(/^###\s*/gm, "")
    .trim();

  return {
    currentVersion,
    update: {
      tagName,
      currentVersion,
      sizeMb: `${(apk.size / (1024 * 1024)).toFixed(1)} MB`,
      notes,
      downloadUrl: apk.browser_download_url,
    },
  };
}

interface AppUpdateSheetProps {
  update: AvailableApkUpdate | null;
  onLater: () => void;
}

export function AppUpdateSheet({ update, onLater }: AppUpdateSheetProps) {
  if (!update) return null;

  return (
    <div
      onClick={onLater}
      className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-xs flex items-end justify-center p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[26px] p-5 space-y-3.5 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-[#326AFD] flex items-center justify-center shrink-0">
            <Download className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold">Update Available</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-[#10B981]">
                {update.tagName}
              </span>
            </div>
            <p
              className="text-[11px]"
              style={{ color: "var(--text-secondary)" }}
            >
              Current: v{update.currentVersion} • {update.sizeMb}
            </p>
          </div>
        </div>

        <div
          className="rounded-xl p-3 text-xs leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap"
          style={{
            backgroundColor: "var(--bg-card)",
            color: "var(--text-secondary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {update.notes}
        </div>

        <div className="grid grid-cols-5 gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              localStorage.setItem(DISMISSED_UPDATE_TAG_KEY, update.tagName);
              onLater();
            }}
            className="col-span-2 tap-press py-2.5 rounded-full text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg-thumb)",
              color: "var(--text-primary)",
            }}
          >
            Later
          </button>
          <a
            href={update.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onLater}
            className="col-span-3 tap-press py-2.5 rounded-full bg-[#326AFD] text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Update Now</span>
          </a>
        </div>
      </div>
    </div>
  );
}
