"use client";

import React, { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import {
  Cloud,
  Download,
  Fingerprint,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  Send,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import type {
  FamilyProfile,
  PortableBundlePayload,
  ProfileRelation,
  VaultDocument,
} from "@/types/vault";
import {
  exportEncryptedBundle,
  importEncryptedBundle,
  previewEncryptedBundle,
} from "@/lib/vault-db";
import { shareOrDownloadFile } from "@/lib/pdf-share";

interface DriveStatus {
  configured: boolean;
  signedIn: boolean;
  backup?: {
    id: string;
    modifiedTime?: string;
    sizeBytes?: number;
  } | null;
  error?: string;
}

interface FamilyBackupModalProps {
  initialTab?: "family" | "drive";
  vaultKey: CryptoKey;
  profiles: FamilyProfile[];
  documents: VaultDocument[];
  pendingImportFile?: File | null;
  biometricSupported: boolean;
  biometricEnabled: boolean;
  onToggleBiometrics: (enable: boolean) => Promise<void>;
  onAddProfile: (name: string, relation: ProfileRelation) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onRefreshVault: () => Promise<void>;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function generateTransferCode(): string {
  const words = ["mango", "river", "lotus", "cloud", "amber", "cedar", "tiger", "pearl"];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${w}-${n}`;
}

export function FamilyBackupModal({
  initialTab = "family",
  vaultKey,
  profiles,
  documents,
  pendingImportFile,
  biometricSupported,
  biometricEnabled,
  onToggleBiometrics,
  onAddProfile,
  onDeleteProfile,
  onRefreshVault,
  onClose,
  onNotify,
}: FamilyBackupModalProps) {
  const [tab, setTab] = useState<"family" | "drive">(initialTab);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioErr, setBioErr] = useState("");

  // Add Family Member
  const [newName, setNewName] = useState("");
  const [newRelation, setNewRelation] = useState<ProfileRelation>("Spouse");

  // Export Profile (.docvault / .bak)
  const [exportProfileId, setExportProfileId] = useState<string>(
    profiles[0]?.id || "all"
  );
  const [exportPass, setExportPass] = useState(() => generateTransferCode());
  const [exporting, setExporting] = useState(false);

  // Import Profile (.docvault / .bak)
  const [importFileBytes, setImportFileBytes] = useState<Uint8Array | null>(null);
  const [importFileName, setImportFileName] = useState("");
  const [importPass, setImportPass] = useState("");
  const [importPreview, setImportPreview] = useState<{
    payload: PortableBundlePayload;
    imageCount: number;
  } | null>(null);
  const [importTargetProfileName, setImportTargetProfileName] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState("");

  // Google Drive Backup
  const [driveStatus, setDriveStatus] = useState<DriveStatus | null>(null);
  const [driveVaultPass, setDriveVaultPass] = useState("");
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveErr, setDriveErr] = useState("");

  useEffect(() => {
    if (pendingImportFile) {
      handleSelectImportFile(pendingImportFile);
    }
  }, [pendingImportFile]);

  useEffect(() => {
    if (tab === "drive") {
      fetchDriveStatus();
    }
  }, [tab]);

  async function fetchDriveStatus() {
    try {
      const res = await fetch("/api/drive/backup?action=status", {
        cache: "no-store",
      });
      const data = (await res.json()) as DriveStatus;
      setDriveStatus(data);
    } catch {
      setDriveStatus({ configured: false, signedIn: false });
    }
  }

  async function handleSelectImportFile(file: File) {
    setImportErr("");
    setImportPreview(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    setImportFileBytes(bytes);
    setImportFileName(file.name);
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    await onAddProfile(newName.trim(), newRelation);
    setNewName("");
    onNotify(`Added profile "${newName.trim()}"`);
  }

  async function handleExportTransfer() {
    if (exportPass.trim().length < 4) {
      onNotify("Use at least 4 characters for the transfer password/PIN.");
      return;
    }
    setExporting(true);
    try {
      const bytes = await exportEncryptedBundle(vaultKey, exportPass.trim(), {
        profileId: exportProfileId,
        kind: exportProfileId === "all" ? "full_backup" : "family_transfer",
      });
      const profLabel =
        exportProfileId === "all"
          ? "All_Vault"
          : (profiles.find((p) => p.id === exportProfileId)?.name || "Profile").replace(
              /\s+/g,
              "_"
            );
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/octet-stream",
      });
      const filename = `${profLabel}.docvault`;
      const outcome = await shareOrDownloadFile(
        blob,
        filename,
        `Encrypted DocVault Transfer (${profLabel})`
      );
      onNotify(
        outcome === "shared"
          ? `Shared ${filename} — share password separately!`
          : `Saved ${filename}`
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleDecryptPreview(e: React.FormEvent) {
    e.preventDefault();
    if (!importFileBytes || !importPass.trim()) return;
    setImportErr("");
    setImportBusy(true);
    try {
      const preview = await previewEncryptedBundle(importFileBytes, importPass.trim());
      setImportPreview(preview);
      setImportTargetProfileName(preview.payload.profiles[0]?.name || "");
    } catch (err) {
      setImportErr(
        err instanceof Error ? err.message : "Could not decrypt this file."
      );
    } finally {
      setImportBusy(false);
    }
  }

  async function handleConfirmImport() {
    if (!importPreview) return;
    setImportBusy(true);
    try {
      const res = await importEncryptedBundle(vaultKey, importPreview.payload, {
        targetProfileName: importTargetProfileName.trim() || undefined,
      });
      await onRefreshVault();
      onNotify(`Imported ${res.importedDocs} encrypted documents`);
      setImportFileBytes(null);
      setImportFileName("");
      setImportPass("");
      setImportPreview(null);
      onClose();
    } finally {
      setImportBusy(false);
    }
  }

  async function handleDriveUpload() {
    if (driveVaultPass.trim().length < 4) {
      setDriveErr("Enter your Vault PIN/Passphrase to seal the Drive backup.");
      return;
    }
    setDriveErr("");
    setDriveBusy(true);
    try {
      const bytes = await exportEncryptedBundle(vaultKey, driveVaultPass.trim(), {
        kind: "full_backup",
      });
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: "application/octet-stream",
      });
      const initRes = await fetch("/api/drive/backup?action=init-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          size: blob.size,
          origin: window.location.origin,
        }),
      });
      const initText = await initRes.text();
      let initData: { uploadUrl?: string; error?: string } = {};
      try {
        initData = JSON.parse(initText);
      } catch {
        // Keep clean fallback below
      }
      if (!initRes.ok || !initData.uploadUrl) {
        throw new Error(
          initData.error || `Could not start Drive upload (${initRes.status})`
        );
      }

      const res = await fetch(initData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: blob,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        let message = `Drive upload failed (${res.status})`;
        try {
          const parsed = JSON.parse(errText);
          if (parsed?.error?.message) message = parsed.error.message;
          else if (parsed?.error) message = parsed.error;
        } catch {
          // Keep clean fallback message for non-JSON error pages
        }
        throw new Error(message);
      }
      await fetchDriveStatus();
      onNotify("Encrypted backup saved to Google Drive!");
    } catch (err) {
      setDriveErr(err instanceof Error ? err.message : "Drive backup failed");
    } finally {
      setDriveBusy(false);
    }
  }

  async function handleDriveRestore() {
    if (driveVaultPass.trim().length < 4) {
      setDriveErr("Enter the Vault PIN/Passphrase used when encrypting this backup.");
      return;
    }
    setDriveErr("");
    setDriveBusy(true);
    try {
      const res = await fetch("/api/drive/backup?action=download", {
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to download from Drive");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const preview = await previewEncryptedBundle(bytes, driveVaultPass.trim());
      const imported = await importEncryptedBundle(vaultKey, preview.payload, {
        replaceAll: false,
      });
      await onRefreshVault();
      onNotify(`Restored ${imported.importedDocs} documents from Google Drive`);
      onClose();
    } catch (err) {
      setDriveErr(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setDriveBusy(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-in"
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl modal-sheet-in"
        style={{
          backgroundColor: "var(--bg-sheet)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 pt-5 pb-3 flex items-center justify-between"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div>
            <h2 className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>
              Family &amp; Encrypted Backup
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Android ↔ iOS encrypted transfer &amp; Google Drive sync
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-press w-9 h-9 rounded-full flex items-center justify-center"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-5 pt-3">
          <div
            className="grid grid-cols-2 p-1 rounded-full"
            style={{ backgroundColor: "var(--bg-card)" }}
          >
            <button
              type="button"
              onClick={() => setTab("family")}
              className="py-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              style={
                tab === "family"
                  ? {
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }
                  : { color: "var(--text-secondary)" }
              }
            >
              <Users className="w-3.5 h-3.5" /> Family &amp; .docvault
            </button>
            <button
              type="button"
              onClick={() => setTab("drive")}
              className="py-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              style={
                tab === "drive"
                  ? { backgroundColor: "#326AFD", color: "#FFFFFF" }
                  : { color: "var(--text-secondary)" }
              }
            >
              <Cloud className="w-3.5 h-3.5" /> Security &amp; Drive
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === "family" ? (
            <>
              {/* Family Members List */}
              <div
                className="rounded-[22px] p-4 space-y-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <h3 className="text-sm font-semibold">Family Profiles</h3>
                <div className="space-y-2">
                  {profiles.map((p) => {
                    const count = documents.filter((d) => d.profileId === p.id).length;
                    return (
                      <div
                        key={p.id}
                        className="rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2 text-sm"
                        style={{
                          backgroundColor: "var(--bg-sheet)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div>
                          <span className="font-semibold">{p.name}</span>
                          <span
                            className="ml-2"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {p.relation} • {count} doc{count === 1 ? "" : "s"}
                          </span>
                        </div>
                        {profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteProfile(p.id)}
                            className="text-[#EF4444] p-1 hover:opacity-75"
                            title="Delete Profile"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleAddMember} className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Add member (e.g., Ananya)"
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-full text-base focus:outline-none"
                    style={{
                      backgroundColor: "var(--bg-sheet)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  />
                  <select
                    value={newRelation}
                    onChange={(e) => setNewRelation(e.target.value as ProfileRelation)}
                    className="px-3 py-2.5 rounded-full text-sm font-medium focus:outline-none"
                    style={{
                      backgroundColor: "var(--bg-sheet)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <option value="Spouse">Spouse</option>
                    <option value="Parent">Parent</option>
                    <option value="Child">Child</option>
                    <option value="Vehicle">Vehicle</option>
                    <option value="Other">Other</option>
                  </select>
                  <button
                    type="submit"
                    className="tap-press w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {/* Export / Share Profile to Wife/Husband */}
              <div className="rounded-[22px] bg-[#326AFD] text-white p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold">
                    Send Encrypted File (.docvault)
                  </h3>
                  <p className="text-xs text-white/85">
                    Includes all extracted data + front/back images, locked with a transfer code.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={exportProfileId}
                    onChange={(e) => setExportProfileId(e.target.value)}
                    className="px-3 py-2 rounded-full bg-white text-[#0F1115] text-xs font-semibold focus:outline-none"
                    style={{ color: "#0F1115" }}
                  >
                    <option value="all">All Profiles ({documents.length})</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={exportPass}
                      onChange={(e) => setExportPass(e.target.value)}
                      placeholder="Transfer PIN/Code"
                      className="w-full px-3 py-2 rounded-full bg-white text-[#0F1115] text-xs font-mono font-bold focus:outline-none"
                      style={{ color: "#0F1115" }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(exportPass).catch(() => {});
                      onNotify("Copied transfer code");
                    }}
                    className="text-xs font-semibold text-[#92EC47] underline underline-offset-2"
                  >
                    Copy Code ({exportPass})
                  </button>
                  <button
                    type="button"
                    disabled={exporting || documents.length === 0}
                    onClick={handleExportTransfer}
                    className="tap-press px-4 py-2 rounded-full bg-[#92EC47] text-[#0F1115] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{exporting ? "Sealing..." : "Share .docvault"}</span>
                  </button>
                </div>
              </div>

              {/* Import Family File (.docvault / .bak) */}
              <div
                className="rounded-[22px] p-4 space-y-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <h3 className="text-sm font-semibold">
                    Import Family / Backup File (.docvault / .bak)
                  </h3>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Works seamlessly across Android &amp; iPhone. Requires sender&apos;s password/PIN.
                  </p>
                </div>

                {!importFileBytes ? (
                  <label
                    className="tap-press cursor-pointer w-full py-3 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    <Upload className="w-4 h-4" />
                    <span>Choose .docvault or .bak File</span>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSelectImportFile(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                ) : !importPreview ? (
                  <form onSubmit={handleDecryptPreview} className="space-y-2.5">
                    <div className="text-xs font-medium">
                      Selected: <span className="font-mono">{importFileName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={importPass}
                        onChange={(e) => setImportPass(e.target.value)}
                        placeholder="Enter sender's PIN / password"
                        autoFocus
                        className="flex-1 px-3.5 py-2.5 rounded-full text-base font-medium focus:outline-none"
                        style={{
                          backgroundColor: "var(--bg-sheet)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      />
                      <button
                        type="submit"
                        disabled={importBusy}
                        className="tap-press px-4 py-2.5 rounded-full bg-[#326AFD] text-white text-sm font-semibold"
                      >
                        {importBusy ? "..." : "Decrypt"}
                      </button>
                    </div>
                    {importErr && (
                      <p className="text-xs text-[#EF4444] font-medium">{importErr}</p>
                    )}
                  </form>
                ) : (
                  <div
                    className="rounded-2xl p-3.5 space-y-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-sheet)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="font-semibold text-[#16A34A]">
                      Decrypted {importPreview.payload.documents.length} documents &amp;{" "}
                      {importPreview.imageCount} images!
                    </div>
                    <div>
                      <label
                        className="block mb-1"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        Import under Profile Name:
                      </label>
                      <input
                        type="text"
                        value={importTargetProfileName}
                        onChange={(e) => setImportTargetProfileName(e.target.value)}
                        className="w-full px-3 py-2 rounded-full font-semibold focus:outline-none"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setImportFileBytes(null);
                          setImportPreview(null);
                          setImportPass("");
                        }}
                        className="flex-1 py-2 rounded-full font-semibold"
                        style={{
                          backgroundColor: "var(--bg-card)",
                          color: "var(--text-primary)",
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={importBusy}
                        onClick={handleConfirmImport}
                        className="flex-1 py-2 rounded-full font-semibold"
                        style={{
                          backgroundColor: "var(--accent-fab-bg)",
                          color: "var(--accent-fab-icon)",
                        }}
                      >
                        {importBusy ? "Saving..." : "Import Into Vault"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Security & Google Drive Backup Tab */
            <div className="space-y-4">
              {/* Biometric Face ID / Fingerprint Card */}
              <div
                className="rounded-[22px] p-4 space-y-2.5"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-[#326AFD] text-white flex items-center justify-center shrink-0">
                      <Fingerprint className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">
                        Face ID / Fingerprint Unlock
                      </div>
                      <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {biometricEnabled
                          ? "Active on this device (PIN remains backup)"
                          : biometricSupported
                          ? "Uses WebAuthn Passkey PRF to unwrap AES key"
                          : "WebAuthn unavailable in this browser"}
                      </div>
                    </div>
                  </div>
                  {biometricSupported && (
                    <button
                      type="button"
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
                      className="tap-press px-3.5 py-2 rounded-full text-xs font-semibold shrink-0"
                      style={
                        biometricEnabled
                          ? {
                              backgroundColor: "var(--bg-sheet)",
                              color: "#EF4444",
                              border: "1px solid var(--border-subtle)",
                            }
                          : {
                              backgroundColor: "var(--accent-fab-bg)",
                              color: "var(--accent-fab-icon)",
                            }
                      }
                    >
                      {bioBusy
                        ? "..."
                        : biometricEnabled
                        ? "Disable"
                        : "Enable"}
                    </button>
                  )}
                </div>
                {bioErr && (
                  <p className="text-xs text-[#EF4444] font-medium">{bioErr}</p>
                )}
              </div>

              <div
                className="rounded-[22px] p-4 space-y-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Google Drive Vault Sync</h3>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      Stored in your private hidden AppData folder, AES-256 encrypted locally first.
                    </p>
                  </div>
                  <KeyRound className="w-5 h-5 text-[#326AFD] shrink-0" />
                </div>

                {!driveStatus ? (
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Checking Google session...
                  </p>
                ) : !driveStatus.configured ? (
                  <div
                    className="rounded-2xl p-3.5 text-xs space-y-1.5"
                    style={{
                      backgroundColor: "var(--bg-sheet)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="font-semibold text-[#F59E0B]">
                      Google OAuth keys not set yet
                    </div>
                    <p style={{ color: "var(--text-secondary)" }}>
                      Add <code>AUTH_GOOGLE_ID</code>, <code>AUTH_GOOGLE_SECRET</code>, and{" "}
                      <code>AUTH_SECRET</code> to <code>.env.local</code> / Vercel to enable Google Sign-In &amp; Drive backup.
                    </p>
                  </div>
                ) : !driveStatus.signedIn ? (
                  <button
                    type="button"
                    onClick={() => void signIn("google", { redirectTo: window.location.origin })}
                    className="tap-press w-full py-3 rounded-full text-xs font-semibold flex items-center justify-center gap-2"
                    style={{
                      backgroundColor: "var(--accent-fab-bg)",
                      color: "var(--accent-fab-icon)",
                    }}
                  >
                    <LogIn className="w-4 h-4" /> Sign in with Google for Drive Backup
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div
                      className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs"
                      style={{
                        backgroundColor: "var(--bg-sheet)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div className="font-semibold text-[#16A34A]">
                          Google Drive Connected
                        </div>
                        <div style={{ color: "var(--text-secondary)" }}>
                          {driveStatus.backup
                            ? `Last backup: ${new Date(
                                driveStatus.backup.modifiedTime || ""
                              ).toLocaleString()}`
                            : "No Drive backup uploaded yet"}
                        </div>
                      </div>
                      <a
                        href="/api/auth/signout"
                        className="text-xs font-semibold flex items-center gap-1"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        <LogOut className="w-3.5 h-3.5" /> Sign out
                      </a>
                    </div>

                    <input
                      type="password"
                      value={driveVaultPass}
                      onChange={(e) => setDriveVaultPass(e.target.value)}
                      placeholder="Confirm Vault PIN/Passphrase to encrypt/decrypt"
                      className="w-full px-3.5 py-2.5 rounded-full text-base font-medium focus:outline-none"
                      style={{
                        backgroundColor: "var(--bg-sheet)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    />

                    {driveErr && (
                      <p className="text-xs text-[#EF4444] font-medium">{driveErr}</p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={driveBusy}
                        onClick={handleDriveUpload}
                        className="tap-press py-2.5 rounded-full bg-[#326AFD] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{driveBusy ? "..." : "Backup Now"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={driveBusy || !driveStatus.backup}
                        onClick={handleDriveRestore}
                        className="tap-press py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                        style={{
                          backgroundColor: "var(--accent-fab-bg)",
                          color: "var(--accent-fab-icon)",
                        }}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Restore</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Manual Offline Full Vault Download */}
              <div
                className="rounded-[22px] p-4 flex items-center justify-between gap-3"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div className="text-xs font-semibold">Manual Offline Full Backup</div>
                  <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    Save encrypted .docvault file to Files / iCloud
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setExportProfileId("all");
                    setTab("family");
                  }}
                  className="px-3.5 py-2 rounded-full text-xs font-semibold shrink-0"
                  style={{
                    backgroundColor: "var(--bg-sheet)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  Export All
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
