"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Fingerprint, Lock, Plus, Search, Smartphone, Sparkles, Upload, Users } from "lucide-react";
import type {
  DocCategory,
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
  reorderDocuments,
  restoreVaultFromDriveEnvelope,
  saveDocument,
  saveProfile,
  unlockVault,
  unlockVaultWithBiometrics,
} from "@/lib/vault-db";
import { isWebAuthnSupported } from "@/lib/biometrics";
import { createSampleDocuments } from "@/lib/sample-data";
import { buildSafeSharePdf, shareOrDownloadFile } from "@/lib/pdf-share";
import { CardVisual } from "@/components/CardVisual";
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
  const [dismissBioPrompt, setDismissBioPrompt] = useState(false);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [profiles, setProfiles] = useState<FamilyProfile[]>([]);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);

  const [activeProfileId, setActiveProfileId] = useState<string>("all");
  const [activeCategory, setActiveCategory] = useState<DocCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [spreadAll, setSpreadAll] = useState(false);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [revealAllNumbers, setRevealAllNumbers] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<VaultDocument | null>(null);
  const [familyModalTab, setFamilyModalTab] = useState<"family" | "drive" | null>(
    null
  );
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  const [isOffline, setIsOffline] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showInstallTip, setShowInstallTip] = useState<"ios" | "android" | null>(
    null
  );

  const deferredInstallRef = useRef<BeforeInstallPromptEvent | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  // Boot check, SW registration, offline detection, install prompt
  useEffect(() => {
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

    const updateOnline = () => setIsOffline(!navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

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
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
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
    setExpandedDocId((prev) => prev || data.documents[0]?.id || null);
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

  const profileMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (activeProfileId !== "all" && doc.profileId !== activeProfileId) {
        return false;
      }
      if (activeCategory !== "all" && doc.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const profName = profileMap.get(doc.profileId)?.name || "";
      const hay = `${doc.title} ${doc.issuer} ${doc.holderName} ${doc.primaryNumber} ${doc.maskedNumber} ${profName} ${doc.fields
        .map((f) => f.value)
        .join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [documents, activeProfileId, activeCategory, searchQuery, profileMap]);

  async function handleCopyNumber(doc: VaultDocument) {
    try {
      await navigator.clipboard.writeText(doc.primaryNumber || doc.maskedNumber);
      notify(`Copied ${doc.title}`);
    } catch {
      notify("Copy failed");
    }
  }

  async function handleBringToTop(doc: VaultDocument) {
    if (!vaultKey) return;
    const reordered = [doc, ...documents.filter((d) => d.id !== doc.id)];
    setDocuments(reordered);
    setExpandedDocId(doc.id);
    await reorderDocuments(vaultKey, reordered);
    notify(`Pinned ${doc.title} to top`);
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

  async function handleShareQuickPack() {
    if (!vaultKey || filteredDocs.length === 0) return;
    const packDocs = filteredDocs.slice(0, 3);
    const entries = await Promise.all(
      packDocs.map(async (doc) => ({
        doc,
        frontBlob: doc.hasFrontImage
          ? await loadDocumentImage(vaultKey, doc.id, "front")
          : null,
        backBlob: doc.hasBackImage
          ? await loadDocumentImage(vaultKey, doc.id, "back")
          : null,
      }))
    );
    const pdf = await buildSafeSharePdf(entries, {
      maskSensitive: true,
      watermark: `DocVault KYC Pack • ${new Date().toLocaleDateString("en-IN")}`,
    });
    await shareOrDownloadFile(pdf, "DocVault_KYC_Pack.pdf", "DocVault KYC Pack");
    notify("Generated Safe PDF Pack");
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] flex items-center justify-center text-sm font-medium text-[#6B7482]">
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
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#0C1419] text-[#FFFFFF] text-xs font-semibold shadow-xl whitespace-nowrap">
            {toast}
          </div>
        )}
      </>
    );
  }

  const primaryProfile = profiles[0];
  const initials = (primaryProfile?.name || "DV")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="max-w-md mx-auto min-h-screen flex flex-col bg-[#FFFFFF] text-[#0C1419] border-x border-[#E6EAF2] relative shadow-sm">
      {/* Top Header */}
      <header className="px-5 pt-5 pb-3 space-y-3.5 bg-[#FFFFFF] sticky top-0 z-20">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#0C1419] text-[#FFFFFF] flex items-center justify-center font-semibold text-sm shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="text-base font-semibold leading-tight truncate">
                {primaryProfile?.name || "DocVault"}
              </div>
              <div className="text-xs text-[#6B7482] flex items-center gap-1.5 mt-0.5">
                <span
                  className={`w-2 h-2 rounded-full inline-block ${
                    isOffline ? "bg-[#F59E0B]" : "bg-[#92EC47]"
                  }`}
                />
                <span>
                  {isOffline
                    ? "Offline Mode • Scans still work"
                    : `${documents.length} encrypted docs • Local`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSpreadAll((v) => !v)}
              className="tap-press px-3 py-2 rounded-full bg-[#F3F5FA] text-[#0C1419] text-xs font-semibold hover:bg-[#E7EBF5]"
            >
              {spreadAll ? "Stack" : "Spread"}
            </button>
            <button
              type="button"
              onClick={() => {
                setVaultKey(null);
                setSelectedDoc(null);
              }}
              aria-label="Lock Vault"
              className="tap-press w-9 h-9 rounded-full bg-[#F3F5FA] text-[#0C1419] flex items-center justify-center hover:bg-[#E7EBF5]"
            >
              <Lock className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              aria-label="Scan Document"
              className="tap-press w-9 h-9 rounded-full bg-[#326AFD] text-[#FFFFFF] flex items-center justify-center shadow-sm"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Hero Title */}
        <div className="flex items-end justify-between gap-2">
          <h1 className="text-[30px] leading-[1.12] tracking-tight">
            <span className="font-light text-[#4B5563]">Your digital</span>
            <br />
            <span className="font-semibold text-[#0C1419]">ID wallet</span>
          </h1>
          <button
            type="button"
            onClick={() => setRevealAllNumbers((r) => !r)}
            className="text-sm font-semibold text-[#326AFD] pb-1"
          >
            {revealAllNumbers ? "Mask #" : "Show #"}
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#7D8796] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Passport, Aadhaar, PAN, KA01..."
            className="w-full pl-10 pr-16 py-3 rounded-full bg-[#F3F5FA] text-base text-[#0C1419] placeholder:text-[#7D8796] focus:outline-none focus:ring-2 focus:ring-[#326AFD]/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#326AFD]"
            >
              Clear
            </button>
          )}
        </div>

        {/* Family Profile Switcher */}
        <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveProfileId("all")}
            className={`px-3.5 py-1.5 rounded-full text-sm font-semibold ${
              activeProfileId === "all"
                ? "bg-[#326AFD] text-[#FFFFFF]"
                : "bg-[#F3F5FA] text-[#4B5563]"
            }`}
          >
            Everyone
          </button>
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActiveProfileId(p.id)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-semibold ${
                activeProfileId === p.id
                  ? "bg-[#326AFD] text-[#FFFFFF]"
                  : "bg-[#F3F5FA] text-[#4B5563]"
              }`}
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFamilyModalTab("family")}
            className="px-3.5 py-1.5 rounded-full text-sm font-semibold bg-[#F3F5FA] text-[#0C1419] flex items-center gap-1"
          >
            <Users className="w-3.5 h-3.5" /> + Family
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-0.5 no-scrollbar">
          {(
            [
              ["all", "All"],
              ["identity", "Identity"],
              ["vehicle", "Vehicle"],
              ["finance", "Cards"],
            ] as const
          ).map(([cat, label]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-4 py-2 rounded-full text-sm font-medium ${
                activeCategory === cat
                  ? "bg-[#0C1419] text-[#FFFFFF]"
                  : "bg-[#F3F5FA] text-[#0C1419]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-5 pt-2 pb-28 space-y-4">
        {/* Face ID / Fingerprint Quick Setup Banner */}
        {biometricSupported && !biometricEnabled && !dismissBioPrompt && (
          <div className="rounded-[20px] bg-[#F3F5FA] px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Fingerprint className="w-5 h-5 text-[#326AFD] shrink-0" />
              <span className="text-[#0C1419] text-sm font-medium">
                Enable Face ID / Fingerprint unlock?
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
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
                className="px-3.5 py-1.5 rounded-full bg-[#326AFD] text-[#FFFFFF] font-semibold"
              >
                Enable
              </button>
              <button
                type="button"
                onClick={() => setDismissBioPrompt(true)}
                className="px-2 py-1.5 text-[#6B7482] font-semibold"
              >
                Later
              </button>
            </div>
          </div>
        )}

        {/* PWA Install Tip (iOS & Android) */}
        {showInstallTip && (
          <div className="rounded-[20px] bg-[#F3F5FA] px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Smartphone className="w-4 h-4 text-[#326AFD] shrink-0" />
              <span className="text-[#0C1419]">
                {showInstallTip === "ios"
                  ? 'iPhone tip: Tap Share → "Add to Home Screen" for permanent offline storage.'
                  : "Install DocVault to your home screen for offline scanning."}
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
                className="px-3 py-1 rounded-full bg-[#326AFD] text-[#FFFFFF] font-semibold shrink-0"
              >
                Install
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowInstallTip(null)}
                className="text-[#6B7482] font-semibold shrink-0"
              >
                Hide
              </button>
            )}
          </div>
        )}

        {/* Realistic Stackable Cards */}
        {filteredDocs.length > 0 ? (
          <div className="relative">
            {filteredDocs.map((doc, idx) => {
              const isOpen = spreadAll || expandedDocId === doc.id;
              const prevDoc = idx > 0 ? filteredDocs[idx - 1] : null;
              const prevOpen =
                prevDoc && (spreadAll || expandedDocId === prevDoc.id);
              const spacing =
                idx === 0 ? "" : spreadAll || prevOpen ? "mt-3" : "-mt-9";

              return (
                <div
                  key={doc.id}
                  style={{ zIndex: idx + 1 }}
                  className={`relative rounded-[24px] shadow-[0_-6px_20px_rgba(12,20,25,0.10)] ${spacing}`}
                >
                  <CardVisual
                    doc={doc}
                    profileName={profileMap.get(doc.profileId)?.name}
                    isOpen={isOpen}
                    revealNumber={revealAllNumbers}
                    onToggle={() => {
                      if (spreadAll) {
                        setSelectedDoc(doc);
                      } else {
                        setExpandedDocId(
                          expandedDocId === doc.id ? null : doc.id
                        );
                      }
                    }}
                    onCopy={() => handleCopyNumber(doc)}
                    onDetails={() => setSelectedDoc(doc)}
                    onBringToTop={() => handleBringToTop(doc)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[24px] bg-[#F3F5FA] p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-[#326AFD] text-[#FFFFFF] flex items-center justify-center mx-auto">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">
                {documents.length === 0
                  ? "Your encrypted vault is empty"
                  : "No matching documents"}
              </h2>
              <p className="text-xs text-[#6B7482] mt-1">
                {documents.length === 0
                  ? "Scan a Passport, Aadhaar, PAN, DL, RC, or import a family .docvault file."
                  : "Clear your search or switch profile filters."}
              </p>
            </div>
            {documents.length === 0 && (
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="tap-press w-full py-2.5 rounded-full bg-[#326AFD] text-[#FFFFFF] text-xs font-semibold"
                >
                  + Scan First Document
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleCards}
                    className="tap-press py-2.5 rounded-full bg-[#FFFFFF] text-[#0C1419] text-xs font-semibold"
                  >
                    Load Sample Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setFamilyModalTab("family")}
                    className="tap-press py-2.5 rounded-full bg-[#0C1419] text-[#FFFFFF] text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5" /> Import .docvault
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Bottom Quick Safe KYC Pack */}
        {filteredDocs.length > 0 && (
          <section className="rounded-[24px] bg-[#F3F5FA] p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#326AFD]" />
                <span className="text-xs font-semibold">
                  1-Tap Watermarked KYC Pack
                </span>
              </div>
              <p className="text-xs text-[#6B7482] mt-0.5 truncate">
                Combines top {Math.min(3, filteredDocs.length)} docs into 1 masked PDF
              </p>
            </div>
            <button
              type="button"
              onClick={handleShareQuickPack}
              className="tap-press px-3.5 py-2 rounded-full bg-[#0C1419] text-[#FFFFFF] text-xs font-semibold shrink-0"
            >
              Share PDF
            </button>
          </section>
        )}
      </main>

      {/* Floating Midnight Navy Pill Bottom Nav */}
      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[408px] z-30">
        <nav className="rounded-full bg-[#0C1419] p-1.5 flex items-center justify-between shadow-xl">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex-1 py-2.5 rounded-full bg-[#FFFFFF] text-[#0C1419] text-sm font-semibold"
          >
            Wallet
          </button>
          <button
            type="button"
            onClick={() => searchInputRef.current?.focus()}
            className="flex-1 py-2.5 rounded-full text-[#FFFFFF]/80 text-sm font-medium hover:text-[#FFFFFF]"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => setFamilyModalTab("family")}
            className="flex-1 py-2.5 rounded-full text-[#FFFFFF]/80 text-sm font-medium hover:text-[#FFFFFF]"
          >
            Family
          </button>
          <button
            type="button"
            onClick={() => setFamilyModalTab("drive")}
            className="flex-1 py-2.5 rounded-full text-[#FFFFFF]/80 text-sm font-medium hover:text-[#FFFFFF]"
          >
            Drive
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
            setExpandedDocId(doc.id);
            notify(`Saved ${doc.title} locally`);
          }}
        />
      )}

      {/* Document Detail & Safe Share Modal */}
      {selectedDoc && (
        <DocumentDetailModal
          doc={selectedDoc}
          profileName={profileMap.get(selectedDoc.profileId)?.name}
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

      {/* Family Profiles + .docvault Transfer + Google Drive Modal */}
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
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#0C1419] text-[#FFFFFF] text-xs font-semibold shadow-xl whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
