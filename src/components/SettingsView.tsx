"use client";

import React, { useEffect, useState } from "react";
import { Share } from "@capacitor/share";
import {
  downloadNativeDriveBackup,
  getNativeDriveStatus,
  signInNativeDrive,
  signOutNativeDrive,
  uploadNativeDriveBackup,
} from "@/lib/native-drive";
import {
  Bell,
  Bug,
  ChevronRight,
  Clock,
  Cloud,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileOutput,
  Fingerprint,
  Lightbulb,
  Lock,
  LogIn,
  LogOut,
  MessageSquarePlus,
  Moon,
  Scale,
  Share2,
  Shield,
  Star,
  Sun,
  Upload,
  X,
} from "lucide-react";
import {
  EXPIRY_ALERTS_STORAGE_KEY,
  SCREEN_PRIVACY_STORAGE_KEY,
  isNativeAndroid,
  syncExpiryNotifications,
  updateScreenPrivacy,
} from "@/lib/docvault-native";
import {
  DRIVE_ENVELOPE_PASSPHRASE,
  exportEncryptedBundle,
  importEncryptedBundle,
  previewEncryptedBundle,
} from "@/lib/vault-db";
import { shareOrDownloadFile } from "@/lib/pdf-share";

interface DriveStatus {
  configured: boolean;
  signedIn: boolean;
  email?: string | null;
  backup?: {
    id: string;
    modifiedTime?: string;
    sizeBytes?: number;
  } | null;
  error?: string;
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function getOrdinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

function formatDriveBackupTime(
  iso?: string
): { formatted: string; ago: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;

  const day = d.getDate();
  const month = MONTH_SHORT[d.getMonth()];
  const year = d.getFullYear();
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;

  const formatted = `${day}${getOrdinalSuffix(day)} ${month} ${year} ${hours}:${mins} ${ampm}`;

  const diffMs = Math.max(0, Date.now() - d.getTime());
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  let ago = "just now";
  if (diffDays >= 1) {
    ago = `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
  } else if (diffHours >= 1) {
    ago = `${diffHours} hr${diffHours === 1 ? "" : "s"} ago`;
  } else if (diffMins >= 1) {
    ago = `${diffMins} min${diffMins === 1 ? "" : "s"} ago`;
  }

  return { formatted, ago };
}

interface SettingsViewProps {
  theme: "light" | "dark";
  onSetTheme: (theme: "light" | "dark") => void;
  autoLockMinutes: number;
  onChangeAutoLockMinutes: (mins: number) => void;
  biometricSupported: boolean;
  biometricEnabled: boolean;
  onToggleBiometrics: (enable: boolean) => Promise<void>;
  vaultKey: CryptoKey;
  onRefreshVault: () => Promise<void>;
  onLockNow: () => void;
  onGoToProfileTransfer?: () => void;
  onNotify: (msg: string) => void;
}

export function SettingsView({
  theme,
  onSetTheme,
  autoLockMinutes,
  onChangeAutoLockMinutes,
  biometricSupported,
  biometricEnabled,
  onToggleBiometrics,
  vaultKey,
  onRefreshVault,
  onLockNow,
  onNotify,
}: SettingsViewProps) {
  const [bioBusy, setBioBusy] = useState(false);
  const [bioErr, setBioErr] = useState("");
  const [screenPrivacy, setScreenPrivacy] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem(SCREEN_PRIVACY_STORAGE_KEY) !== "false";
  });
  const [expiryAlerts, setExpiryAlerts] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem(EXPIRY_ALERTS_STORAGE_KEY) !== "false";
  });
  const [displayScale, setDisplayScale] = useState<number>(() => {
    if (typeof window === "undefined") return 100;
    const saved = Number(localStorage.getItem("docvault-scale"));
    return saved >= 80 && saved <= 130 ? saved : 100;
  });

  function applyDisplayScale(pct: number) {
    setDisplayScale(pct);
    localStorage.setItem("docvault-scale", String(pct));
    document.documentElement.style.fontSize = pct === 100 ? "" : `${pct}%`;
    onNotify(`Display size set to ${pct}%`);
  }

  const [driveStatus, setDriveStatus] = useState<DriveStatus | null>(null);
  const [legalSheet, setLegalSheet] = useState<"privacy" | "disclaimer" | null>(null);
  const [feedbackSheetOpen, setFeedbackSheetOpen] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);

  const shareAppUrl = isNativeAndroid()
    ? "https://play.google.com/store/apps/details?id=com.docvault.wallet"
    : typeof window !== "undefined"
    ? window.location.origin
    : "https://play.google.com/store/apps/details?id=com.docvault.wallet";
  const shareAppMessage = `Check out DocVault — a free, 100% on-device encrypted ID & document wallet (zero servers, zero ads). Store Aadhaar, PAN, Passport, RC, Insurance & Certificates safely offline! 🔒\n\n${shareAppUrl}`;
  const [driveVaultPass, setDriveVaultPass] = useState("");
  const [needsLegacyDrivePin, setNeedsLegacyDrivePin] = useState(false);
  const [driveAutoSync, setDriveAutoSync] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("docvault-drive-autosync") === "true";
  });
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveProgress, setDriveProgress] = useState<number | null>(null);
  const [driveStage, setDriveStage] = useState<string>("");
  const [driveAction, setDriveAction] = useState<"backup" | "restore" | null>(null);
  const [driveRestoreSummary, setDriveRestoreSummary] = useState<{
    docCount: number;
    imageCount: number;
    members: { id: string; name: string; relation: string; count: number }[];
  } | null>(null);
  const [driveErr, setDriveErr] = useState("");

  const [backupSheetOpen, setBackupSheetOpen] = useState(false);
  const [backupPass, setBackupPass] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupErr, setBackupErr] = useState("");

  useEffect(() => {
    fetchDriveStatus();
  }, []);

  async function fetchDriveStatus() {
    try {
      const data = await getNativeDriveStatus();
      setDriveStatus(data);
    } catch {
      setDriveStatus({ configured: false, signedIn: false });
    }
  }

  async function handleDriveConnect() {
    if (driveBusy) return;
    setDriveErr("");
    setDriveBusy(true);
    try {
      await signInNativeDrive();
      await fetchDriveStatus();
      onNotify("Connected to Google Drive");
    } catch (err) {
      setDriveErr(err instanceof Error ? err.message : "Google Sign-In failed");
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleDriveSignOut() {
    await signOutNativeDrive();
    await fetchDriveStatus();
    onNotify("Signed out of Google Drive");
  }

  async function handleDriveUpload(includePdfs = true) {
    setDriveErr("");
    setNeedsLegacyDrivePin(false);
    setDriveRestoreSummary(null);
    setDriveAction("backup");
    setDriveBusy(true);
    setDriveProgress(5);
    setDriveStage("Encrypting vault on-device...");
    try {
      const bytes = await exportEncryptedBundle(vaultKey, DRIVE_ENVELOPE_PASSPHRASE, {
        kind: "full_backup",
        includePdfs,
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/octet-stream",
      });
      const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
      setDriveStage(`Uploading ${sizeMb} MB to Google Drive...`);
      setDriveProgress(10);

      await uploadNativeDriveBackup(blob, (pct, loaded) => {
        setDriveProgress(pct);
        const loadedMb = (loaded / (1024 * 1024)).toFixed(2);
        setDriveStage(`Uploading ${loadedMb} / ${sizeMb} MB...`);
      });

      setDriveProgress(100);
      setDriveStage("Saved to Google Drive!");
      await fetchDriveStatus();
      onNotify("Encrypted backup saved to Google Drive!");
    } catch (err) {
      setDriveErr(err instanceof Error ? err.message : "Drive backup failed");
    } finally {
      setDriveBusy(false);
      setDriveAction(null);
      setTimeout(() => {
        setDriveProgress(null);
        setDriveStage("");
      }, 900);
    }
  }

  async function handleDriveRestore() {
    setDriveErr("");
    setDriveRestoreSummary(null);
    setDriveAction("restore");
    setDriveBusy(true);
    setDriveProgress(5);
    setDriveStage("Connecting to Google Drive...");
    try {
      const bytes = await downloadNativeDriveBackup((pct, loaded, total) => {
        setDriveProgress(pct);
        const loadedMb = (loaded / (1024 * 1024)).toFixed(2);
        if (total && total > 0) {
          const totalMb = (total / (1024 * 1024)).toFixed(2);
          setDriveStage(`Downloading ${loadedMb} / ${totalMb} MB...`);
        } else {
          setDriveStage(`Downloading ${loadedMb} MB...`);
        }
      });
      setDriveProgress(80);
      setDriveStage("Decrypting backup...");
      let preview;
      try {
        preview = await previewEncryptedBundle(bytes, DRIVE_ENVELOPE_PASSPHRASE);
        setNeedsLegacyDrivePin(false);
      } catch {
        const legacyPass = driveVaultPass.trim();
        if (legacyPass.length < 4) {
          setNeedsLegacyDrivePin(true);
          throw new Error(
            "This older backup was encrypted with a PIN. Enter your previous backup PIN below and tap Restore."
          );
        }
        preview = await previewEncryptedBundle(bytes, legacyPass);
        setNeedsLegacyDrivePin(false);
      }
      setDriveProgress(90);
      setDriveStage("Restoring documents & images...");
      const imported = await importEncryptedBundle(vaultKey, preview.payload, {
        replaceAll: false,
      });
      await onRefreshVault();
      setDriveProgress(100);
      setDriveStage("Restore complete!");
      const members = preview.payload.profiles.map((p) => ({
        id: p.id,
        name: p.name,
        relation: p.relation,
        count: preview.payload.documents.filter((d) => d.profileId === p.id)
          .length,
      }));
      setDriveRestoreSummary({
        docCount: imported.importedDocs,
        imageCount: preview.imageCount,
        members,
      });
      onNotify(`Restored ${imported.importedDocs} documents from Google Drive`);
    } catch (err) {
      setDriveErr(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setDriveBusy(false);
      setDriveAction(null);
      setTimeout(() => {
        setDriveProgress(null);
        setDriveStage("");
      }, 900);
    }
  }

  async function handleManualOfflineBackup(e: React.FormEvent) {
    e.preventDefault();
    if (backupPass.trim().length < 4) {
      setBackupErr("Use at least 4 characters for your backup passcode.");
      return;
    }
    setBackupErr("");
    setBackupBusy(true);
    try {
      const bytes = await exportEncryptedBundle(vaultKey, backupPass.trim(), {
        kind: "full_backup",
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/octet-stream",
      });
      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = `DocVault_Backup_${dateStamp}.docvault`;
      const outcome = await shareOrDownloadFile(
        blob,
        filename,
        "Encrypted DocVault Offline Backup"
      );
      setBackupPass("");
      setBackupSheetOpen(false);
      onNotify(
        outcome === "shared"
          ? `Shared ${filename} — keep your passcode safe!`
          : `Saved ${filename}`
      );
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : "Backup export failed");
    } finally {
      setBackupBusy(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col px-5 pt-3.5 pb-28 space-y-4">
      {/* Appearance */}
      <section className="space-y-1.5">
        <h2
          className="px-1 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: "var(--text-secondary)" }}
        >
          Appearance
        </h2>
        <div
          className="rounded-[22px] overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 12px 26px -8px rgba(20, 18, 16, 0.12)",
          }}
        >
          <div
            className="px-4 py-3 flex items-center justify-between gap-2"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                {theme === "light" ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Theme</div>
                <div
                  className="text-[11px] truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Light or Dark wallet
                </div>
              </div>
            </div>

            <div
              className="inline-flex p-0.5 rounded-full gap-0.5 shrink-0"
              style={{
                backgroundColor: "var(--bg-thumb)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <button
                type="button"
                onClick={() => onSetTheme("light")}
                className="px-3 py-1 rounded-full text-xs font-semibold transition"
                style={
                  theme === "light"
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }
                    : { color: "var(--text-secondary)" }
                }
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => onSetTheme("dark")}
                className="px-3 py-1 rounded-full text-xs font-semibold transition"
                style={
                  theme === "dark"
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }
                    : { color: "var(--text-secondary)" }
                }
              >
                Dark
              </button>
            </div>
          </div>

          {/* Display Size / Text Zoom */}
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-600 flex items-center justify-center shrink-0 text-xs font-extrabold">
                Aa
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Display Size</div>
                <div
                  className="text-[11px] leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Scale text &amp; UI across the app ({displayScale}%)
                </div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: "85%", val: 85 },
                { label: "90%", val: 90 },
                { label: "95%", val: 95 },
                { label: "100%", val: 100 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => applyDisplayScale(opt.val)}
                  className="py-1.5 rounded-full text-[11px] font-semibold transition text-center"
                  style={
                    displayScale === opt.val
                      ? {
                          backgroundColor: "var(--accent-fab-bg)",
                          color: "var(--accent-fab-icon)",
                        }
                      : {
                          backgroundColor: "var(--bg-thumb)",
                          color: "var(--text-secondary)",
                        }
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Security & Privacy */}
      <section className="space-y-1.5">
        <h2
          className="px-1 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: "var(--text-secondary)" }}
        >
          Security &amp; Privacy
        </h2>
        <div
          className="rounded-[22px] overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 12px 26px -8px rgba(20, 18, 16, 0.12)",
          }}
        >
          {/* Face ID / Biometrics */}
          <div
            className="px-4 py-3 space-y-2"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <Fingerprint className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Face ID / Passkey</div>
                  <div
                    className="text-[11px] truncate"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {biometricEnabled
                      ? "Enabled (PIN stays backup)"
                      : biometricSupported
                      ? "Tap to enable hardware unlock"
                      : "Unavailable in this browser"}
                  </div>
                </div>
              </div>

              {biometricSupported && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={biometricEnabled}
                  disabled={bioBusy}
                  onClick={async () => {
                    setBioErr("");
                    setBioBusy(true);
                    try {
                      await onToggleBiometrics(!biometricEnabled);
                    } catch (err) {
                      setBioErr(
                        err instanceof Error
                          ? err.message
                          : "Could not configure biometrics"
                      );
                    } finally {
                      setBioBusy(false);
                    }
                  }}
                  className="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 disabled:opacity-50"
                  style={{
                    backgroundColor: biometricEnabled
                      ? "#10B981"
                      : "var(--bg-thumb)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <span
                    className="w-5 h-5 rounded-full bg-white shadow transition-transform"
                    style={{
                      transform: `translateX(${
                        biometricEnabled ? "20px" : "0px"
                      })`,
                    }}
                  />
                </button>
              )}
            </div>
            {bioErr && (
              <p className="text-xs text-[#EF4444] font-medium pl-10">
                {bioErr}
              </p>
            )}
          </div>

          {/* Auto-Lock Timer */}
          <div
            className="px-4 py-3 flex items-center justify-between gap-2"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-600 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Auto-Lock</div>
                <div
                  className="text-[11px] truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Lock after inactivity
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {[1, 5, 15].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onChangeAutoLockMinutes(mins)}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold transition"
                  style={
                    autoLockMinutes === mins
                      ? {
                          backgroundColor: "var(--accent-fab-bg)",
                          color: "var(--accent-fab-icon)",
                        }
                      : {
                          backgroundColor: "var(--bg-thumb)",
                          color: "var(--text-secondary)",
                        }
                  }
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Native Android Screen Privacy & Expiry Notifications */}
          {isNativeAndroid() && (
            <>
              <div
                className="px-4 py-3 flex items-center justify-between gap-3"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                    <Shield className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Screen Privacy</div>
                    <div
                      className="text-[11px] leading-snug"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Block screenshots &amp; hide Recents preview
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={screenPrivacy}
                  onClick={async () => {
                    const next = !screenPrivacy;
                    setScreenPrivacy(next);
                    await updateScreenPrivacy(next);
                    onNotify(
                      next
                        ? "Screenshot & Recents protection enabled"
                        : "Screenshot protection disabled"
                    );
                  }}
                  className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 ${
                    screenPrivacy ? "bg-[#16A34A]" : "bg-black/15 dark:bg-white/20"
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                      screenPrivacy ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div
                className="px-4 py-3 flex items-center justify-between gap-3"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Expiry Reminders</div>
                    <div
                      className="text-[11px] leading-snug"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Notify 60, 30 &amp; 7 days before expiry
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={expiryAlerts}
                  onClick={async () => {
                    const next = !expiryAlerts;
                    setExpiryAlerts(next);
                    localStorage.setItem(EXPIRY_ALERTS_STORAGE_KEY, String(next));
                    const { loadVaultData } = await import("@/lib/vault-db");
                    const { documents } = await loadVaultData(vaultKey);
                    const count = await syncExpiryNotifications(documents);
                    onNotify(
                      next
                        ? `Scheduled ${count} offline expiry reminder${count === 1 ? "" : "s"}`
                        : "Expiry reminders turned off"
                    );
                  }}
                  className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 ${
                    expiryAlerts ? "bg-[#16A34A]" : "bg-black/15 dark:bg-white/20"
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                      expiryAlerts ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </>
          )}

          {/* Lock Wallet Now */}
          <button
            type="button"
            onClick={onLockNow}
            className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <span className="text-sm font-semibold text-rose-600">
                Lock Wallet Now
              </span>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>
        </div>
      </section>

      {/* Cloud & Portability */}
      <section className="space-y-1.5">
        <h2
          className="px-1 text-[11px] font-bold uppercase tracking-wider"
          style={{ color: "var(--text-secondary)" }}
        >
          Cloud &amp; Portability
        </h2>
        <div
          className="rounded-[22px] overflow-hidden"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 12px 26px -8px rgba(20, 18, 16, 0.12)",
          }}
        >
          {/* Google Drive Sync */}
          <div
            className="p-4 space-y-3"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            {!driveStatus ? (
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                  <Cloud className="w-4 h-4" />
                </div>
                <p
                  className="text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Checking Google session...
                </p>
              </div>
            ) : !driveStatus.configured ? (
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <Cloud className="w-4 h-4" />
                </div>
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-[#F59E0B]">
                    Google Drive Sync Not Configured
                  </div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    Add <code>NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID</code> in{" "}
                    <code>.env.local</code> to enable direct Google Drive AppData backups.
                  </p>
                </div>
              </div>
            ) : !driveStatus.signedIn ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
                      <Cloud className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        Google Drive Sync
                      </div>
                      <div
                        className="text-[11px] leading-snug"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Hidden AppData • AES-256
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDriveConnect}
                    disabled={driveBusy}
                    className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-60"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{driveBusy ? "Connecting..." : "Connect"}</span>
                  </button>
                </div>
                {driveErr && (
                  <p className="text-xs text-[#EF4444] font-medium">
                    {driveErr}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Cloud className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold">
                          Google Drive
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            driveStatus.backup
                              ? "bg-emerald-500/15 text-emerald-600"
                              : "bg-blue-500/15 text-blue-500"
                          }`}
                        >
                          {driveStatus.backup ? "Synced" : "Connected"}
                        </span>
                        {driveStatus.email && (
                          <span
                            className="text-[10px] truncate"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {driveStatus.email}
                          </span>
                        )}
                      </div>
                      {(() => {
                        const info = formatDriveBackupTime(
                          driveStatus.backup?.modifiedTime
                        );
                        if (!info) {
                          return (
                            <div className="space-y-0.5 mt-0.5">
                              <div
                                className="text-[11px] leading-snug"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                No Drive backup uploaded yet
                              </div>
                              <div
                                className="text-[10px] leading-snug opacity-80"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                Drive backups are separate between Web/iPhone and Android. Moving devices? Use Manual Offline Backup (.docvault).
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div
                            className="text-[11px] leading-snug mt-0.5 flex flex-wrap items-center gap-1.5"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            <span>Last backup: {info.formatted}</span>
                            <span className="px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400 text-[10px] font-semibold whitespace-nowrap">
                              {info.ago}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDriveSignOut}
                    className="text-[11px] font-semibold flex items-center gap-1 shrink-0 pt-1"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign out</span>
                  </button>
                </div>

                {needsLegacyDrivePin && (
                  <input
                    type="password"
                    value={driveVaultPass}
                    onChange={(e) => setDriveVaultPass(e.target.value)}
                    placeholder="Enter previous backup PIN to restore"
                    className="w-full px-3.5 py-2 rounded-xl text-xs focus:outline-none"
                    style={{
                      backgroundColor: "var(--bg-thumb)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  />
                )}

                {driveProgress !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span style={{ color: "var(--text-secondary)" }}>
                        {driveStage || "Uploading..."}
                      </span>
                      <span style={{ color: "var(--text-primary)" }}>
                        {driveProgress}%
                      </span>
                    </div>
                    <div
                      className="w-full h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: "var(--bg-thumb)" }}
                    >
                      <div
                        className="h-full rounded-full bg-[#326AFD] transition-all duration-200"
                        style={{ width: `${driveProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {driveErr && (
                  <p className="text-xs text-[#EF4444] font-medium">
                    {driveErr}
                  </p>
                )}

                <div
                  className="flex items-center justify-between gap-2 pt-1 pb-0.5"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">
                      Auto-Sync to Drive
                    </div>
                    <div
                      className="text-[11px] leading-snug"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Back up changes automatically in background
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={driveAutoSync}
                    onClick={() => {
                      const next = !driveAutoSync;
                      setDriveAutoSync(next);
                      localStorage.setItem(
                        "docvault-drive-autosync",
                        next ? "true" : "false"
                      );
                      window.dispatchEvent(
                        new CustomEvent("docvault-autosync-changed", {
                          detail: next,
                        })
                      );
                      onNotify(
                        next
                          ? "Auto-Sync to Google Drive enabled"
                          : "Auto-Sync to Google Drive paused"
                      );
                    }}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                      driveAutoSync ? "bg-[#10B981]" : "bg-[#CBD5E1]"
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        driveAutoSync ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {driveRestoreSummary && (
                  <div
                    className="rounded-xl p-3 space-y-1.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-thumb)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#16A34A]">
                        Restored {driveRestoreSummary.docCount} documents &amp;{" "}
                        {driveRestoreSummary.imageCount} images!
                      </span>
                      <button
                        type="button"
                        onClick={() => setDriveRestoreSummary(null)}
                        className="text-[11px] font-semibold opacity-70"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        ✕
                      </button>
                    </div>
                    {driveRestoreSummary.members.length > 0 && (
                      <div className="space-y-1 pt-0.5">
                        {driveRestoreSummary.members.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between text-[11px]"
                          >
                            <span className="font-medium">
                              {m.name}{" "}
                              <span style={{ color: "var(--text-secondary)" }}>
                                ({m.relation})
                              </span>
                            </span>
                            <span style={{ color: "var(--text-secondary)" }}>
                              {m.count} ID{m.count === 1 ? "" : "s"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={() => void handleDriveUpload(true)}
                    className="tap-press py-2 rounded-xl bg-[#326AFD] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {driveBusy && driveAction === "backup"
                        ? driveProgress !== null
                          ? `${driveProgress}%`
                          : "..."
                        : "Backup Now"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={driveBusy || !driveStatus.backup}
                    onClick={handleDriveRestore}
                    className="tap-press py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--bg-thumb)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {driveBusy && driveAction === "restore"
                        ? driveProgress !== null
                          ? `${driveProgress}%`
                          : "..."
                        : "Restore"}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() => void handleDriveUpload(false)}
                  className="w-full text-center text-[11px] font-semibold text-[#326AFD] pt-0.5 disabled:opacity-50"
                >
                  Backup Without PDFs (Lightweight &amp; Fast)
                </button>
              </>
            )}
          </div>

          {/* Manual Offline Backup */}
          <button
            type="button"
            onClick={() => {
              setBackupErr("");
              setBackupSheetOpen(true);
            }}
            className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-xl bg-slate-500/15 flex items-center justify-center shrink-0"
                style={{ color: "var(--text-primary)" }}
              >
                <FileOutput className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">
                  Manual Offline Backup
                </div>
                <div
                  className="text-[11px] truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Export encrypted .docvault file
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>

          {/* App Tour */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("docvault-replay-tour"))}
            className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-[#326AFD] flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">App Walkthrough</div>
                <div
                  className="text-[11px] leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Replay the 5-step feature tour
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>

          {/* Share with Friends */}
          <button
            type="button"
            onClick={() => setShareSheetOpen(true)}
            className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-[#10B981] flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Share with Friends</div>
                <div
                  className="text-[11px] leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Invite family &amp; friends to DocVault
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>

          {/* Feedback & Support */}
          <button
            type="button"
            onClick={() => setFeedbackSheetOpen(true)}
            className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            style={
              isNativeAndroid()
                ? { borderBottom: "1px solid var(--border-subtle)" }
                : undefined
            }
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-violet-500/15 text-[#8B5CF6] flex items-center justify-center shrink-0">
                <MessageSquarePlus className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Feedback &amp; Support</div>
                <div
                  className="text-[11px] leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Report a bug, request a feature, or rate us
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>

          {/* Check for Updates on Google Play */}
          {isNativeAndroid() && (
            <a
              href="https://play.google.com/store/apps/details?id=com.docvault.wallet"
              target="_blank"
              rel="noopener noreferrer"
              className="tap-press w-full px-4 py-3 flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-[#10B981] flex items-center justify-center shrink-0">
                  <ExternalLink className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Updates on Google Play</div>
                  <div
                    className="text-[11px] leading-snug"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Open DocVault listing to check for updates
                  </div>
                </div>
              </div>
              <ChevronRight
                className="w-4 h-4 shrink-0"
                style={{ color: "var(--text-secondary)" }}
              />
            </a>
          )}
        </div>
      </section>

      {/* ABOUT & LEGAL */}
      <section className="space-y-2.5">
        <h2
          className="text-xs font-semibold uppercase tracking-wider px-1"
          style={{ color: "var(--text-secondary)" }}
        >
          About &amp; Legal
        </h2>
        <div
          className="rounded-[24px] overflow-hidden shadow-sm"
          style={{ backgroundColor: "var(--bg-card)" }}
        >
          <button
            type="button"
            onClick={() => setLegalSheet("privacy")}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#059669]/15 text-[#10B981] flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Privacy Policy</div>
                <div
                  className="text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Zero servers · 100% on-device storage
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>

          <button
            type="button"
            onClick={() => setLegalSheet("disclaimer")}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#D97706]/15 text-[#F59E0B] flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Disclaimer &amp; Terms</div>
                <div
                  className="text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Not government-affiliated · OCR &amp; PIN notice
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--text-secondary)" }}
            />
          </button>
        </div>
      </section>

      <div
        className="text-center text-[11px] pt-1 space-y-0.5"
        style={{ color: "var(--text-secondary)" }}
      >
        <p>DocVault • AES-256-GCM • On-Device OCR</p>
        <p>© 2026 DocVault (Vikram Mulgund). All rights reserved.</p>
      </div>

      {/* Share with Friends Sheet */}
      {shareSheetOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareSheetOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3.5 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Share DocVault</h3>
                <p
                  className="text-[11px]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Help friends keep their IDs private &amp; offline
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareSheetOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="rounded-2xl p-3.5 text-xs leading-relaxed whitespace-pre-wrap break-all"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {shareAppMessage}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (isNativeAndroid()) {
                      await Share.share({
                        title: "DocVault — Private ID & Document Wallet",
                        text: shareAppMessage,
                        dialogTitle: "Share DocVault",
                      });
                    } else if (
                      typeof navigator !== "undefined" &&
                      navigator.share
                    ) {
                      await navigator.share({
                        title: "DocVault — Private ID & Document Wallet",
                        text: shareAppMessage,
                      });
                    } else if (
                      typeof navigator !== "undefined" &&
                      navigator.clipboard
                    ) {
                      await navigator.clipboard.writeText(shareAppMessage);
                      onNotify("Invite link copied!");
                    }
                    setShareSheetOpen(false);
                  } catch {
                    // User cancelled share sheet
                  }
                }}
                className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <Share2 className="w-4 h-4" />
                <span>Share App Link</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    if (
                      typeof navigator !== "undefined" &&
                      navigator.clipboard
                    ) {
                      await navigator.clipboard.writeText(shareAppMessage);
                      onNotify("Invite link copied!");
                    }
                  } catch {
                    onNotify("Could not copy link");
                  } finally {
                    setShareSheetOpen(false);
                  }
                }}
                className="tap-press w-full py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Invite Link</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback & Support Sheet */}
      {feedbackSheetOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setFeedbackSheetOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 space-y-3 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Feedback &amp; Support</h3>
                <p
                  className="text-[11px]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  No tracking · opens your email app directly
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackSheetOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="rounded-[20px] overflow-hidden"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <a
                href={`mailto:vikramam.1993@gmail.com?subject=${encodeURIComponent(
                  "DocVault Bug Report"
                )}&body=${encodeURIComponent(
                  `Platform: ${
                    isNativeAndroid() ? "Android App" : "Web PWA"
                  }\nDevice / OS:\n\nWhat happened:\n\nSteps to reproduce:\n1. \n2. \n`
                )}`}
                onClick={() => setFeedbackSheetOpen(false)}
                className="tap-press w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-[#F43F5E] flex items-center justify-center shrink-0">
                    <Bug className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Report a Bug</div>
                    <div
                      className="text-[11px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Send details of an issue you ran into
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className="w-4 h-4 shrink-0"
                  style={{ color: "var(--text-secondary)" }}
                />
              </a>

              <a
                href={`mailto:vikramam.1993@gmail.com?subject=${encodeURIComponent(
                  "DocVault Feature Request"
                )}&body=${encodeURIComponent(
                  `Platform: ${
                    isNativeAndroid() ? "Android App" : "Web PWA"
                  }\n\nFeature idea:\n\nWhy this would help:\n`
                )}`}
                onClick={() => setFeedbackSheetOpen(false)}
                className="tap-press w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                style={
                  isNativeAndroid()
                    ? { borderBottom: "1px solid var(--border-subtle)" }
                    : undefined
                }
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-[#F59E0B] flex items-center justify-center shrink-0">
                    <Lightbulb className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">Request a Feature</div>
                    <div
                      className="text-[11px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Suggest a new card, scan, or workflow
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className="w-4 h-4 shrink-0"
                  style={{ color: "var(--text-secondary)" }}
                />
              </a>

              {isNativeAndroid() && (
                <a
                  href="https://play.google.com/store/apps/details?id=com.docvault.wallet"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setFeedbackSheetOpen(false)}
                  className="tap-press w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[#10B981] flex items-center justify-center shrink-0">
                      <Star className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        Rate on Google Play
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Share a review on the Play Store
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 shrink-0"
                    style={{ color: "var(--text-secondary)" }}
                  />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Legal & Privacy Sheet */}
      {legalSheet && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setLegalSheet(null);
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] max-h-[82dvh] overflow-y-auto p-5 space-y-3 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {legalSheet === "privacy"
                  ? "Privacy Policy"
                  : "Disclaimer & Terms"}
              </h3>
              <button
                type="button"
                onClick={() => setLegalSheet(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {legalSheet === "privacy" ? (
              <div className="space-y-2.5 text-xs leading-relaxed">
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">1. 100% On-Device Storage</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    All documents, scanned photos, and extracted fields are encrypted with AES-256 and stored locally on your device. DocVault operates no backend servers to collect or view your IDs.
                  </p>
                </div>
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">2. Camera &amp; Gallery Access</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    Camera and photo library permissions are used strictly on-device for scanning IDs via offline OCR/QR. Photos are never uploaded to third-party AI or cloud services.
                  </p>
                </div>
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">3. Google Drive Backup (Optional)</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    If you sign in with Google, DocVault only accesses its own encrypted backup files in your personal Google Drive when you back up or restore.
                  </p>
                </div>
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">4. Zero Ads or Tracking</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    DocVault contains no advertising SDKs, behavioral analytics, or data brokers.
                  </p>
                </div>
                <a
                  href="/privacy"
                  className="w-full py-2.5 px-3 rounded-2xl flex items-center justify-center gap-2 text-xs font-semibold transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Full Privacy Policy
                </a>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs leading-relaxed">
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">1. Not a Government App</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    DocVault is an independent personal document wallet and is NOT affiliated with, endorsed by, or connected to UIDAI, Income Tax Department, Passport Seva, Parivahan, Election Commission of India, or any government authority. Carry official physical or DigiLocker-verified originals where legally required.
                  </p>
                </div>
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">2. OCR &amp; Scanning Accuracy</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    Auto-scanned fields (OCR, QR, MRZ) are extracted for convenience and may contain errors. You are responsible for verifying all saved details against your original documents.
                  </p>
                </div>
                <div
                  className="rounded-2xl p-3 space-y-1"
                  style={{ backgroundColor: "var(--bg-card)" }}
                >
                  <div className="font-bold">3. PIN &amp; Data Recovery</div>
                  <p style={{ color: "var(--text-secondary)" }}>
                    Because DocVault has no servers and never stores your PIN or encryption keys, forgotten PINs or uninstalled devices cannot be recovered by us unless you saved a Google Drive backup or .docvault file.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* In-Settings Manual Offline Backup Sheet */}
      {backupSheetOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setBackupSheetOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                Manual Offline Backup (.docvault)
              </h2>
              <button
                type="button"
                onClick={() => setBackupSheetOpen(false)}
                aria-label="Close"
                className="tap-press w-8 h-8 rounded-full flex items-center justify-center"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className="rounded-2xl p-3.5 space-y-2"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <div className="text-xs font-bold text-[#326AFD]">
                What is this used for?
              </div>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                Creates a complete, AES-256 encrypted backup file of all your profiles, IDs, and scans so you can store it offline (Files, iCloud Drive, or USB).
              </p>
              <ol
                className="text-[11px] space-y-1 pl-4 list-decimal"
                style={{ color: "var(--text-primary)" }}
              >
                <li>Enter a backup passcode below and keep it somewhere safe.</li>
                <li>
                  Tap <strong>Download Backup File</strong> to save the{" "}
                  <code className="font-mono">.docvault</code> file to your device.
                </li>
                <li>
                  To restore later on any device, open{" "}
                  <strong>Profile → Import Family File</strong> and enter this passcode.
                </li>
              </ol>
            </div>

            <form onSubmit={handleManualOfflineBackup} className="space-y-3">
              <input
                type="password"
                autoFocus
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Set backup passcode (min 4 chars)"
                className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />

              {backupErr && (
                <p className="text-xs text-[#EF4444] font-medium">
                  {backupErr}
                </p>
              )}

              <button
                type="submit"
                disabled={backupBusy}
                className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <FileOutput className="w-4 h-4" />
                <span>
                  {backupBusy
                    ? "Encrypting Backup..."
                    : "Download Backup File (.docvault)"}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
