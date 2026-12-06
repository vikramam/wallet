"use client";

import React, { useState } from "react";
import { CloudDownload, Fingerprint, Lock, ShieldCheck, Upload } from "lucide-react";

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
  const [ownerName, setOwnerName] = useState("Me");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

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
        await onCreateVault(passphrase, ownerName);
      }
      setPassphrase("");
      setConfirmPassphrase("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open vault.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-theme={theme}
      className="theme-shell max-w-md mx-auto min-h-screen flex flex-col justify-between px-6 py-6 transition-colors duration-300"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
        borderLeft: "1px solid var(--border-subtle)",
        borderRight: "1px solid var(--border-subtle)",
      }}
    >
      {/* Top Bar matching Home & Vault */}
      <header className="flex items-center justify-between">
        <span
          className="text-[24px] font-extrabold tracking-tight select-none"
          style={{ color: "var(--text-primary)" }}
        >
          me<span className="opacity-70">.</span>
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          className="tap-press h-10 px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5"
          style={{
            backgroundColor: "var(--bg-card)",
            color: "var(--text-secondary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <span>◐</span>
          <span>{theme === "light" ? "Dark" : "Light"}</span>
        </button>
      </header>

      {/* Hero + Auth Sheet */}
      <div className="my-auto py-6 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-[32px] leading-[1.12] tracking-[-0.02em]">
            <span
              className="font-light"
              style={{ color: "var(--text-secondary)" }}
            >
              Your digital
            </span>
            <br />
            <span
              className="font-bold"
              style={{ color: "var(--text-primary)" }}
            >
              ID wallet
            </span>
          </h1>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {initialized
              ? "Unlock your on-device AES-256 vault"
              : "100% on-device encryption. Zero server access."}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[28px] p-6 space-y-4 shadow-sm"
          style={{
            backgroundColor: "var(--bg-sheet)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--accent-fab-bg)",
                color: "var(--accent-fab-icon)",
              }}
            >
              {initialized ? (
                <Lock className="w-5 h-5" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-bold leading-snug">
                {initialized ? "Unlock Vault" : "Create Local Vault"}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                AES-256-GCM • IndexedDB
              </p>
            </div>
          </div>

          {initialized && biometricEnabled && onUnlockBiometrics && (
            <div className="space-y-2.5 pt-1">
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
                className="tap-press w-full py-3.5 rounded-full text-base font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                <Fingerprint className="w-5 h-5" />
                <span>Unlock with Face ID / Fingerprint</span>
              </button>
              <div
                className="text-xs text-center"
                style={{ color: "var(--text-secondary)" }}
              >
                or enter your Vault PIN / Passphrase
              </div>
            </div>
          )}

          {!initialized && (
            <div className="space-y-1.5">
              <label
                className="text-sm font-semibold block"
                style={{ color: "var(--text-secondary)" }}
              >
                Your Profile Name
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g., Vikram"
                className="w-full px-4 py-3 rounded-2xl text-base focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              className="text-sm font-semibold block"
              style={{ color: "var(--text-secondary)" }}
            >
              {initialized
                ? "Vault PIN or Passphrase"
                : "Set Vault PIN or Passphrase"}
            </label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Min 4 characters"
              autoFocus
              className="w-full px-4 py-3 rounded-2xl text-base focus:outline-none"
              style={{
                backgroundColor: "var(--bg-card)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
              }}
            />
          </div>

          {!initialized && (
            <div className="space-y-1.5">
              <label
                className="text-sm font-semibold block"
                style={{ color: "var(--text-secondary)" }}
              >
                Confirm PIN or Passphrase
              </label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Re-enter PIN or password"
                className="w-full px-4 py-3 rounded-2xl text-base focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
            </div>
          )}

          {error && (
            <div className="rounded-2xl bg-[#EF4444]/12 text-[#DC2626] px-4 py-2.5 text-sm font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tap-press w-full py-3.5 rounded-full text-base font-semibold disabled:opacity-60"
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
              ? "Deriving AES-256 Key..."
              : initialized
              ? "Unlock with PIN"
              : "Create Local Vault"}
          </button>

          {!initialized && (
            <div
              className="pt-3 space-y-2.5"
              style={{ borderTop: "1px solid var(--border-subtle)" }}
            >
              <p
                className="text-xs text-center"
                style={{ color: "var(--text-secondary)" }}
              >
                Switching phones or restoring?
              </p>
              <div className="grid grid-cols-2 gap-2">
                {onImportBackupFile && (
                  <label
                    className="tap-press cursor-pointer py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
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
                    className="tap-press py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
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

      <div
        className="text-center text-xs pb-2"
        style={{ color: "var(--text-secondary)" }}
      >
        All scans &amp; OCR run locally on your device
      </div>
    </div>
  );
}
