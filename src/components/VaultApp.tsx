"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  Home,
  Lock,
  Plus,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
} from "lucide-react";
import type {
  FamilyProfile,
  ProfileRelation,
  VaultDocument,
} from "@/types/vault";
import {
  deleteDocument,
  deleteProfile,
  disableBiometricUnlock,
  enableBiometricUnlock,
  hasBiometricUnlock,
  initializeVault,
  isVaultInitialized,
  loadDocumentImage,
  loadVaultData,
  restoreVaultFromDriveEnvelope,
  saveDocument,
  saveProfile,
  unlockVault,
  unlockVaultWithBiometrics,
} from "@/lib/vault-db";
import { isWebAuthnSupported } from "@/lib/biometrics";
import { createSampleDocuments } from "@/lib/sample-data";
import { SpatialCardStack } from "@/components/SpatialCardStack";
import { VaultCategoriesView } from "@/components/VaultCategoriesView";
import { LockGate } from "@/components/LockGate";
import { ScannerModal } from "@/components/ScannerModal";
import { DocumentDetailModal } from "@/components/DocumentDetailModal";
import { FamilyBackupModal } from "@/components/FamilyBackupModal";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function VaultApp() {
  const [booting, setBooting] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<"home" | "vault">("home");
  const [revealIds, setRevealIds] = useState(false);

  const [profiles, setProfiles] = useState<FamilyProfile[]>([]);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>("all");

  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<VaultDocument | null>(null);
  const [familyModalTab, setFamilyModalTab] = useState<"family" | "drive" | null>(
    null
  );
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [showInstallTip, setShowInstallTip] = useState<"ios" | "android" | null>(
    null
  );

  const deferredInstallRef = useRef<BeforeInstallPromptEvent | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("docvault-theme");
    if (savedTheme === "dark" || savedTheme === "light") {
      setTheme(savedTheme);
    }

    setBiometricSupported(isWebAuthnSupported());
    Promise.all([isVaultInitialized(), hasBiometricUnlock()]).then(
      ([init, bio]) => {
        setInitialized(init);
        setBiometricEnabled(bio);
        setBooting(false);
      }
    );

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    }

    const isStandalone = window.matchMedia("(display-mode: standalone)").matches;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (!isStandalone && isIOS) {
      setShowInstallTip("ios");
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredInstallRef.current = e as BeforeInstallPromptEvent;
      if (!isStandalone) setShowInstallTip("android");
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  useEffect(() => {
    if (vaultKey && pendingImportFile && !familyModalTab) {
      setFamilyModalTab("family");
    }
  }, [vaultKey, pendingImportFile, familyModalTab]);

  // Auto-lock after 5 minutes of inactivity
  useEffect(() => {
    if (!vaultKey) return;
    let timer = setTimeout(() => {
      setVaultKey(null);
      setSelectedDoc(null);
      setScannerOpen(false);
      setFamilyModalTab(null);
      notify("Vault auto-locked for safety");
    }, 5 * 60 * 1000);

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setVaultKey(null);
        setSelectedDoc(null);
        setScannerOpen(false);
        setFamilyModalTab(null);
      }, 5 * 60 * 1000);
    };

    window.addEventListener("pointerdown", resetTimer);
    window.addEventListener("keydown", resetTimer);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", resetTimer);
      window.removeEventListener("keydown", resetTimer);
    };
  }, [vaultKey, notify]);

  const refreshVault = useCallback(async (key: CryptoKey) => {
    const data = await loadVaultData(key);
    setProfiles(data.profiles);
    setDocuments(data.documents);
  }, []);

  async function handleCreateVault(passphrase: string, ownerName: string) {
    const key = await initializeVault(passphrase, ownerName);
    setInitialized(true);
    setVaultKey(key);
    await refreshVault(key);
    notify("Encrypted local vault created");
  }

  async function handleUnlockVault(passphrase: string) {
    const key = await unlockVault(passphrase);
    setVaultKey(key);
    await refreshVault(key);
  }

  async function handleUnlockBiometrics() {
    const key = await unlockVaultWithBiometrics();
    setVaultKey(key);
    await refreshVault(key);
    notify("Unlocked with Face ID / Fingerprint");
  }

  async function handleToggleBiometrics(enable: boolean) {
    if (!vaultKey) return;
    if (enable) {
      await enableBiometricUnlock(vaultKey);
      setBiometricEnabled(true);
      notify("Face ID / Fingerprint unlock enabled!");
    } else {
      await disableBiometricUnlock();
      setBiometricEnabled(false);
      notify("Biometric unlock disabled");
    }
  }

  async function handleRestoreDriveOnboarding() {
    const res = await fetch("/api/drive/backup?action=status", {
      cache: "no-store",
    });
    const status = await res.json();
    if (!status.configured) {
      notify("Add Google OAuth keys in .env.local first");
      return;
    }
    if (!status.signedIn) {
      window.location.href = "/api/auth/signin/google";
      return;
    }
    if (!status.backup) {
      notify("No Google Drive backup found yet");
      return;
    }
    const pass = window.prompt(
      "Enter the Vault PIN / Passphrase used to encrypt your Google Drive backup:"
    );
    if (!pass) return;
    try {
      const dl = await fetch("/api/drive/backup?action=download", {
        cache: "no-store",
      });
      const bytes = new Uint8Array(await dl.arrayBuffer());
      const restored = await restoreVaultFromDriveEnvelope(bytes, pass);
      setInitialized(true);
      setVaultKey(restored.key);
      await refreshVault(restored.key);
      notify(`Restored ${restored.importedDocs} documents from Google Drive`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to restore backup");
    }
  }

  async function handleLoadSampleCards() {
    if (!vaultKey) return;
    const targetProfileId = profiles[0]?.id || "profile-self";
    const samples = createSampleDocuments(targetProfileId);
    for (const sample of samples) {
      await saveDocument(vaultKey, sample);
    }
    await refreshVault(vaultKey);
    notify("Loaded 6 sample ID cards");
  }

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem("docvault-theme", next);
  }

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  // Pick a document for the proactive alert pill (e.g., RC insurance / Passport expiry)
  const alertDoc = useMemo(() => {
    return (
      documents.find((d) => /due|exp/i.test(d.statusLabel)) ||
      documents.find((d) => d.expiryDate) ||
      null
    );
  }, [documents]);

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center text-sm font-medium text-[#6B7280]">
        Loading encrypted vault...
      </div>
    );
  }

  if (!vaultKey) {
    return (
      <>
        <LockGate
          initialized={initialized}
          biometricEnabled={biometricEnabled && biometricSupported}
          theme={theme}
          onToggleTheme={toggleTheme}
          onCreateVault={handleCreateVault}
          onUnlockVault={handleUnlockVault}
          onUnlockBiometrics={handleUnlockBiometrics}
          onImportBackupFile={(file) => {
            notify("Create a quick local PIN first, then import the family file.");
            setPendingImportFile(file);
          }}
          onRestoreFromDrive={handleRestoreDriveOnboarding}
        />
        {toast && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#0F1115] text-[#FFFFFF] text-xs font-semibold shadow-xl whitespace-nowrap">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      data-theme={theme}
      className="theme-shell max-w-md mx-auto min-h-screen flex flex-col relative overflow-x-hidden transition-colors duration-300"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
        borderLeft: "1px solid var(--border-subtle)",
        borderRight: "1px solid var(--border-subtle)",
      }}
    >
      {/* Minimalist Top Bar */}
      <header className="px-6 pt-5 pb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className="text-[22px] font-extrabold tracking-tight select-none"
            style={{ color: "var(--text-primary)" }}
          >
            me<span className="opacity-70">.</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRevealIds((r) => !r)}
            aria-label={revealIds ? "Hide ID numbers" : "Show all ID numbers"}
            title={revealIds ? "Hide ID numbers" : "Show all ID numbers"}
            className="tap-press w-10 h-10 rounded-full flex items-center justify-center transition"
            style={
              revealIds
                ? {
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }
                : {
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }
            }
          >
            {revealIds ? (
              <Eye className="w-4 h-4" />
            ) : (
              <EyeOff className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Light/Dark Mode"
            className="tap-press h-10 px-3 rounded-full text-xs font-semibold flex items-center gap-1"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-secondary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <span>◐</span>
            <span>{theme === "light" ? "Dark" : "Light"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setVaultKey(null);
              setSelectedDoc(null);
              setRevealIds(false);
            }}
            aria-label="Lock Vault"
            className="tap-press w-10 h-10 rounded-full flex items-center justify-center"
            style={{
              backgroundColor: "var(--bg-card)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <Lock className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="Scan or Add Document"
            className="tap-press w-11 h-11 rounded-full flex items-center justify-center shadow-md"
            style={{
              backgroundColor: "var(--accent-fab-bg)",
              color: "var(--accent-fab-icon)",
            }}
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* SCREEN 1: HOME (Spatial Wallet Stack pinned cleanly toward top) */}
      {activeTab === "home" ? (
        <main className="flex-1 flex flex-col px-5 pt-2 pb-28 space-y-5">
          {/* Hero Header (Mixed-weight Plus Jakarta Sans matching "Your digital / ID wallet") */}
          <section className="space-y-1">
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
          </section>

          {/* Optional Compact Biometric / Install Tip */}
          {showInstallTip && (
            <div
              className="rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {showInstallTip === "ios"
                    ? 'Tap Share → "Add to Home Screen" for offline storage.'
                    : "Install DocVault for offline scanning."}
                </span>
              </div>
              {showInstallTip === "android" ? (
                <button
                  type="button"
                  onClick={async () => {
                    const p = deferredInstallRef.current;
                    if (p) {
                      await p.prompt();
                      await p.userChoice;
                      setShowInstallTip(null);
                    }
                  }}
                  className="px-3 py-1 rounded-full text-xs font-semibold shrink-0"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  Install
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowInstallTip(null)}
                  className="font-semibold shrink-0"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Hide
                </button>
              )}
            </div>
          )}

          {/* Centerpiece: 3D Spatial Card Stack OR Empty Onboarding */}
          {documents.length > 0 ? (
            <section>
              <SpatialCardStack
                documents={documents}
                profiles={profiles}
                revealIds={revealIds}
                onOpenDoc={(doc) => setSelectedDoc(doc)}
              />
            </section>
          ) : (
            <section
              className="rounded-[28px] p-6 text-center space-y-4"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center mx-auto"
                style={{
                  backgroundColor: "var(--accent-fab-bg)",
                  color: "var(--accent-fab-icon)",
                }}
              >
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold">Your encrypted vault is empty</h2>
                <p
                  className="text-xs mt-1"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Scan Passport, Aadhaar, PAN, DL, RC, or import a family .docvault file.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="tap-press w-full py-3 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  + Scan First Document
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleCards}
                    className="tap-press py-2.5 rounded-full text-xs font-semibold"
                    style={{
                      backgroundColor: "var(--bg-thumb)",
                      color: "var(--text-primary)",
                    }}
                  >
                    Load Samples
                  </button>
                  <button
                    type="button"
                    onClick={() => setFamilyModalTab("family")}
                    className="tap-press py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1"
                    style={{
                      backgroundColor: "var(--bg-thumb)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <Upload className="w-3.5 h-3.5" /> Import File
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Proactive Renewal Alert Pill (or Biometric quick setup pill) */}
          <div className="flex justify-center">
            {alertDoc ? (
              <button
                type="button"
                onClick={() => setSelectedDoc(alertDoc)}
                className="tap-press px-5 py-2.5 rounded-full text-xs font-semibold shadow-sm"
                style={{
                  backgroundColor: "var(--alert-bg)",
                  border: "1px solid var(--alert-border)",
                  color: "var(--alert-text)",
                }}
              >
                {alertDoc.title}: {alertDoc.statusLabel}
              </button>
            ) : biometricSupported && !biometricEnabled ? (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await handleToggleBiometrics(true);
                  } catch (err) {
                    notify(
                      err instanceof Error
                        ? err.message
                        : "Biometric setup unavailable"
                    );
                  }
                }}
                className="tap-press px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <Fingerprint className="w-4 h-4" />
                <span>Enable Face ID / Fingerprint</span>
              </button>
            ) : (
              <div
                className="px-4 py-2 rounded-full text-xs font-medium"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-secondary)",
                }}
              >
                AES-256 Encrypted • {documents.length} docs on-device
              </div>
            )}
          </div>
        </main>
      ) : (
        /* SCREEN 2: VAULT (Categories Collection Carousel) */
        <VaultCategoriesView
          documents={documents}
          profiles={profiles}
          activeProfileId={activeProfileId}
          revealIds={revealIds}
          onSelectProfile={setActiveProfileId}
          onOpenDoc={(doc) => setSelectedDoc(doc)}
          onOpenFamilyManager={() => setFamilyModalTab("family")}
          onOpenScanner={() => setScannerOpen(true)}
        />
      )}

      {/* Detached Floating Bottom Pill Dock */}
      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[416px] z-30">
        <nav
          className="rounded-full px-3 py-2 flex items-center justify-around shadow-xl"
          style={{
            backgroundColor: "var(--dock-bg)",
            border: "1px solid var(--dock-border)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab("home")}
            className="relative flex flex-col items-center gap-1 px-4 py-1 text-xs font-medium transition"
            style={{
              color:
                activeTab === "home"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
            }}
          >
            {activeTab === "home" && (
              <span className="w-5 h-[2px] rounded-full bg-white mb-0.5" />
            )}
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("vault")}
            className="relative flex flex-col items-center gap-1 px-4 py-1 text-xs font-medium transition"
            style={{
              color:
                activeTab === "vault"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
            }}
          >
            {activeTab === "vault" && (
              <span className="w-5 h-[2px] rounded-full bg-white mb-0.5" />
            )}
            <FileText className="w-5 h-5" />
            <span>Vault</span>
          </button>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="relative flex flex-col items-center gap-1 px-4 py-1 text-xs font-medium transition"
            style={{ color: "var(--dock-inactive)" }}
          >
            <ScanLine className="w-5 h-5" />
            <span>Scan</span>
          </button>

          <button
            type="button"
            onClick={() => setFamilyModalTab("drive")}
            className="relative flex flex-col items-center gap-1 px-4 py-1 text-xs font-medium transition"
            style={{ color: "var(--dock-inactive)" }}
          >
            <ShieldCheck className="w-5 h-5" />
            <span>Security</span>
          </button>
        </nav>
      </div>

      {/* Scanner Modal */}
      {scannerOpen && (
        <ScannerModal
          profiles={profiles}
          defaultProfileId={
            activeProfileId !== "all"
              ? activeProfileId
              : profiles[0]?.id || "profile-self"
          }
          nextOrderIndex={documents.length}
          onClose={() => setScannerOpen(false)}
          onSave={async (doc, frontBlob, backBlob) => {
            await saveDocument(vaultKey, doc, frontBlob, backBlob);
            await refreshVault(vaultKey);
            notify(`Saved ${doc.title} locally`);
          }}
        />
      )}

      {/* Document Detail & Safe Share Modal */}
      {selectedDoc && (
        <DocumentDetailModal
          doc={selectedDoc}
          profileName={profileMap.get(selectedDoc.profileId)?.name}
          initialReveal={revealIds}
          vaultKey={vaultKey}
          loadImage={loadDocumentImage}
          onAddBackScan={async (doc, backBlob) => {
            const updated: VaultDocument = {
              ...doc,
              hasBackImage: true,
              updatedAt: Date.now(),
            };
            await saveDocument(vaultKey, updated, null, backBlob);
            await refreshVault(vaultKey);
            setSelectedDoc(updated);
          }}
          onDelete={async (docId) => {
            await deleteDocument(docId);
            await refreshVault(vaultKey);
            notify("Document deleted from device");
          }}
          onClose={() => setSelectedDoc(null)}
          onNotify={notify}
        />
      )}

      {/* Family Profiles + .docvault Transfer + Security & Drive Modal */}
      {familyModalTab && (
        <FamilyBackupModal
          initialTab={familyModalTab}
          vaultKey={vaultKey}
          profiles={profiles}
          documents={documents}
          pendingImportFile={pendingImportFile}
          biometricSupported={biometricSupported}
          biometricEnabled={biometricEnabled}
          onToggleBiometrics={handleToggleBiometrics}
          onAddProfile={async (name, relation: ProfileRelation) => {
            await saveProfile(vaultKey, {
              id: `profile-${crypto.randomUUID().slice(0, 8)}`,
              name,
              relation,
              createdAt: Date.now(),
            });
            await refreshVault(vaultKey);
          }}
          onDeleteProfile={async (profileId) => {
            await deleteProfile(vaultKey, profileId);
            if (activeProfileId === profileId) setActiveProfileId("all");
            await refreshVault(vaultKey);
            notify("Profile removed");
          }}
          onRefreshVault={() => refreshVault(vaultKey)}
          onClose={() => {
            setFamilyModalTab(null);
            setPendingImportFile(null);
          }}
          onNotify={notify}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-xs font-semibold shadow-xl whitespace-nowrap"
          style={{
            backgroundColor: "var(--accent-fab-bg)",
            color: "var(--accent-fab-icon)",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
