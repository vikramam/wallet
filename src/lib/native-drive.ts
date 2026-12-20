"use client";

import { Capacitor } from "@capacitor/core";
import { SocialLogin } from "@capgo/capacitor-social-login";
import { DocVaultNative } from "./docvault-native";

const DRIVE_BACKUP_NAME = "docvault-backup.docvault";
const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const TOKEN_STORAGE_KEY = "docvault-native-drive-token";

export interface DriveBackupInfo {
  id: string;
  modifiedTime?: string;
  sizeBytes?: number;
}

export interface NativeDriveStatus {
  configured: boolean;
  signedIn: boolean;
  email?: string | null;
  backup?: DriveBackupInfo | null;
}

let socialInitialized = false;

function getWebClientId(): string {
  return (process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID || "").trim();
}

export function isNativeDriveConfigured(): boolean {
  return Boolean(getWebClientId());
}

async function ensureSocialInit(): Promise<void> {
  if (socialInitialized) return;
  const webClientId = getWebClientId();
  if (!webClientId) {
    throw new Error(
      "Missing NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.local for Android Google Sign-In."
    );
  }
  await SocialLogin.initialize({
    google: {
      webClientId,
      mode: "online",
    },
  });
  socialInitialized = true;
}

function getStoredAuth(): { token: string; email?: string | null } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; email?: string | null };
    if (parsed?.token) return { token: parsed.token, email: parsed.email ?? null };
    return null;
  } catch {
    return null;
  }
}

function saveStoredAuth(token: string, email?: string | null) {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, email: email ?? null }));
}

function clearStoredAuth() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export async function signInNativeDrive(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("Google Drive Sign-In requires the Android APK build.");
  }
  await ensureSocialInit();
  const res = await SocialLogin.login({
    provider: "google",
    options: {
      scopes: ["email", "profile", DRIVE_SCOPE],
      forceRefreshToken: true,
    },
  });
  const result = res.result as {
    accessToken?: { token?: string } | string;
    profile?: { email?: string | null };
  };
  const accessToken =
    typeof result?.accessToken === "string"
      ? result.accessToken
      : result?.accessToken?.token;
  if (!accessToken) {
    throw new Error("Google Sign-In did not return a Drive access token.");
  }
  saveStoredAuth(accessToken, result?.profile?.email ?? null);
}

export async function signOutNativeDrive(): Promise<void> {
  clearStoredAuth();
  if (Capacitor.isNativePlatform() && socialInitialized) {
    await SocialLogin.logout({ provider: "google" }).catch(() => {});
  }
}

async function silentRefreshNativeDrive(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const prev = getStoredAuth();
    const { accessToken } = await DocVaultNative.refreshDriveToken();
    if (accessToken) {
      saveStoredAuth(accessToken, prev?.email ?? null);
      return accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

async function findExistingBackup(
  accessToken: string,
  allowRefresh = true
): Promise<DriveBackupInfo | null> {
  const q = encodeURIComponent(`name='${DRIVE_BACKUP_NAME}' and trashed=false`);
  const res = await fetch(
    `${DRIVE_FILES_API}?spaces=appDataFolder&orderBy=modifiedTime%20desc&q=${q}&fields=files(id,name,modifiedTime,size)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    }
  );
  if (res.status === 401) {
    if (allowRefresh) {
      const fresh = await silentRefreshNativeDrive();
      if (fresh) {
        return findExistingBackup(fresh, false);
      }
    }
    clearStoredAuth();
    throw new Error("Google session expired. Please tap Connect again.");
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `Google Drive lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; modifiedTime?: string; size?: string }>;
  };
  const f = data.files?.[0];
  if (!f) return null;
  return {
    id: f.id,
    modifiedTime: f.modifiedTime,
    sizeBytes: Number(f.size || 0),
  };
}

export async function getNativeDriveStatus(): Promise<NativeDriveStatus> {
  const configured = isNativeDriveConfigured();
  const stored = getStoredAuth();
  if (!configured) {
    return { configured: false, signedIn: false, backup: null };
  }
  if (!stored?.token) {
    return { configured: true, signedIn: false, backup: null };
  }
  try {
    const backup = await findExistingBackup(stored.token);
    return {
      configured: true,
      signedIn: true,
      email: stored.email,
      backup,
    };
  } catch {
    return { configured: true, signedIn: false, backup: null };
  }
}

export async function uploadNativeDriveBackup(
  blob: Blob,
  onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
): Promise<void> {
  const stored = getStoredAuth();
  if (!stored?.token) {
    throw new Error("Please connect Google Drive first.");
  }
  const existing = await findExistingBackup(stored.token);
  const freshAuth = getStoredAuth() || stored;
  const initHeaders: Record<string, string> = {
    Authorization: `Bearer ${freshAuth.token}`,
    "X-Upload-Content-Type": "application/octet-stream",
    "X-Upload-Content-Length": String(blob.size),
  };

  const initRes = existing
    ? await fetch(
        `${DRIVE_UPLOAD_API}/${existing.id}?uploadType=resumable&fields=id,modifiedTime,size`,
        { method: "PATCH", headers: initHeaders }
      )
    : await fetch(
        `${DRIVE_UPLOAD_API}?uploadType=resumable&fields=id,modifiedTime,size`,
        {
          method: "POST",
          headers: {
            ...initHeaders,
            "Content-Type": "application/json; charset=UTF-8",
          },
          body: JSON.stringify({
            name: DRIVE_BACKUP_NAME,
            parents: ["appDataFolder"],
            mimeType: "application/octet-stream",
          }),
        }
      );

  if (initRes.status === 401) {
    clearStoredAuth();
    throw new Error("Google session expired. Please reconnect Drive.");
  }
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new Error(errText || `Failed to start Drive upload (${initRes.status})`);
  }

  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) {
    throw new Error("Google Drive did not return a resumable upload URL.");
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        const pct = Math.min(98, Math.round(10 + (ev.loaded / ev.total) * 88));
        onProgress(pct, ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100, blob.size, blob.size);
        resolve();
        return;
      }
      reject(new Error(`Drive upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Network error during Drive upload."));
    xhr.send(blob);
  });
}

export async function downloadNativeDriveBackup(
  onProgress?: (pct: number, loaded: number, total?: number) => void
): Promise<Uint8Array> {
  const stored = getStoredAuth();
  if (!stored?.token) {
    throw new Error("Please connect Google Drive first.");
  }
  const existing = await findExistingBackup(stored.token);
  if (!existing) {
    throw new Error("No encrypted backup found in Google Drive.");
  }
  const freshAuth = getStoredAuth() || stored;
  const knownTotal = existing.sizeBytes || 0;

  return new Promise<Uint8Array>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", `${DRIVE_FILES_API}/${existing.id}?alt=media`);
    xhr.setRequestHeader("Authorization", `Bearer ${freshAuth.token}`);
    xhr.responseType = "arraybuffer";

    xhr.onprogress = (ev) => {
      if (!onProgress) return;
      const total = ev.lengthComputable && ev.total > 0 ? ev.total : knownTotal;
      if (total > 0) {
        const pct = Math.min(75, Math.round(10 + (ev.loaded / total) * 65));
        onProgress(pct, ev.loaded, total);
      } else {
        onProgress(40, ev.loaded, undefined);
      }
    };

    xhr.onload = () => {
      if (xhr.status === 401) {
        clearStoredAuth();
        reject(new Error("Google session expired. Please reconnect Drive."));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
        const bytes = new Uint8Array(xhr.response as ArrayBuffer);
        onProgress?.(75, bytes.byteLength, knownTotal || bytes.byteLength);
        resolve(bytes);
        return;
      }
      reject(new Error(`Failed to download backup (${xhr.status})`));
    };

    xhr.onerror = () => reject(new Error("Network error during Drive download."));
    xhr.send();
  });
}
