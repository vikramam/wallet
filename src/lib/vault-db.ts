import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  EncryptedBlobRecord,
  FamilyProfile,
  PortableBundlePayload,
  VaultDocument,
} from "@/types/vault";
import { parseExpiryDate } from "@/lib/expiry-date";
import {
  base64ToBytes,
  bytesToBase64,
  createKeyCheck,
  DEFAULT_KDF_ITERATIONS,
  decryptBytes,
  decryptJson,
  deriveAesKey,
  encryptBytes,
  encryptJson,
  generateSalt,
  openPortableEnvelope,
  sealPortableEnvelope,
  verifyKeyCheck,
} from "@/lib/crypto";

import {
  enrollBiometricKey,
  unwrapBiometricVaultKey,
  type BiometricUnlockRecord,
} from "@/lib/biometrics";

interface VaultHeaderRecord {
  id: "vault_header";
  salt: string;
  iterations: number;
  check: EncryptedBlobRecord;
  createdAt: number;
}

interface EncryptedItemRecord {
  id: string;
  payload: EncryptedBlobRecord;
  updatedAt: number;
}

interface EncryptedImageRecord {
  id: string; // `${docId}:front` | `${docId}:back`
  mimeType: string;
  payload: EncryptedBlobRecord;
}

interface DocVaultDB extends DBSchema {
  meta: {
    key: string;
    value: VaultHeaderRecord | BiometricUnlockRecord;
  };
  profiles: {
    key: string;
    value: EncryptedItemRecord;
  };
  documents: {
    key: string;
    value: EncryptedItemRecord;
  };
  images: {
    key: string;
    value: EncryptedImageRecord;
  };
}

const DB_NAME = "docvault-encrypted-db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<DocVaultDB>> | null = null;

function getDB(): Promise<IDBPDatabase<DocVaultDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DocVaultDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("profiles")) {
          db.createObjectStore("profiles", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("documents")) {
          db.createObjectStore("documents", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("images")) {
          db.createObjectStore("images", { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.storage?.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export async function isVaultInitialized(): Promise<boolean> {
  const db = await getDB();
  const header = await db.get("meta", "vault_header");
  return Boolean(header && header.id === "vault_header");
}

export async function hasBiometricUnlock(): Promise<boolean> {
  const db = await getDB();
  const bio = await db.get("meta", "biometric_unlock");
  return Boolean(bio && bio.id === "biometric_unlock");
}

export async function enableBiometricUnlock(key: CryptoKey): Promise<void> {
  const db = await getDB();
  const record = await enrollBiometricKey(key);
  await db.put("meta", record);
}

export async function disableBiometricUnlock(): Promise<void> {
  const db = await getDB();
  await db.delete("meta", "biometric_unlock");
}

export async function unlockVaultWithBiometrics(): Promise<CryptoKey> {
  const db = await getDB();
  const header = await db.get("meta", "vault_header");
  const bio = await db.get("meta", "biometric_unlock");
  if (!header || header.id !== "vault_header") {
    throw new Error("Vault is not initialized.");
  }
  if (!bio || bio.id !== "biometric_unlock") {
    throw new Error("Face ID / Fingerprint unlock is not enabled yet.");
  }
  const key = await unwrapBiometricVaultKey(bio);
  const ok = await verifyKeyCheck(key, header.check);
  if (!ok) {
    throw new Error("Biometric key mismatch. Please unlock with your Vault PIN.");
  }
  return key;
}

export async function initializeVault(
  passphrase: string,
  ownerName = "Me"
): Promise<CryptoKey> {
  const db = await getDB();
  const salt = generateSalt(16);
  const key = await deriveAesKey(passphrase, salt, DEFAULT_KDF_ITERATIONS);
  const check = await createKeyCheck(key);

  const header: VaultHeaderRecord = {
    id: "vault_header",
    salt: bytesToBase64(salt),
    iterations: DEFAULT_KDF_ITERATIONS,
    check,
    createdAt: Date.now(),
  };

  await db.put("meta", header);

  const defaultProfile: FamilyProfile = {
    id: "profile-self",
    name: ownerName.trim() || "Me",
    relation: "Self",
    createdAt: Date.now(),
  };
  await saveProfile(key, defaultProfile);
  await requestPersistentStorage();
  return key;
}

export async function unlockVault(passphrase: string): Promise<CryptoKey> {
  const db = await getDB();
  const header = await db.get("meta", "vault_header");
  if (!header || header.id !== "vault_header") {
    throw new Error("Vault is not initialized yet.");
  }

  const salt = base64ToBytes(header.salt);
  const key = await deriveAesKey(passphrase, salt, header.iterations);
  const ok = await verifyKeyCheck(key, header.check);
  if (!ok) {
    throw new Error("Incorrect PIN or passphrase.");
  }
  return key;
}

export async function loadVaultData(key: CryptoKey): Promise<{
  profiles: FamilyProfile[];
  documents: VaultDocument[];
}> {
  const db = await getDB();
  const rawProfiles = await db.getAll("profiles");
  const rawDocs = await db.getAll("documents");

  const profiles = await Promise.all(
    rawProfiles.map((r) => decryptJson<FamilyProfile>(key, r.payload))
  );
  const documents = await Promise.all(
    rawDocs.map((r) => decryptJson<VaultDocument>(key, r.payload))
  );

  profiles.sort((a, b) => {
    const aSelf = a.relation === "Self" || a.id === "self" || a.id === "profile-self" ? 0 : 1;
    const bSelf = b.relation === "Self" || b.id === "self" || b.id === "profile-self" ? 0 : 1;
    if (aSelf !== bSelf) return aSelf - bSelf;
    return a.createdAt - b.createdAt;
  });
  documents.sort((a, b) => a.orderIndex - b.orderIndex || b.updatedAt - a.updatedAt);

  return { profiles, documents };
}

export async function saveProfile(
  key: CryptoKey,
  profile: FamilyProfile
): Promise<void> {
  const db = await getDB();
  const payload = await encryptJson(key, profile);
  await db.put("profiles", {
    id: profile.id,
    payload,
    updatedAt: Date.now(),
  });
}

export async function deleteProfile(
  key: CryptoKey,
  profileId: string
): Promise<void> {
  const db = await getDB();
  const { documents } = await loadVaultData(key);
  for (const doc of documents) {
    if (doc.profileId === profileId) {
      await deleteDocument(doc.id);
    }
  }
  await db.delete("profiles", profileId);
}

export async function saveDocument(
  key: CryptoKey,
  doc: VaultDocument,
  frontBlob?: Blob | null,
  backBlob?: Blob | null,
  pdfBlob?: Blob | null
): Promise<void> {
  const db = await getDB();
  const payload = await encryptJson(key, doc);
  await db.put("documents", {
    id: doc.id,
    payload,
    updatedAt: doc.updatedAt,
  });

  if (frontBlob) {
    const bytes = new Uint8Array(await frontBlob.arrayBuffer());
    const enc = await encryptBytes(key, bytes);
    await db.put("images", {
      id: `${doc.id}:front`,
      mimeType: frontBlob.type || "image/jpeg",
      payload: enc,
    });
  }

  if (backBlob) {
    const bytes = new Uint8Array(await backBlob.arrayBuffer());
    const enc = await encryptBytes(key, bytes);
    await db.put("images", {
      id: `${doc.id}:back`,
      mimeType: backBlob.type || "image/jpeg",
      payload: enc,
    });
  }

  if (pdfBlob) {
    const bytes = new Uint8Array(await pdfBlob.arrayBuffer());
    const enc = await encryptBytes(key, bytes);
    await db.put("images", {
      id: `${doc.id}:pdf`,
      mimeType: pdfBlob.type || "application/pdf",
      payload: enc,
    });
  }
}

export async function reorderDocuments(
  key: CryptoKey,
  docs: VaultDocument[]
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("documents", "readwrite");
  for (let i = 0; i < docs.length; i++) {
    const updated = { ...docs[i], orderIndex: i };
    const payload = await encryptJson(key, updated);
    await tx.store.put({
      id: updated.id,
      payload,
      updatedAt: updated.updatedAt,
    });
  }
  await tx.done;
}

export async function deleteDocument(docId: string): Promise<void> {
  const db = await getDB();
  await db.delete("documents", docId);
  await db.delete("images", `${docId}:front`);
  await db.delete("images", `${docId}:back`);
  await db.delete("images", `${docId}:pdf`);
}

export async function loadDocumentImage(
  key: CryptoKey,
  docId: string,
  side: "front" | "back" | "pdf"
): Promise<Blob | null> {
  const db = await getDB();
  const rec = await db.get("images", `${docId}:${side}`);
  if (!rec) return null;
  const plain = await decryptBytes(key, rec.payload);
  const copy = new Uint8Array(plain.length);
  copy.set(plain);
  return new Blob([copy.buffer], { type: rec.mimeType || "image/jpeg" });
}

export async function exportEncryptedBundle(
  key: CryptoKey,
  transferPassphrase: string,
  options?: {
    profileId?: string;
    docIds?: string[];
    kind?: "family_transfer" | "full_backup";
    includePdfs?: boolean;
  }
): Promise<Uint8Array> {
  const { profiles, documents } = await loadVaultData(key);
  const db = await getDB();

  let selectedDocs = documents;
  if (options?.docIds && options.docIds.length > 0) {
    const idSet = new Set(options.docIds);
    selectedDocs = documents.filter((d) => idSet.has(d.id));
  } else if (options?.profileId && options.profileId !== "all") {
    selectedDocs = documents.filter((d) => d.profileId === options.profileId);
  }

  const usedProfileIds = new Set(selectedDocs.map((d) => d.profileId));
  if (options?.profileId && options.profileId !== "all") {
    usedProfileIds.add(options.profileId);
  }
  const selectedProfiles =
    options?.kind === "full_backup"
      ? profiles
      : profiles.filter((p) => usedProfileIds.has(p.id));

  const includePdfs = options?.includePdfs !== false;
  const sides = includePdfs
    ? (["front", "back", "pdf"] as const)
    : (["front", "back"] as const);
  const images: Record<string, { mimeType: string; base64: string }> = {};
  for (const doc of selectedDocs) {
    for (const side of sides) {
      const imgKey = `${doc.id}:${side}`;
      const rec = await db.get("images", imgKey);
      if (rec) {
        const plain = await decryptBytes(key, rec.payload);
        images[imgKey] = {
          mimeType: rec.mimeType || (side === "pdf" ? "application/pdf" : "image/jpeg"),
          base64: bytesToBase64(plain),
        };
      }
    }
  }

  const payload: PortableBundlePayload = {
    exportedAt: Date.now(),
    kind: options?.kind ?? "family_transfer",
    profiles: selectedProfiles,
    documents: selectedDocs,
    images,
  };

  return sealPortableEnvelope(transferPassphrase, payload);
}

export async function previewEncryptedBundle(
  fileBytes: Uint8Array,
  transferPassphrase: string
): Promise<{
  payload: PortableBundlePayload;
  imageCount: number;
}> {
  const payload = await openPortableEnvelope<PortableBundlePayload>(
    fileBytes,
    transferPassphrase
  );
  if (!Array.isArray(payload.documents) || !Array.isArray(payload.profiles)) {
    throw new Error("Backup payload is missing document records.");
  }
  return {
    payload,
    imageCount: Object.keys(payload.images || {}).length,
  };
}

export async function importEncryptedBundle(
  vaultKey: CryptoKey,
  payload: PortableBundlePayload,
  options: {
    targetProfileName?: string;
    replaceAll?: boolean;
  }
): Promise<{ importedDocs: number; importedProfiles: number }> {
  const db = await getDB();

  if (options.replaceAll) {
    await db.clear("profiles");
    await db.clear("documents");
    await db.clear("images");
  }

  const existing = await loadVaultData(vaultKey);
  const hasExistingSelf = existing.profiles.some((ep) => ep.relation === "Self");
  const existingProfileByName = new Map(
    existing.profiles.map((p) => [p.name.toLowerCase(), p])
  );
  const profileIdMap = new Map<string, string>();
  let importedProfiles = 0;

  if (options.targetProfileName?.trim() && payload.profiles.length <= 1) {
    const cleanName = options.targetProfileName.trim();
    const matched = existingProfileByName.get(cleanName.toLowerCase());
    let targetId: string;
    if (matched) {
      targetId = matched.id;
    } else {
      targetId = `profile-${crypto.randomUUID().slice(0, 8)}`;
      const incomingRel = payload.profiles[0]?.relation;
      const safeRel: FamilyProfile["relation"] =
        !options.replaceAll && hasExistingSelf && incomingRel === "Self"
          ? "Other"
          : incomingRel || "Other";
      await saveProfile(vaultKey, {
        id: targetId,
        name: cleanName,
        relation: safeRel,
        createdAt: Date.now(),
      });
      importedProfiles++;
    }
    for (const p of payload.profiles) {
      profileIdMap.set(p.id, targetId);
    }
  } else {
    for (const p of payload.profiles) {
      const existingSameName = existingProfileByName.get(p.name.toLowerCase());
      const existingSameIdSameName = existing.profiles.find(
        (ep) => ep.id === p.id && ep.name.toLowerCase() === p.name.toLowerCase()
      );
      if (existingSameName) {
        profileIdMap.set(p.id, existingSameName.id);
      } else if (existingSameIdSameName) {
        profileIdMap.set(p.id, existingSameIdSameName.id);
      } else {
        const newId =
          options.replaceAll ||
          !existing.profiles.some((ep) => ep.id === p.id)
            ? p.id
            : `profile-${crypto.randomUUID().slice(0, 8)}`;
        const safeRel: FamilyProfile["relation"] =
          !options.replaceAll && hasExistingSelf && p.relation === "Self"
            ? "Other"
            : p.relation;
        const nextProfile = { ...p, id: newId, relation: safeRel };
        await saveProfile(vaultKey, nextProfile);
        existingProfileByName.set(nextProfile.name.toLowerCase(), nextProfile);
        profileIdMap.set(p.id, newId);
        importedProfiles++;
      }
    }
  }

  const existingDocById = new Map(existing.documents.map((d) => [d.id, d]));
  let baseOrder = existing.documents.length;
  let importedDocs = 0;

  for (const doc of payload.documents) {
    const existingDoc = existingDocById.get(doc.id);
    const newDocId = doc.id;

    const mappedProfileId =
      profileIdMap.get(doc.profileId) ||
      existing.profiles[0]?.id ||
      "profile-self";

    const frontEntry = payload.images?.[`${doc.id}:front`];
    const backEntry = payload.images?.[`${doc.id}:back`];
    const pdfEntry = payload.images?.[`${doc.id}:pdf`];

    const frontBlob = frontEntry
      ? new Blob([base64ToBytes(frontEntry.base64).buffer as ArrayBuffer], {
          type: frontEntry.mimeType || "image/jpeg",
        })
      : null;
    const backBlob = backEntry
      ? new Blob([base64ToBytes(backEntry.base64).buffer as ArrayBuffer], {
          type: backEntry.mimeType || "image/jpeg",
        })
      : null;
    const pdfBlob = pdfEntry
      ? new Blob([base64ToBytes(pdfEntry.base64).buffer as ArrayBuffer], {
          type: pdfEntry.mimeType || "application/pdf",
        })
      : null;

    await saveDocument(
      vaultKey,
      {
        ...doc,
        id: newDocId,
        profileId: mappedProfileId,
        orderIndex: options.replaceAll
          ? doc.orderIndex
          : existingDoc
          ? existingDoc.orderIndex
          : baseOrder++,
        updatedAt: Date.now(),
      },
      frontBlob,
      backBlob,
      pdfBlob
    );
    importedDocs++;
  }

  return { importedDocs, importedProfiles };
}

export const DRIVE_ENVELOPE_PASSPHRASE = "docvault-drive-appdata-v1";

export async function restoreVaultFromDriveEnvelope(
  fileBytes: Uint8Array,
  passphrase: string
): Promise<{ key: CryptoKey; importedDocs: number; importedProfiles: number }> {
  const { payload } = await previewEncryptedBundle(fileBytes, passphrase);
  const initialized = await isVaultInitialized();
  const key = initialized
    ? await unlockVault(passphrase).catch(() => initializeVault(passphrase))
    : await initializeVault(passphrase, payload.profiles[0]?.name || "Me");

  const res = await importEncryptedBundle(key, payload, { replaceAll: true });
  return { key, ...res };
}

export async function clearEntireVault(): Promise<void> {
  const db = await getDB();
  await db.clear("meta");
  await db.clear("profiles");
  await db.clear("documents");
  await db.clear("images");
}

/** Sort profiles with `Self` (or `primaryOwnerId`) first, preserving relative order. */
export function sortProfilesSelfFirst(
  profiles: FamilyProfile[],
  primaryOwnerId?: string
): FamilyProfile[] {
  return [...profiles].sort((a, b) => {
    const aSelf = a.relation === "Self" || (primaryOwnerId ? a.id === primaryOwnerId : false);
    const bSelf = b.relation === "Self" || (primaryOwnerId ? b.id === primaryOwnerId : false);
    if (aSelf && !bSelf) return -1;
    if (!aSelf && bSelf) return 1;
    return 0;
  });
}

/** Normalize an Indian vehicle registration number for matching (e.g. KA-05-MM-4262 -> KA05MM4262). */
export function normalizeVehicleReg(reg?: string): string {
  return (reg || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function getDocVehicleNumber(doc: VaultDocument): string {
  if (doc.type === "rc") return doc.primaryNumber || "";
  return (
    doc.fields.find((f) => f.key === "vehicle_number")?.value || ""
  );
}

/** Find the best matching Vehicle Insurance policy for an RC card (explicit link first, then normalized reg no). */
export function findLinkedInsuranceForRc(
  rcDoc: VaultDocument,
  allDocs: VaultDocument[]
): VaultDocument | null {
  if (rcDoc.type !== "rc") return null;
  const rcNorm = normalizeVehicleReg(rcDoc.primaryNumber);
  const insurances = allDocs.filter((d) => d.type === "insurance");
  if (insurances.length === 0) return null;

  const explicit = insurances.filter(
    (ins) =>
      ins.linkedDocId === rcDoc.id || rcDoc.linkedDocId === ins.id
  );
  const candidates =
    explicit.length > 0
      ? explicit
      : rcNorm
        ? insurances.filter(
            (ins) => normalizeVehicleReg(getDocVehicleNumber(ins)) === rcNorm
          )
        : [];

  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => {
    const expA = parseExpiryDate(a.expiryDate)?.getTime() ?? 0;
    const expB = parseExpiryDate(b.expiryDate)?.getTime() ?? 0;
    if (expA !== expB) return expB - expA;
    return b.updatedAt - a.updatedAt;
  })[0];
}

/** Find the matching Vehicle RC for an Insurance policy (explicit link first, then normalized reg no). */
export function findLinkedRcForInsurance(
  insDoc: VaultDocument,
  allDocs: VaultDocument[]
): VaultDocument | null {
  if (insDoc.type !== "insurance") return null;
  const rcs = allDocs.filter((d) => d.type === "rc");
  if (rcs.length === 0) return null;

  const explicit = rcs.find(
    (rc) => insDoc.linkedDocId === rc.id || rc.linkedDocId === insDoc.id
  );
  if (explicit) return explicit;

  const insNorm = normalizeVehicleReg(getDocVehicleNumber(insDoc));
  if (!insNorm) return null;
  return rcs.find((rc) => normalizeVehicleReg(rc.primaryNumber) === insNorm) || null;
}

/** Find the best matching PUC Certificate for a Vehicle RC (explicit link first, then normalized reg no). */
export function findLinkedPucForRc(
  rcDoc: VaultDocument,
  allDocs: VaultDocument[]
): VaultDocument | null {
  if (rcDoc.type !== "rc") return null;
  const rcNorm = normalizeVehicleReg(rcDoc.primaryNumber);
  const pucs = allDocs.filter(
    (d) =>
      d.category === "vehicle" &&
      (d.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(d.title))
  );
  if (pucs.length === 0) return null;

  const explicit = pucs.filter(
    (p) => p.linkedDocId === rcDoc.id || rcDoc.linkedDocId === p.id
  );
  const candidates =
    explicit.length > 0
      ? explicit
      : rcNorm
        ? pucs.filter((p) => normalizeVehicleReg(getDocVehicleNumber(p)) === rcNorm)
        : [];

  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => {
    const expA = parseExpiryDate(a.expiryDate)?.getTime() ?? 0;
    const expB = parseExpiryDate(b.expiryDate)?.getTime() ?? 0;
    if (expA !== expB) return expB - expA;
    return b.updatedAt - a.updatedAt;
  })[0];
}

/** Find the matching Vehicle RC for a PUC Certificate (explicit link first, then normalized reg no). */
export function findLinkedRcForPuc(
  pucDoc: VaultDocument,
  allDocs: VaultDocument[]
): VaultDocument | null {
  const isPuc =
    pucDoc.category === "vehicle" &&
    (pucDoc.badge?.toUpperCase() === "PUC" || /\bPUC\b/i.test(pucDoc.title));
  if (!isPuc) return null;
  const rcs = allDocs.filter((d) => d.type === "rc");
  if (rcs.length === 0) return null;

  const explicit = rcs.find(
    (rc) => pucDoc.linkedDocId === rc.id || rc.linkedDocId === pucDoc.id
  );
  if (explicit) return explicit;

  const pucNorm = normalizeVehicleReg(getDocVehicleNumber(pucDoc));
  if (!pucNorm) return null;
  return rcs.find((rc) => normalizeVehicleReg(rc.primaryNumber) === pucNorm) || null;
}
