"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import type { VaultDocument } from "@/types/vault";
import { parseExpiryDate } from "@/lib/expiry-date";

export interface DocVaultNativePlugin {
  setScreenPrivacy(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  getPendingShortcut(): Promise<{ action?: string | null }>;
  scanDocument(): Promise<{ base64: string }>;
  recognizeImage(options: {
    base64: string;
  }): Promise<{ qrText: string | null; lines: string[] }>;
  refreshDriveToken(): Promise<{ accessToken: string }>;
}

export const DocVaultNative =
  registerPlugin<DocVaultNativePlugin>("DocVaultNative");

export const SCREEN_PRIVACY_STORAGE_KEY = "docvault-screen-privacy";
export const EXPIRY_ALERTS_STORAGE_KEY = "docvault-expiry-alerts";

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function syncNativeStatusBar(theme: "light" | "dark"): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setStyle({
      style: theme === "dark" ? Style.Dark : Style.Light,
    });
    if (Capacitor.getPlatform() === "android") {
      await StatusBar.setBackgroundColor({
        color: theme === "dark" ? "#0B0D12" : "#F8F9FB",
      });
    }
  } catch {
    // Ignore on unsupported devices
  }
}

export async function hideNativeSplash(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    // Ignore if already hidden
  }
}

export async function applyStoredScreenPrivacy(): Promise<boolean> {
  const saved =
    typeof window !== "undefined"
      ? localStorage.getItem(SCREEN_PRIVACY_STORAGE_KEY)
      : null;
  const enabled = saved === null ? true : saved === "true";
  if (isNativeAndroid()) {
    await DocVaultNative.setScreenPrivacy({ enabled }).catch(() => {});
  }
  return enabled;
}

export async function updateScreenPrivacy(enabled: boolean): Promise<void> {
  if (typeof window !== "undefined") {
    localStorage.setItem(SCREEN_PRIVACY_STORAGE_KEY, String(enabled));
  }
  if (isNativeAndroid()) {
    await DocVaultNative.setScreenPrivacy({ enabled });
  }
}

function parseFlexibleDate(raw?: string): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 9, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // MM/YY (card expiry)
  const my = s.match(/^(\d{2})\/(\d{2})$/);
  if (my) {
    const d = new Date(2000 + Number(my[2]), Number(my[1]) - 1, 1, 9, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(9, 0, 0, 0);
  return parsed;
}

export async function syncExpiryNotifications(
  documents: VaultDocument[]
): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;

  const enabled =
    typeof window === "undefined"
      ? true
      : localStorage.getItem(EXPIRY_ALERTS_STORAGE_KEY) !== "false";

  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications });
    }
    if (!enabled) return 0;

    let perm = await LocalNotifications.checkPermissions();
    if (perm.display === "prompt" || perm.display === "prompt-with-rationale") {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== "granted") return 0;

    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const offsets = [60, 30, 7];
    const toSchedule: Array<{
      id: number;
      title: string;
      body: string;
      schedule: { at: Date };
      smallIcon?: string;
    }> = [];

    let nextId = 1000;
    for (const doc of documents) {
      const exp = parseExpiryDate(doc.expiryDate);
      if (!exp) continue;
      exp.setHours(9, 0, 0, 0);
      for (const daysBefore of offsets) {
        const triggerMs = exp.getTime() - daysBefore * dayMs;
        if (triggerMs > now + 60_000) {
          toSchedule.push({
            id: nextId++,
            title: `${doc.title} expiring in ${daysBefore} days`,
            body: `${doc.holderName || "Your document"} expires on ${doc.expiryDate}. Open DocVault to review or renew.`,
            schedule: { at: new Date(triggerMs) },
          });
        }
      }
    }

    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({ notifications: toSchedule.slice(0, 48) });
    }
    return toSchedule.length;
  } catch {
    return 0;
  }
}
