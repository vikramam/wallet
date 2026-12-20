"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CloudDownload,
  Fingerprint,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
} from "lucide-react";

interface LockGateProps {
  initialized: boolean;
  biometricEnabled?: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onCreateVault: (passphrase: string, ownerName: string) => Promise<void>;
  onUnlockVault: (passphrase: string) => Promise<void>;
  onUnlockBiometrics?: () => Promise<void>;
  onImportBackupFile?: (file: File) => void;
  onRestoreFromDrive?: () => void;
}

export function LockGate({
  initialized,
  biometricEnabled = false,
  theme,
  onToggleTheme,
  onCreateVault,
  onUnlockVault,
  onUnlockBiometrics,
  onImportBackupFile,
  onRestoreFromDrive,
}: LockGateProps) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const autoPromptedRef = useRef(false);

  // Auto-trigger biometric prompt once when LockGate opens with biometrics enabled
  useEffect(() => {
    if (!initialized || !biometricEnabled || !onUnlockBiometrics) return;
    if (autoPromptedRef.current) return;
    autoPromptedRef.current = true;

    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        await onUnlockBiometrics();
      } catch {
        // Silent fallback on cancel or browser user-gesture restriction;
        // user can tap the biometric button or enter PIN below.
      } finally {
        setBusy(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [initialized, biometricEnabled, onUnlockBiometrics]);

  // Lock root html/body scroll while LockGate is mounted (prevents iOS Safari/PWA rubber-band scroll)
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!initialized && !ownerName.trim()) {
      setError("Please enter your name to set up your wallet.");
      return;
    }

    if (passphrase.trim().length < 4) {
      setError("Enter at least 4 characters (PIN or passphrase).");
      return;
    }

    if (!initialized && passphrase !== confirmPassphrase) {
      setError("PIN / Passphrase confirmation does not match.");
      return;
    }

    setBusy(true);
    try {
      if (initialized) {
        await onUnlockVault(passphrase);
      } else {
        await onCreateVault(passphrase, ownerName.trim());
      }
      setPassphrase("");
      setConfirmPassphrase("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open wallet.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-theme={theme}
      className="theme-shell fixed inset-0 z-40 max-w-md mx-auto overflow-hidden overscroll-none touch-none flex flex-col justify-between px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] transition-colors duration-300"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
        borderLeft: "1px solid var(--border-subtle)",
        borderRight: "1px solid var(--border-subtle)",
      }}
    >
      {/* Minimal Top Bar */}
      <header className="flex items-center justify-between shrink-0">
        <span
          className="text-[22px] font-extrabold tracking-tight select-none"
          style={{ color: "var(--text-primary)" }}
        >
          me<span className="opacity-65">.</span>
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          className="tap-press h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5"
          style={{
            backgroundColor: "var(--bg-card)",
            color: "var(--text-primary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {theme === "light" ? (
            <Moon className="w-4 h-4" />
          ) : (
            <Sun className="w-4 h-4" />
          )}
          <span>{theme === "light" ? "Dark" : "Light"}</span>
        </button>
      </header>

      {/* Center Non-Scrolling Content */}
      <div className="my-auto space-y-5">
        <h1 className="text-[32px] leading-[1.12] tracking-[-0.02em]">
          <span className="font-light" style={{ color: "var(--text-secondary)" }}>
            Your digital
          </span>
          <br />
          <span className="font-bold" style={{ color: "var(--text-primary)" }}>
            ID wallet
          </span>
        </h1>

        <form
          onSubmit={handleSubmit}
          className="rounded-[28px] p-5 space-y-4 shadow-sm"
          style={{
            backgroundColor: "var(--bg-sheet)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-primary)",
              }}
            >
              {initialized ? (
                <Lock className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </div>
            <h2 className="text-lg font-bold tracking-tight">
              {initialized ? "Wallet Locked" : "Set Up Your Wallet"}
            </h2>
          </div>

          {initialized && biometricEnabled && onUnlockBiometrics && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setError("");
                  setBusy(true);
                  try {
                    await onUnlockBiometrics();
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Biometric unlock failed. Use PIN below."
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="tap-press w-full px-5 py-3.5 rounded-full text-sm font-semibold flex items-center justify-center gap-2.5 shadow-sm disabled:opacity-60"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                <Fingerprint className="w-5 h-5 shrink-0" />
                <span>Use Face ID / Fingerprint</span>
              </button>

              <div className="flex items-center gap-3">
                <div
                  className="flex-1 h-px"
                  style={{ backgroundColor: "var(--border-subtle)" }}
                />
                <span
                  className="text-xs font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  or use PIN
                </span>
                <div
                  className="flex-1 h-px"
                  style={{ backgroundColor: "var(--border-subtle)" }}
                />
              </div>
            </>
          )}

          {!initialized && (
            <div className="space-y-1">
              <label
                htmlFor="lockgate-owner-name"
                className="block text-xs font-semibold pl-1"
                style={{ color: "var(--text-secondary)" }}
              >
                Enter your name <span className="text-[#EF4444]">*</span>
              </label>
              <input
                id="lockgate-owner-name"
                type="text"
                value={ownerName}
                onChange={(e) => {
                  setOwnerName(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Enter your name"
                className="w-full px-4 py-2.5 rounded-2xl text-base focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border:
                    error && !ownerName.trim()
                      ? "1.5px solid #EF4444"
                      : "1px solid var(--border-subtle)",
                }}
              />
            </div>
          )}

          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder={
              initialized
                ? "Enter PIN or passphrase"
                : "Create PIN or passphrase"
            }
            className="w-full px-4 py-2.5 rounded-2xl text-base focus:outline-none"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          />

          {!initialized && (
            <>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Confirm PIN or passphrase"
                className="w-full px-4 py-2.5 rounded-2xl text-base focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
              <p
                className="text-[11px] leading-snug px-1"
                style={{ color: "var(--text-secondary)" }}
              >
                Your PIN encrypts this vault locally and cannot be recovered. Enable Google Drive or save a <code className="font-mono">.docvault</code> backup after setup.
              </p>
            </>
          )}

          {error && (
            <div className="rounded-2xl bg-[#EF4444]/12 text-[#DC2626] px-3.5 py-2 text-xs font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tap-press w-full py-3.5 rounded-full text-sm font-semibold disabled:opacity-60"
            style={
              initialized && biometricEnabled
                ? {
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }
                : {
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }
            }
          >
            {busy
              ? "Opening..."
              : initialized
              ? "Unlock"
              : "Create Wallet"}
          </button>

          {!initialized && (
            <div
              className="pt-2.5 space-y-2"
              style={{ borderTop: "1px solid var(--border-subtle)" }}
            >
              <p
                className="text-xs text-center"
                style={{ color: "var(--text-secondary)" }}
              >
                Restoring from another phone?
              </p>
              <div className="grid grid-cols-2 gap-2">
                {onImportBackupFile && (
                  <label
                    className="tap-press cursor-pointer py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import File</span>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onImportBackupFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {onRestoreFromDrive && (
                  <button
                    type="button"
                    onClick={onRestoreFromDrive}
                    className="tap-press py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                    style={{
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    <span>Google Drive</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Clean Footer */}
      <p
        className="text-center text-xs shrink-0"
        style={{ color: "var(--text-secondary)" }}
      >
        All scans &amp; documents stay privately on your device
      </p>
    </div>
  );
}
