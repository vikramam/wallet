"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CertificateUploadModal,
  type CertificateUploadPrefill,
} from "@/components/CertificateUploadModal";
import { OverviewBriefingOverlay } from "@/components/OverviewBriefingOverlay";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import {
  downloadNativeDriveBackup,
  getNativeDriveStatus,
  signInNativeDrive,
  uploadNativeDriveBackup,
} from "@/lib/native-drive";
import {
  DocVaultNative,
  applyStoredScreenPrivacy,
  hideNativeSplash,
  isNativeAndroid,
  syncExpiryNotifications,
  syncNativeStatusBar,
} from "@/lib/docvault-native";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  Home,
  Lock,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  User,
  X,
} from "lucide-react";
import type {
  DocType,
  FamilyProfile,
  ProfileRelation,
  VaultDocument,
} from "@/types/vault";
import {
  DRIVE_ENVELOPE_PASSPHRASE,
  deleteDocument,
  deleteProfile,
  disableBiometricUnlock,
  enableBiometricUnlock,
  exportEncryptedBundle,
  findLinkedRcForInsurance,
  findLinkedRcForPuc,
  hasBiometricUnlock,
  importEncryptedBundle,
  initializeVault,
  isVaultInitialized,
  loadDocumentImage,
  loadVaultData,
  previewEncryptedBundle,
  restoreVaultFromDriveEnvelope,
  saveDocument,
  saveProfile,
  unlockVault,
  unlockVaultWithBiometrics,
} from "@/lib/vault-db";
import { isWebAuthnSupported } from "@/lib/biometrics";
import { parseExpiryDate } from "@/lib/expiry-date";
import { SpatialCardStack } from "@/components/SpatialCardStack";
import { VaultCategoriesView } from "@/components/VaultCategoriesView";
import { LockGate } from "@/components/LockGate";
import { ScannerModal } from "@/components/ScannerModal";
import { DocumentDetailModal } from "@/components/DocumentDetailModal";
import { ProfileView } from "@/components/ProfileView";
import { SettingsView } from "@/components/SettingsView";
import { SpotlightTour, TOUR_SEEN_KEY } from "@/components/SpotlightTour";
import {
  WHATS_NEW_SEEN_KEY,
  WHATS_NEW_VERSION,
  WhatsNewSheet,
} from "@/components/WhatsNewSheet";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type HomeCategoryId =
  | "identity"
  | "vehicle"
  | "cards"
  | "bank";

const HOME_CATEGORIES: Array<{
  id: HomeCategoryId;
  label: string;
  dot: string;
  matchTypes?: DocType[];
}> = [
  {
    id: "identity",
    label: "Identity",
    dot: "#2563EB",
    matchTypes: ["aadhaar", "pan", "passport", "other"],
  },
  { id: "vehicle", label: "Vehicle", dot: "#059669", matchTypes: ["dl", "rc", "insurance"] },
  { id: "cards", label: "Cards", dot: "#7C3AED", matchTypes: ["card"] },
  { id: "bank", label: "Bank", dot: "#0891B2", matchTypes: ["bank"] },
];

export function VaultApp() {
  const [booting, setBooting] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [bioPromptOpen, setBioPromptOpen] = useState(false);
  const [bioPromptBusy, setBioPromptBusy] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [sharedImportBytes, setSharedImportBytes] = useState<Uint8Array | null>(null);
  const [sharedImportName, setSharedImportName] = useState("");
  const [sharedImportPass, setSharedImportPass] = useState("");
  const [sharedImportErr, setSharedImportErr] = useState("");
  const [sharedImportBusy, setSharedImportBusy] = useState(false);
  const [sharedImportMode, setSharedImportMode] = useState<"merge" | "replace">("merge");
  const [sharedImportPreview, setSharedImportPreview] = useState<Awaited<
    ReturnType<typeof previewEncryptedBundle>
  > | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(5);
  const [activeTab, setActiveTab] = useState<
    "home" | "vault" | "profile" | "settings"
  >("home");
  const [overviewOpen, setOverviewOpen] = useState(true);
  const [activeCategory, setActiveCategory] = useState<HomeCategoryId>("identity");
  const [isDropped, setIsDropped] = useState(false);
  const [revealIds, setRevealIds] = useState(false);

  const [profiles, setProfiles] = useState<FamilyProfile[]>([]);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>("all");
  const [homeSearchOpen, setHomeSearchOpen] = useState(false);
  const [homeSearchQuery, setHomeSearchQuery] = useState("");
  const homeSearchInputRef = useRef<HTMLInputElement | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [certModalOpen, setCertModalOpen] = useState(false);
  const [pendingEducationOpen, setPendingEducationOpen] = useState(false);
  const [certPrefill, setCertPrefill] =
    useState<CertificateUploadPrefill | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<VaultDocument | null>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [pendingSharedScanFile, setPendingSharedScanFile] = useState<File | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [showInstallTip, setShowInstallTip] = useState<"ios" | "android" | null>(
    null
  );

  const deferredInstallRef = useRef<BeforeInstallPromptEvent | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vaultBackHandlerRef = useRef<(() => boolean) | null>(null);
  const ignoringPopRef = useRef(false);
  const deckSectionRef = useRef<HTMLElement | null>(null);
  const prevCatIdxRef = useRef<number>(0);

  useEffect(() => {
    const nextIdx = HOME_CATEGORIES.findIndex((c) => c.id === activeCategory);
    const dirClass =
      nextIdx >= prevCatIdxRef.current
        ? "vault-deck-glide-r"
        : "vault-deck-glide-l";
    prevCatIdxRef.current = nextIdx >= 0 ? nextIdx : 0;
    const el = deckSectionRef.current;
    if (!el) return;
    el.classList.remove("vault-deck-glide-r", "vault-deck-glide-l");
    void el.offsetWidth;
    el.classList.add(dirClass);
  }, [activeCategory, activeProfileId]);
  const backStateRef = useRef({
    selectedDoc: null as VaultDocument | null,
    scannerOpen: false,
    activeTab: "home" as "home" | "vault" | "profile" | "settings",
  });
  backStateRef.current = { selectedDoc, scannerOpen, activeTab };

  const registerVaultBackHandler = useCallback(
    (fn: (() => boolean) | null) => {
      vaultBackHandlerRef.current = fn;
    },
    []
  );

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("docvault-theme");
    if (savedTheme === "dark" || savedTheme === "light") {
      setTheme(savedTheme);
    } else if (
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    ) {
      setTheme("dark");
    }

    setBiometricSupported(isWebAuthnSupported());
    void hideNativeSplash();
    void applyStoredScreenPrivacy();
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

    const fadeTimer = setTimeout(() => setSplashFading(true), 920);
    const hideTimer = setTimeout(() => setShowSplash(false), 1240);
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
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const autoSyncBusyRef = useRef(false);
  const [tourOpen, setTourOpen] = useState(false);

  // Show first-time 5-step Spotlight Tour once after unlocking, or when replayed from Settings
  useEffect(() => {
    if (!vaultKey) return;
    if (localStorage.getItem(TOUR_SEEN_KEY) !== "true") {
      const t = setTimeout(() => {
        setActiveTab("home");
        setTourOpen(true);
      }, 450);
      return () => clearTimeout(t);
    }
    if (localStorage.getItem(WHATS_NEW_SEEN_KEY) !== WHATS_NEW_VERSION) {
      setWhatsNewOpen(true);
    }
  }, [vaultKey]);

  useEffect(() => {
    if (!vaultKey) {
      setOverviewOpen(true);
    }
  }, [vaultKey]);

  useEffect(() => {
    const onReplay = () => {
      setOverviewOpen(false);
      setActiveTab("home");
      setTimeout(() => setTourOpen(true), 120);
    };
    window.addEventListener("docvault-replay-tour", onReplay);
    return () => window.removeEventListener("docvault-replay-tour", onReplay);
  }, []);

  // Background Auto-Sync to Google Drive when enabled
  useEffect(() => {
    if (!vaultKey || documents.length === 0) return;

    const rev = `${profiles
      .map((p) => `${p.id}:${p.name}:${p.relation}`)
      .join("|")}::${documents
      .map((d) => `${d.id}:${d.profileId}:${d.updatedAt}`)
      .join("|")}`;

    const runAutoSync = async () => {
      if (autoSyncBusyRef.current) return;
      if (localStorage.getItem("docvault-drive-autosync") !== "true") return;
      if (localStorage.getItem("docvault-drive-last-rev") === rev) return;
      autoSyncBusyRef.current = true;
      try {
        const status = await getNativeDriveStatus();
        if (!status.configured || !status.signedIn) return;
        const bytes = await exportEncryptedBundle(
          vaultKey,
          DRIVE_ENVELOPE_PASSPHRASE,
          { kind: "full_backup" }
        );
        const blob = new Blob([bytes.buffer as ArrayBuffer], {
          type: "application/octet-stream",
        });
        await uploadNativeDriveBackup(blob);
        localStorage.setItem("docvault-drive-last-rev", rev);
      } catch {
        // Silent background retry on next change/launch
      } finally {
        autoSyncBusyRef.current = false;
      }
    };

    const timer = setTimeout(() => {
      void runAutoSync();
    }, 2500);

    const onToggle = () => {
      void runAutoSync();
    };
    window.addEventListener("docvault-autosync-changed", onToggle);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("docvault-autosync-changed", onToggle);
    };
  }, [vaultKey, documents, profiles]);

  // Handle Android hardware/gesture Back button inside SPA/TWA instead of exiting immediately
  useEffect(() => {
    const onPopState = () => {
      if (ignoringPopRef.current) {
        ignoringPopRef.current = false;
        return;
      }
      const { selectedDoc: doc, scannerOpen: scan, activeTab: tab } =
        backStateRef.current;
      if (doc) {
        setSelectedDoc(null);
        return;
      }
      if (scan) {
        setScannerOpen(false);
        return;
      }
      if (tab === "vault" && vaultBackHandlerRef.current?.()) {
        window.history.pushState({ docvaultGuard: true }, "");
        return;
      }
      if (tab !== "home") {
        setActiveTab("home");
      }
    };

    window.addEventListener("popstate", onPopState);
    let nativeBackHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener("backButton", () => {
        const { selectedDoc: doc, scannerOpen: scan, activeTab: tab } =
          backStateRef.current;
        if (doc) {
          setSelectedDoc(null);
          return;
        }
        if (scan) {
          setScannerOpen(false);
          return;
        }
        if (tab === "vault" && vaultBackHandlerRef.current?.()) {
          return;
        }
        if (tab !== "home") {
          setActiveTab("home");
          return;
        }
        void CapApp.minimizeApp();
      }).then((h) => {
        nativeBackHandle = h;
      });
    }
    return () => {
      window.removeEventListener("popstate", onPopState);
      void nativeBackHandle?.remove();
    };
  }, []);

  const hasBackableState = Boolean(
    selectedDoc || scannerOpen || activeTab !== "home"
  );

  useEffect(() => {
    if (hasBackableState) {
      if (!window.history.state?.docvaultGuard) {
        window.history.pushState({ docvaultGuard: true }, "");
      }
    } else if (window.history.state?.docvaultGuard) {
      ignoringPopRef.current = true;
      window.history.back();
    }
  }, [hasBackableState, selectedDoc, scannerOpen, activeTab]);

  // Pick up incoming PDF/image shared from WhatsApp, Gmail, or Files on Android
  useEffect(() => {
    if (!vaultKey || !isNativeAndroid()) return;
    let active = true;

    const checkSharedFile = async () => {
      try {
        const res = await DocVaultNative.getPendingSharedFile();
        if (!active || !res?.base64) return;
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const mime = res.mimeType || "application/pdf";
        const name =
          res.fileName ||
          (mime.includes("pdf") ? "shared-policy.pdf" : "shared-document.jpg");
        const isDocvaultFile =
          name.toLowerCase().endsWith(".docvault") ||
          mime === "application/octet-stream" ||
          mime === "application/vnd.docvault";
        if (isDocvaultFile) {
          setSharedImportBytes(bytes);
          setSharedImportName(name);
          setSharedImportPass("");
          setSharedImportErr("");
          setSharedImportMode("merge");
          setSharedImportPreview(null);
          return;
        }
        const file = new File([bytes], name, { type: mime });
        setPendingSharedScanFile(file);
        setScannerOpen(true);
      } catch {
        // Ignore when no shared file is pending
      }
    };

    void checkSharedFile();
    const subPromise = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void checkSharedFile();
    });
    return () => {
      active = false;
      void subPromise.then((h) => h.remove());
    };
  }, [vaultKey]);

  // Keep root HTML, body, color-scheme, and iOS/Android <meta name="theme-color"> synced with active theme
  useEffect(() => {
    const canvasColor = theme === "dark" ? "#0B0D12" : "#F8F9FB";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    void syncNativeStatusBar(theme);
    document.documentElement.style.backgroundColor = canvasColor;
    document.body.style.backgroundColor = canvasColor;

    const existingMetas = Array.from(
      document.querySelectorAll('meta[name="theme-color"]')
    );
    if (existingMetas.length === 0) {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = canvasColor;
      document.head.appendChild(meta);
    } else {
      existingMetas.forEach((meta, idx) => {
        if (idx === 0) {
          meta.setAttribute("content", canvasColor);
          meta.removeAttribute("media");
        } else {
          meta.remove();
        }
      });
    }
  }, [theme]);

  useEffect(() => {
    if (vaultKey && pendingImportFile) {
      setActiveTab("profile");
    }
  }, [vaultKey, pendingImportFile]);

  // Auto-lock after configured minutes of inactivity
  useEffect(() => {
    if (!vaultKey) return;
    const ms = autoLockMinutes * 60 * 1000;
    let timer = setTimeout(() => {
      setVaultKey(null);
      setSelectedDoc(null);
      setScannerOpen(false);
      notify("Vault auto-locked for safety");
    }, ms);

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setVaultKey(null);
        setSelectedDoc(null);
        setScannerOpen(false);
      }, ms);
    };

    window.addEventListener("pointerdown", resetTimer);
    window.addEventListener("keydown", resetTimer);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", resetTimer);
      window.removeEventListener("keydown", resetTimer);
    };
  }, [vaultKey, autoLockMinutes, notify]);

  const handleShortcutIfAny = useCallback(
    async (docsList: VaultDocument[]) => {
      if (!isNativeAndroid()) return;
      try {
        const res = await DocVaultNative.getPendingShortcut();
        const action = res?.action;
        if (!action) return;
        if (action === "scan") {
          setActiveTab("home");
          setScannerOpen(true);
        } else if (action === "aadhaar") {
          setActiveTab("home");
          setActiveCategory("identity");
          const aadhaarDoc = docsList.find((d) => d.type === "aadhaar");
          if (aadhaarDoc) setSelectedDoc(aadhaarDoc);
        } else if (action === "dl") {
          setActiveTab("home");
          setActiveCategory("vehicle");
          const dlDoc = docsList.find((d) => d.type === "dl");
          if (dlDoc) setSelectedDoc(dlDoc);
        }
      } catch {
        // Ignore shortcut lookup failures
      }
    },
    []
  );

  const refreshVault = useCallback(async (key: CryptoKey) => {
    const data = await loadVaultData(key);
    setProfiles(data.profiles);
    setDocuments(data.documents);
    void syncExpiryNotifications(data.documents);
    void handleShortcutIfAny(data.documents);
  }, [handleShortcutIfAny]);

  async function handleCreateVault(passphrase: string, ownerName: string) {
    const key = await initializeVault(passphrase, ownerName);
    try {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION);
    } catch {}
    setInitialized(true);
    setVaultKey(key);
    await refreshVault(key);
    notify("Encrypted local vault created");
    if (biometricSupported) {
      setBioPromptOpen(true);
    }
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
    const status = await getNativeDriveStatus();
    if (!status.configured) {
      notify("Add NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.local first");
      return;
    }
    if (!status.signedIn) {
      try {
        await signInNativeDrive();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Google Sign-In failed");
      }
      return;
    }
    if (!status.backup) {
      notify("No Google Drive backup found yet");
      return;
    }
    try {
      const bytes = await downloadNativeDriveBackup();
      let restored;
      try {
        restored = await restoreVaultFromDriveEnvelope(
          bytes,
          DRIVE_ENVELOPE_PASSPHRASE
        );
      } catch {
        const pass = window.prompt(
          "This older backup was encrypted with a PIN. Enter your previous backup PIN:"
        );
        if (!pass) return;
        restored = await restoreVaultFromDriveEnvelope(bytes, pass);
      }
      setInitialized(true);
      setVaultKey(restored.key);
      await refreshVault(restored.key);
      notify(`Restored ${restored.importedDocs} documents from Google Drive`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to restore backup");
    }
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

  const overviewAlertStatus = useMemo<"expired" | "expiring" | "healthy">(() => {
    const now = Date.now();
    const soon30Ms = now + 30 * 24 * 60 * 60 * 1000;
    let hasExpiring = false;
    for (const d of documents) {
      if (d.category === "certificate" || d.category === "education") continue;
      if (!d.expiryDate) continue;
      const exp = parseExpiryDate(d.expiryDate);
      if (!exp) continue;
      const ts = exp.getTime();
      if (ts < now) return "expired";
      if (ts <= soon30Ms) hasExpiring = true;
    }
    return hasExpiring ? "expiring" : "healthy";
  }, [documents]);

  // Pick a document for the proactive renewal alert pill (prioritize <=30 days expiring docs / policies)
  const alertDoc = useMemo(() => {
    const now = Date.now();
    const soon30Ms = now + 30 * 24 * 60 * 60 * 1000;
    const soon60Ms = now + 60 * 24 * 60 * 60 * 1000;
    const eligible = documents.filter(
      (d) => d.category !== "certificate" && d.category !== "education"
    );
    const within30 = eligible.find((d) => {
      const exp = parseExpiryDate(d.expiryDate);
      return exp !== null && exp.getTime() >= now && exp.getTime() <= soon30Ms;
    });
    if (within30) return within30;
    return (
      eligible.find((d) => /due|exp/i.test(d.statusLabel)) ||
      eligible.find((d) => {
        if (!d.expiryDate) return false;
        const exp = parseExpiryDate(d.expiryDate);
        return exp !== null && exp.getTime() <= soon60Ms;
      }) ||
      null
    );
  }, [documents]);

  const homeDocs = useMemo(() => {
    const q = homeSearchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (d.category === "certificate" || d.category === "education") {
        return false;
      }
      // Hide Insurance & PUC cards from the Home stack when already linked to an RC (unless searching)
      if (!q) {
        if (d.type === "insurance" && findLinkedRcForInsurance(d, documents)) {
          return false;
        }
        if (findLinkedRcForPuc(d, documents)) {
          return false;
        }
      }
      const cat = HOME_CATEGORIES.find((c) => c.id === activeCategory);
      if (cat?.matchTypes) {
        if (cat.id === "vehicle" && d.category === "vehicle") {
          // Include vehicle-category docs (e.g. PUC) under Vehicle
        } else if (cat.id === "identity" && d.category === "vehicle") {
          return false;
        } else if (!cat.matchTypes.includes(d.type)) {
          return false;
        }
      }
      if (activeProfileId !== "all" && d.profileId !== activeProfileId) {
        return false;
      }
      if (q) {
        const ownerName = profileMap.get(d.profileId)?.name || "";
        const fieldText = d.fields.map((f) => f.value).join(" ");
        const haystack = [
          d.title,
          d.type,
          d.primaryNumber,
          d.maskedNumber,
          d.holderName,
          d.issuer,
          d.badge,
          ownerName,
          fieldText,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [documents, activeCategory, activeProfileId, homeSearchQuery, profileMap]);

  const primaryOwnerName = useMemo(() => {
    const owner = profiles.find((p) => p.relation === "Self") || profiles[0];
    const name = owner?.name?.trim();
    if (!name || name.toLowerCase() === "me") return "me";
    return name;
  }, [profiles]);

  const splashOverlay = showSplash ? (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center transition-opacity duration-300 ${
        splashFading ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      <div className="splash-wordmark text-[46px] font-extrabold tracking-[-0.045em] leading-none flex items-baseline">
        <span>DocVault</span>
        <span className="splash-dot">.</span>
      </div>
      <div
        className="splash-tag mt-3 text-[11px] font-semibold tracking-[0.12em] uppercase"
        style={{ color: "var(--text-secondary)" }}
      >
        Encrypted • On-Device
      </div>
      <div
        className="splash-foot absolute bottom-[max(1.75rem,env(safe-area-inset-bottom))] text-[10px] font-semibold tracking-[0.08em] uppercase opacity-55"
        style={{ color: "var(--text-secondary)" }}
      >
        AES-256-GCM Local Vault
      </div>
    </div>
  ) : null;

  if (booting) {
    return splashOverlay;
  }

  if (!vaultKey) {
    return (
      <>
        {splashOverlay}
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
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full bg-[#0F1115] text-[#FFFFFF] text-xs font-semibold shadow-xl whitespace-nowrap">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      data-theme={theme}
      className="theme-shell max-w-md mx-auto min-h-screen flex flex-col relative overflow-x-clip transition-colors duration-300"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
        borderLeft: "1px solid var(--border-subtle)",
        borderRight: "1px solid var(--border-subtle)",
      }}
    >
      {/* STICKY TOP SECTION: me. + Headline + Action Capsule (+ Minimal Category Tabs on Home) */}
      <header
        className="sticky top-0 z-20 px-5 pt-[max(0.75rem,env(safe-area-inset-top))] transition-colors duration-300"
        style={{ backgroundColor: "var(--bg-canvas)" }}
      >
        <div className="flex items-end justify-between gap-2 pb-2.5">
          <div className="min-w-0 flex-1 overflow-hidden">
            <div
              className="text-sm font-extrabold tracking-tight leading-none mb-1.5 select-none truncate"
              style={{ color: "var(--text-primary)" }}
            >
              {primaryOwnerName}
              <span className="opacity-60">.</span>
            </div>
            {activeTab === "home" ? (
              <h1
                data-tour="home-switcher"
                className="text-[22px] min-[390px]:text-[26px] leading-[1.08] tracking-[-0.02em] flex items-baseline gap-1.5 whitespace-nowrap truncate"
              >
                <span
                  className="font-light"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Digital{" "}
                </span>
                <span
                  className="font-bold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Wallet
                </span>
                <span
                  className="text-xs font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {documents.length}
                </span>
              </h1>
            ) : activeTab === "vault" ? (
              <h1 className="text-[22px] min-[390px]:text-[26px] leading-[1.08] tracking-[-0.02em] whitespace-nowrap truncate">
                <span
                  className="font-light"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Your{" "}
                </span>
                <span
                  className="font-bold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Vault
                </span>
              </h1>
            ) : activeTab === "profile" ? (
              <h1 className="text-[22px] min-[390px]:text-[26px] leading-[1.08] tracking-[-0.02em] whitespace-nowrap truncate">
                <span
                  className="font-light"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Family &amp;{" "}
                </span>
                <span
                  className="font-bold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Profile
                </span>
              </h1>
            ) : (
              <h1 className="text-[22px] min-[390px]:text-[26px] leading-[1.08] tracking-[-0.02em] whitespace-nowrap truncate">
                <span
                  className="font-light"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Wallet{" "}
                </span>
                <span
                  className="font-bold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Settings
                </span>
              </h1>
            )}
          </div>

          {/* Cleaner Top Utility Capsule */}
          {activeTab === "home" ? (
            <div
              data-tour="capsule"
              className="inline-flex items-center p-1 rounded-full gap-0.5 mb-0.5 shrink-0"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <button
                type="button"
                onClick={() => setOverviewOpen(true)}
                aria-label="Open Vault Briefing"
                title={
                  overviewAlertStatus === "expired"
                    ? "Expired documents — Open Vault Briefing"
                    : overviewAlertStatus === "expiring"
                      ? "Expiring soon — Open Vault Briefing"
                      : "Vault healthy — Open Vault Briefing"
                }
                className="tap-press relative w-7 h-7 min-[390px]:w-8 min-[390px]:h-8 rounded-full flex items-center justify-center transition"
                style={{
                  backgroundColor:
                    overviewAlertStatus === "expired"
                      ? "rgba(239, 68, 68, 0.16)"
                      : overviewAlertStatus === "expiring"
                        ? "rgba(245, 158, 11, 0.16)"
                        : "rgba(16, 185, 129, 0.16)",
                  color:
                    overviewAlertStatus === "expired"
                      ? "#EF4444"
                      : overviewAlertStatus === "expiring"
                        ? "#F59E0B"
                        : "#10B981",
                }}
              >
                {overviewAlertStatus === "healthy" ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4" />
                    <span
                      className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                      style={{
                        backgroundColor:
                          overviewAlertStatus === "expired"
                            ? "#EF4444"
                            : "#F59E0B",
                      }}
                    />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsDropped((d) => !d)}
                aria-label={isDropped ? "Collapse stack" : "Drop all cards"}
                title={isDropped ? "Collapse stack" : "Drop all cards"}
                className="tap-press w-7 h-7 min-[390px]:w-8 min-[390px]:h-8 rounded-full flex items-center justify-center transition"
                style={
                  isDropped
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }
                    : {
                        color: "var(--text-primary)",
                      }
                }
              >
                {isDropped ? (
                  <ChevronsDownUp className="w-4 h-4" />
                ) : (
                  <ChevronsUpDown className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setRevealIds((r) => !r)}
                aria-label={revealIds ? "Hide ID numbers" : "Show all ID numbers"}
                title={revealIds ? "Hide ID numbers" : "Show all ID numbers"}
                className="tap-press w-7 h-7 min-[390px]:w-8 min-[390px]:h-8 rounded-full flex items-center justify-center transition"
                style={
                  revealIds
                    ? {
                        backgroundColor: "var(--accent-fab-bg)",
                        color: "var(--accent-fab-icon)",
                      }
                    : {
                        color: "var(--text-primary)",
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
                onClick={() => {
                  setVaultKey(null);
                  setSelectedDoc(null);
                  setRevealIds(false);
                }}
                aria-label="Lock Vault"
                title="Lock Wallet"
                className="tap-press w-7 h-7 min-[390px]:w-8 min-[390px]:h-8 rounded-full flex items-center justify-center transition"
                style={{ color: "var(--text-primary)" }}
              >
                <Lock className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 mb-0.5 shrink-0">
              {activeTab === "vault" && (
                <button
                  type="button"
                  onClick={() => setRevealIds((r) => !r)}
                  aria-label={
                    revealIds ? "Hide ID numbers" : "Show all ID numbers"
                  }
                  title={revealIds ? "Hide ID numbers" : "Show all ID numbers"}
                  className="tap-press w-8 h-8 rounded-full flex items-center justify-center transition"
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
              )}

              <button
                type="button"
                onClick={() => {
                  setVaultKey(null);
                  setSelectedDoc(null);
                  setRevealIds(false);
                }}
                aria-label="Lock Vault"
                className="tap-press px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock</span>
              </button>
            </div>
          )}
        </div>

        {/* Minimal Tabs Category Strip (pinned at bottom of sticky header) */}
        {activeTab === "home" && (
          <nav
            aria-label="Document categories"
            className="flex items-center gap-5 overflow-x-auto no-scrollbar pb-2"
            style={{ borderBottom: "1px solid var(--border-subtle)" }}
          >
            {HOME_CATEGORIES.map((cat) => {
              const on = activeCategory === cat.id;
              const barColor = cat.dot;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className="relative py-1 text-sm whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
                  style={{
                    color: on ? "var(--text-primary)" : "var(--text-secondary)",
                    fontWeight: on ? 700 : 500,
                  }}
                >
                  {on && (
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: cat.dot }}
                    />
                  )}
                  <span>{cat.label}</span>
                  {on && (
                    <span
                      className="absolute -bottom-[9px] left-0 right-0 h-[2.5px] rounded-full"
                      style={{ backgroundColor: barColor }}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Option B Member Chips + Inline Search Pill (Design 3) */}
        {activeTab === "home" && (
          <div className="pt-2.5 pb-1">
            {homeSearchOpen ? (
              <div
                className="flex items-center gap-2 px-3 py-2 rounded-full"
                style={{
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <Search
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: "var(--text-secondary)" }}
                />
                <input
                  ref={homeSearchInputRef}
                  type="text"
                  value={homeSearchQuery}
                  onChange={(e) => setHomeSearchQuery(e.target.value)}
                  placeholder="Search name, ID type, number..."
                  className="w-full bg-transparent text-xs font-medium focus:outline-none"
                  style={{ color: "var(--text-primary)" }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => {
                    setHomeSearchQuery("");
                    setHomeSearchOpen(false);
                  }}
                  aria-label="Close search"
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: "var(--bg-sheet)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setHomeSearchOpen(true);
                    setTimeout(() => homeSearchInputRef.current?.focus(), 20);
                  }}
                  aria-label="Search documents"
                  title="Search documents"
                  className="tap-press w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <Search className="w-3.5 h-3.5" />
                </button>

                {profiles.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveProfileId("all")}
                      className="tap-press px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition"
                      style={
                        activeProfileId === "all"
                          ? {
                              backgroundColor: "var(--accent-fab-bg)",
                              color: "var(--accent-fab-icon)",
                              border: "1px solid transparent",
                            }
                          : {
                              backgroundColor: "var(--bg-card)",
                              color: "var(--text-secondary)",
                              border: "1px solid var(--border-subtle)",
                            }
                      }
                    >
                      All
                    </button>
                    {profiles.map((p) => {
                      const active = activeProfileId === p.id;
                      const initial = (p.name?.trim()[0] || "?").toUpperCase();
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActiveProfileId(p.id)}
                          className="tap-press inline-flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition"
                          style={
                            active
                              ? {
                                  backgroundColor: "var(--accent-fab-bg)",
                                  color: "var(--accent-fab-icon)",
                                  border: "1px solid transparent",
                                }
                              : {
                                  backgroundColor: "var(--bg-card)",
                                  color: "var(--text-secondary)",
                                  border: "1px solid var(--border-subtle)",
                                }
                          }
                        >
                          <span
                            className="w-4.5 h-4.5 rounded-full inline-flex items-center justify-center text-[9px] font-bold"
                            style={{
                              backgroundColor: active
                                ? "rgba(255,255,255,0.22)"
                                : "var(--bg-sheet)",
                              color: active
                                ? "var(--accent-fab-icon)"
                                : "var(--text-primary)",
                            }}
                          >
                            {initial}
                          </span>
                          <span>{p.name}</span>
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      <div key={activeTab} className="page-enter flex-1 flex flex-col">
      {/* SCREEN 1: HOME (Spatial Wallet Stack pinned cleanly below sticky header) */}
      {activeTab === "home" ? (
        <main className="vault-hero-in flex-1 flex flex-col px-5 pt-3.5 pb-28 space-y-4">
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

          {/* Centerpiece: 3D Spatial Card Stack */}
          {homeDocs.length > 0 ? (
            <section ref={deckSectionRef}>
              <SpatialCardStack
                documents={homeDocs}
                allDocuments={documents}
                profiles={profiles}
                revealIds={revealIds}
                dropped={isDropped}
                onOpenDoc={(doc) => setSelectedDoc(doc)}
              />
            </section>
          ) : documents.length > 0 ? (
            <section
              className="rounded-[24px] p-5 text-center space-y-3"
              style={{ backgroundColor: "var(--bg-card)" }}
            >
              <p className="text-sm font-semibold">
                No {HOME_CATEGORIES.find((c) => c.id === activeCategory)?.label} IDs yet
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="tap-press px-4 py-2 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--accent-fab-bg)",
                    color: "var(--accent-fab-icon)",
                  }}
                >
                  + Scan Document
                </button>
              </div>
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
                <button
                  type="button"
                  onClick={() => setActiveTab("profile")}
                  className="tap-press w-full py-2.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1"
                  style={{
                    backgroundColor: "var(--bg-thumb)",
                    color: "var(--text-primary)",
                  }}
                >
                  <Upload className="w-3.5 h-3.5" /> Import File
                </button>
              </div>
            </section>
          )}

          {/* Biometric quick setup pill or encryption status pill */}
          <div className="flex justify-center">
            {biometricSupported && !biometricEnabled ? (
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
      ) : activeTab === "vault" ? (
        /* SCREEN 2: VAULT (Categories Collection Carousel) */
        <VaultCategoriesView
          vaultKey={vaultKey}
          documents={documents}
          profiles={profiles}
          activeProfileId={activeProfileId}
          revealIds={revealIds}
          onSelectProfile={setActiveProfileId}
          onOpenDoc={(doc) => setSelectedDoc(doc)}
          onOpenFamilyManager={() => setActiveTab("profile")}
          onOpenScanner={() => setScannerOpen(true)}
          onOpenCertUpload={(prefill) => {
            setCertPrefill(prefill || null);
            setCertModalOpen(true);
          }}
          onNotify={notify}
          onRegisterBackHandler={registerVaultBackHandler}
          initialOpenEducation={pendingEducationOpen}
          onEducationOpened={() => setPendingEducationOpen(false)}
        />
      ) : activeTab === "profile" ? (
        /* SCREEN 3: PROFILE & FAMILY */
        <ProfileView
          vaultKey={vaultKey}
          profiles={profiles}
          documents={documents}
          biometricEnabled={biometricEnabled}
          pendingImportFile={pendingImportFile}
          onClearPendingImport={() => setPendingImportFile(null)}
          onAddProfile={async (name, relation: ProfileRelation) => {
            await saveProfile(vaultKey, {
              id: `profile-${crypto.randomUUID().slice(0, 8)}`,
              name,
              relation,
              createdAt: Date.now(),
            });
            await refreshVault(vaultKey);
          }}
          onUpdateProfile={async (updatedProfile: FamilyProfile) => {
            await saveProfile(vaultKey, updatedProfile);
            await refreshVault(vaultKey);
          }}
          onDeleteProfile={async (profileId) => {
            await deleteProfile(vaultKey, profileId);
            if (activeProfileId === profileId) setActiveProfileId("all");
            await refreshVault(vaultKey);
            notify("Profile removed");
          }}
          onViewProfileInVault={(profileId) => {
            setActiveProfileId(profileId);
            setActiveTab("vault");
          }}
          onGoToSettings={() => setActiveTab("settings")}
          onRefreshVault={() => refreshVault(vaultKey)}
          onNotify={notify}
        />
      ) : (
        /* SCREEN 4: SETTINGS */
        <SettingsView
          theme={theme}
          onSetTheme={(next) => {
            setTheme(next);
            localStorage.setItem("docvault-theme", next);
          }}
          autoLockMinutes={autoLockMinutes}
          onChangeAutoLockMinutes={(mins) => {
            setAutoLockMinutes(mins);
            notify(`Auto-lock set to ${mins} min`);
          }}
          biometricSupported={biometricSupported}
          biometricEnabled={biometricEnabled}
          onToggleBiometrics={handleToggleBiometrics}
          vaultKey={vaultKey}
          onRefreshVault={() => refreshVault(vaultKey)}
          onLockNow={() => {
            setVaultKey(null);
            setSelectedDoc(null);
            setRevealIds(false);
          }}
          onGoToProfileTransfer={() => setActiveTab("profile")}
          onNotify={notify}
        />
      )}
      </div>

      {/* Modern 5-Slot Floating Bottom Pill Dock (Home | Vault | Center + Pill | Profile | Settings) */}
      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-1.75rem)] max-w-[420px] z-30">
        <nav
          className="rounded-full px-2 py-1.5 grid grid-cols-5 items-center shadow-2xl"
          style={{
            backgroundColor: "var(--dock-bg)",
            border: "1px solid var(--dock-border)",
            backdropFilter: "blur(18px)",
            WebkitBackdropFilter: "blur(18px)",
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab("home")}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium transition"
            style={{
              color:
                activeTab === "home"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
              fontWeight: activeTab === "home" ? 700 : 500,
            }}
          >
            <Home
              className={`w-5 h-5 ${
                activeTab === "home" ? "vault-nav-bounce" : ""
              }`}
            />
            <span>Home</span>
          </button>

          <button
            type="button"
            data-tour="vault"
            onClick={() => setActiveTab("vault")}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium transition"
            style={{
              color:
                activeTab === "vault"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
              fontWeight: activeTab === "vault" ? 700 : 500,
            }}
          >
            <FileText
              className={`w-5 h-5 ${
                activeTab === "vault" ? "vault-nav-bounce" : ""
              }`}
            />
            <span>Vault</span>
          </button>

          {/* Center Flush Pill + Button */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              data-tour="fab"
              onClick={() => setScannerOpen(true)}
              aria-label="Scan or Add Document"
              className="tap-press w-12 h-10 rounded-full bg-white text-[#0F1115] flex items-center justify-center shadow-md"
            >
              <Plus className="w-5 h-5" strokeWidth={2.5} />
            </button>
          </div>

          <button
            type="button"
            data-tour="profile"
            onClick={() => setActiveTab("profile")}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium transition"
            style={{
              color:
                activeTab === "profile"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
              fontWeight: activeTab === "profile" ? 700 : 500,
            }}
          >
            <User
              className={`w-5 h-5 ${
                activeTab === "profile" ? "vault-nav-bounce" : ""
              }`}
            />
            <span>Profile</span>
          </button>

          <button
            type="button"
            data-tour="settings"
            onClick={() => setActiveTab("settings")}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium transition"
            style={{
              color:
                activeTab === "settings"
                  ? "var(--dock-active)"
                  : "var(--dock-inactive)",
              fontWeight: activeTab === "settings" ? 700 : 500,
            }}
          >
            <Settings
              className={`w-5 h-5 ${
                activeTab === "settings" ? "vault-nav-bounce" : ""
              }`}
            />
            <span>Settings</span>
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
              : profiles.find(
                  (p) => p.relation === "Self" || p.id === "profile-self"
                )?.id ||
                profiles[0]?.id ||
                "profile-self"
          }
          nextOrderIndex={documents.length}
          existingDocuments={documents}
          initialFile={pendingSharedScanFile}
          onClose={() => {
            setScannerOpen(false);
            setPendingSharedScanFile(null);
          }}
          onOpenCertificateModal={() => {
            setCertPrefill(null);
            setCertModalOpen(true);
          }}
          onSave={async (doc, frontBlob, backBlob, isUpdate, pdfBlob) => {
            await saveDocument(vaultKey, doc, frontBlob, backBlob, pdfBlob);
            await refreshVault(vaultKey);
            setPendingSharedScanFile(null);
            notify(
              isUpdate
                ? `Updated existing ${doc.title} locally`
                : `Saved ${doc.title} locally`
            );
          }}
        />
      )}

      {certModalOpen && (
        <CertificateUploadModal
          profiles={profiles}
          defaultProfileId={
            activeProfileId !== "all"
              ? activeProfileId
              : profiles.find(
                  (p) => p.relation === "Self" || p.id === "profile-self"
                )?.id ||
                profiles[0]?.id ||
                "profile-self"
          }
          nextOrderIndex={documents.length}
          prefill={certPrefill}
          onClose={() => {
            setCertModalOpen(false);
            setCertPrefill(null);
          }}
          onSave={async (doc, frontBlob, backBlob, pdfBlob) => {
            await saveDocument(vaultKey, doc, frontBlob, backBlob, pdfBlob);
            await refreshVault(vaultKey);
            notify(`Saved ${doc.title} locally`);
          }}
          onOpenEducationFlow={() => {
            setPendingEducationOpen(true);
            setActiveTab("vault");
            setCertModalOpen(false);
            setCertPrefill(null);
          }}
        />
      )}

      {/* Document Detail & Safe Share Modal */}
      {selectedDoc && (
        <DocumentDetailModal
          doc={selectedDoc}
          allDocuments={documents}
          profiles={profiles}
          profileName={profileMap.get(selectedDoc.profileId)?.name}
          initialReveal={revealIds}
          vaultKey={vaultKey}
          loadImage={loadDocumentImage}
          onSelectDoc={(nextDoc) => setSelectedDoc(nextDoc)}
          onOpenScanner={() => {
            setSelectedDoc(null);
            setScannerOpen(true);
          }}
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
          onUpdateDoc={async (updated) => {
            await saveDocument(vaultKey, updated);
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

      <OverviewBriefingOverlay
        open={overviewOpen && !bioPromptOpen && !sharedImportBytes}
        theme={theme}
        primaryOwnerName={primaryOwnerName}
        documents={documents}
        profiles={profiles}
        activeProfileId={activeProfileId}
        onSelectProfile={(id) => setActiveProfileId(id)}
        onSelectDoc={(doc) => setSelectedDoc(doc)}
        onOpenVehicleWallet={() => {
          setActiveTab("home");
          setActiveCategory("vehicle");
        }}
        onOpenScanner={() => setScannerOpen(true)}
        onLock={() => {
          setVaultKey(null);
          setSelectedDoc(null);
          setRevealIds(false);
          setOverviewOpen(true);
        }}
        onDismiss={() => setOverviewOpen(false)}
      />

      <SpotlightTour
        open={tourOpen && !overviewOpen && !bioPromptOpen && !sharedImportBytes}
        onStepTarget={(target) => {
          if (target === "capsule" || target === "fab") setActiveTab("home");
          else if (target === "vault") setActiveTab("vault");
          else if (target === "profile") setActiveTab("profile");
          else if (target === "settings") setActiveTab("settings");
        }}
        onClose={() => setTourOpen(false)}
      />

      <WhatsNewSheet
        open={
          Boolean(vaultKey) &&
          whatsNewOpen &&
          !overviewOpen &&
          !bioPromptOpen &&
          !sharedImportBytes &&
          !tourOpen
        }
        onDismiss={() => {
          try {
            localStorage.setItem(WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION);
          } catch {}
          setWhatsNewOpen(false);
        }}
      />

      {/* First-time Biometric Setup Prompt */}
      {bioPromptOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 modal-backdrop-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bio-prompt-title"
        >
          <div
            className="w-full max-w-sm rounded-[28px] p-6 space-y-4 shadow-2xl text-center modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#326AFD]/15 text-[#326AFD] flex items-center justify-center">
              <Fingerprint className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 id="bio-prompt-title" className="text-lg font-bold">
                Enable Fingerprint / Face ID?
              </h3>
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                Unlock your encrypted vault instantly without typing your PIN every time. You can change this anytime in Settings.
              </p>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={bioPromptBusy}
                onClick={async () => {
                  if (!vaultKey) {
                    setBioPromptOpen(false);
                    return;
                  }
                  setBioPromptBusy(true);
                  try {
                    await handleToggleBiometrics(true);
                    setBioPromptOpen(false);
                  } catch (err) {
                    notify(
                      err instanceof Error
                        ? err.message
                        : "Could not enable biometrics right now"
                    );
                  } finally {
                    setBioPromptBusy(false);
                  }
                }}
                className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-sm font-bold disabled:opacity-60"
              >
                {bioPromptBusy ? "Waiting for sensor..." : "Enable Biometric Unlock"}
              </button>
              <button
                type="button"
                disabled={bioPromptBusy}
                onClick={() => setBioPromptOpen(false)}
                className="tap-press w-full py-2.5 rounded-full text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-card)",
                  color: "var(--text-secondary)",
                }}
              >
                Not now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct .docvault Share/Open Import Sheet */}
      {sharedImportBytes && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !sharedImportBusy) {
              setSharedImportBytes(null);
              setSharedImportPreview(null);
            }
          }}
          className="fixed inset-0 z-[82] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 modal-backdrop-in"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-[28px] p-5 space-y-4 shadow-2xl modal-sheet-in"
            style={{
              backgroundColor: "var(--bg-sheet)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold">Import Shared Vault</h3>
                <p
                  className="text-xs truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {sharedImportName || "backup.docvault"}
                </p>
              </div>
              <button
                type="button"
                disabled={sharedImportBusy}
                onClick={() => {
                  setSharedImportBytes(null);
                  setSharedImportPreview(null);
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!sharedImportPreview ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!sharedImportPass.trim()) {
                    setSharedImportErr("Enter the backup passcode.");
                    return;
                  }
                  setSharedImportBusy(true);
                  setSharedImportErr("");
                  try {
                    const preview = await previewEncryptedBundle(
                      sharedImportBytes,
                      sharedImportPass.trim()
                    );
                    setSharedImportPreview(preview);
                  } catch (err) {
                    setSharedImportErr(
                      err instanceof Error
                        ? err.message
                        : "Incorrect passcode or invalid .docvault file."
                    );
                  } finally {
                    setSharedImportBusy(false);
                  }
                }}
                className="space-y-3"
              >
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Enter the passcode used when this <code>.docvault</code> file
                  was exported to preview and import its documents.
                </p>
                <input
                  type="password"
                  value={sharedImportPass}
                  onChange={(e) => setSharedImportPass(e.target.value)}
                  placeholder="Backup passcode"
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-medium focus:outline-none"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                />
                {sharedImportErr && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {sharedImportErr}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={sharedImportBusy}
                  className="tap-press w-full py-3 rounded-full bg-[#326AFD] text-white text-sm font-bold disabled:opacity-60"
                >
                  {sharedImportBusy ? "Checking backup..." : "Preview Backup"}
                </button>
              </form>
            ) : (
              <div className="space-y-3">
                <div
                  className="rounded-2xl p-3.5 space-y-2 text-xs"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div className="font-bold text-sm">
                    {sharedImportPreview.payload.documents.length} documents ·{" "}
                    {sharedImportPreview.imageCount} photos/PDFs
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sharedImportPreview.payload.profiles.map((m) => {
                      const count = sharedImportPreview.payload.documents.filter(
                        (d) => d.profileId === m.id
                      ).length;
                      return (
                        <span
                          key={m.id}
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--bg-thumb)",
                            color: "var(--text-primary)",
                          }}
                        >
                          {m.name} ({count})
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSharedImportMode("merge")}
                    className={`py-2.5 rounded-xl text-xs font-bold border ${
                      sharedImportMode === "merge"
                        ? "bg-[#326AFD] text-white border-[#326AFD]"
                        : ""
                    }`}
                    style={
                      sharedImportMode === "merge"
                        ? undefined
                        : {
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-subtle)",
                          }
                    }
                  >
                    Merge with Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => setSharedImportMode("replace")}
                    className={`py-2.5 rounded-xl text-xs font-bold border ${
                      sharedImportMode === "replace"
                        ? "bg-[#EF4444] text-white border-[#EF4444]"
                        : ""
                    }`}
                    style={
                      sharedImportMode === "replace"
                        ? undefined
                        : {
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-subtle)",
                          }
                    }
                  >
                    Replace All
                  </button>
                </div>

                {sharedImportErr && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {sharedImportErr}
                  </p>
                )}

                <button
                  type="button"
                  disabled={sharedImportBusy}
                  onClick={async () => {
                    if (!vaultKey) return;
                    setSharedImportBusy(true);
                    setSharedImportErr("");
                    try {
                      const imported = await importEncryptedBundle(
                        vaultKey,
                        sharedImportPreview.payload,
                        { replaceAll: sharedImportMode === "replace" }
                      );
                      await refreshVault(vaultKey);
                      setSharedImportBytes(null);
                      setSharedImportPreview(null);
                      setOverviewOpen(false);
                      notify(
                        `Imported ${imported.importedDocs} document${
                          imported.importedDocs === 1 ? "" : "s"
                        }`
                      );
                    } catch (err) {
                      setSharedImportErr(
                        err instanceof Error
                          ? err.message
                          : "Could not import backup."
                      );
                    } finally {
                      setSharedImportBusy(false);
                    }
                  }}
                  className="tap-press w-full py-3 rounded-full bg-[#10B981] text-white text-sm font-bold disabled:opacity-60"
                >
                  {sharedImportBusy ? "Importing..." : "Import Documents"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full text-xs font-semibold shadow-xl whitespace-nowrap"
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
