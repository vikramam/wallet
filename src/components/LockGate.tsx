"use client";

import React, { useState } from "react";
import { CloudDownload, Fingerprint, Lock, ShieldCheck, Upload } from "lucide-react";

interface LockGateProps {
  initialized: boolean;
  biometricEnabled?: boolean;
  onCreateVault: (passphrase: string, ownerName: string) => Promise<void>;
  onUnlockVault: (passphrase: string) => Promise<void>;
  onUnlockBiometrics?: () => Promise<void>;
  onImportBackupFile?: (file: File) => void;
  onRestoreFromDrive?: () => void;
}

export function LockGate({
  initialized,
  biometricEnabled = false,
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
    <div className="min-h-screen bg-[#326AFD] text-[#FFFFFF] flex items-center justify-center p-5">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex items-center justify-center gap-2.5">
          <span className="grid grid-cols-2 gap-1 w-6 h-6">
            <span className="rounded-full bg-[#92EC47]" />
            <span className="rounded-full bg-[#FFFFFF]" />
            <span className="rounded-full bg-[#FFFFFF]" />
            <span className="rounded-full bg-[#92EC47]" />
          </span>
          <span className="text-xl font-bold tracking-tight">DocVault</span>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[28px] bg-[#FFFFFF] text-[#0C1419] p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#92EC47] text-[#0C1419] flex items-center justify-center shrink-0">
              {initialized ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <h1 className="text-lg font-bold leading-snug">
                {initialized ? "Unlock Your Vault" : "Create Encrypted Vault"}
              </h1>
              <p className="text-xs text-[#6B7482]">
                {initialized
                  ? "Encrypted locally with AES-256-GCM"
                  : "100% on-device. Zero server access."}
              </p>
            </div>
          </div>

          {initialized && biometricEnabled && onUnlockBiometrics && (
            <div className="space-y-2.5">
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
                className="tap-press w-full py-3.5 rounded-full bg-[#326AFD] text-[#FFFFFF] text-base font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
              >
                <Fingerprint className="w-5 h-5" />
                <span>Unlock with Face ID / Fingerprint</span>
              </button>
              <div className="text-xs text-center text-[#6B7482]">
                or unlock with Vault PIN / Passphrase
              </div>
            </div>
          )}

          {!initialized && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#4B5563] block">
                Your Profile Name
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g., Vikram"
                className="w-full px-4 py-3 rounded-full bg-[#F3F5FA] text-base text-[#0C1419] focus:outline-none focus:ring-2 focus:ring-[#326AFD]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-[#4B5563] block">
              {initialized ? "Vault PIN or Passphrase" : "Set Vault PIN or Passphrase"}
            </label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Min 4 characters (PIN or password)"
              autoFocus
              className="w-full px-4 py-3 rounded-full bg-[#F3F5FA] text-base text-[#0C1419] focus:outline-none focus:ring-2 focus:ring-[#326AFD]"
            />
          </div>

          {!initialized && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#4B5563] block">
                Confirm PIN or Passphrase
              </label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Re-enter PIN or password"
                className="w-full px-4 py-3 rounded-full bg-[#F3F5FA] text-base text-[#0C1419] focus:outline-none focus:ring-2 focus:ring-[#326AFD]"
              />
            </div>
          )}

          {error && (
            <div className="rounded-2xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2 text-xs font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tap-press w-full py-3 rounded-full bg-[#0C1419] text-[#FFFFFF] text-sm font-semibold disabled:opacity-60"
          >
            {busy
              ? "Deriving AES-256 Key..."
              : initialized
              ? "Unlock Vault"
              : "Create Local Vault"}
          </button>

          {!initialized && (
            <div className="pt-2 border-t border-[#E6EAF2] space-y-2">
              <p className="text-xs text-[#6B7482] text-center">
                Switching phones or restoring?
              </p>
              <div className="grid grid-cols-2 gap-2">
                {onImportBackupFile && (
                  <label className="tap-press cursor-pointer py-2 px-3 rounded-full bg-[#F3F5FA] text-[#0C1419] text-xs font-semibold flex items-center justify-center gap-1.5">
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
                    className="tap-press py-2 px-3 rounded-full bg-[#F3F5FA] text-[#0C1419] text-xs font-semibold flex items-center justify-center gap-1.5"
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
    </div>
  );
}
