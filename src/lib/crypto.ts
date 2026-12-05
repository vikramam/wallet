import type { EncryptedBlobRecord, PortableVaultEnvelope } from "@/types/vault";

export const DEFAULT_KDF_ITERATIONS = 250_000;
const KEY_CHECK_PLAINTEXT = "DOCVAULT_KEY_CHECK_V1";

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

export function generateSalt(length = 16): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_KDF_ITERATIONS,
  extractable = true
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    extractable,
    ["encrypt", "decrypt"]
  );
}

export async function encryptBytes(
  key: CryptoKey,
  plaintext: Uint8Array
): Promise<EncryptedBlobRecord> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext)
  );
  return {
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptBytes(
  key: CryptoKey,
  record: EncryptedBlobRecord
): Promise<Uint8Array> {
  const iv = base64ToBytes(record.iv);
  const cipher = base64ToBytes(record.data);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipher)
  );
  return new Uint8Array(decrypted);
}

export async function encryptJson(
  key: CryptoKey,
  payload: unknown
): Promise<EncryptedBlobRecord> {
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  return encryptBytes(key, encoded);
}

export async function decryptJson<T>(
  key: CryptoKey,
  record: EncryptedBlobRecord
): Promise<T> {
  const plain = await decryptBytes(key, record);
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export async function createKeyCheck(
  key: CryptoKey
): Promise<EncryptedBlobRecord> {
  const encoded = new TextEncoder().encode(KEY_CHECK_PLAINTEXT);
  return encryptBytes(key, encoded);
}

export async function verifyKeyCheck(
  key: CryptoKey,
  checkRecord: EncryptedBlobRecord
): Promise<boolean> {
  try {
    const plain = await decryptBytes(key, checkRecord);
    return new TextDecoder().decode(plain) === KEY_CHECK_PLAINTEXT;
  } catch {
    return false;
  }
}

export async function sealPortableEnvelope(
  passphrase: string,
  payload: unknown
): Promise<Uint8Array> {
  const salt = generateSalt(16);
  const key = await deriveAesKey(passphrase, salt, DEFAULT_KDF_ITERATIONS);
  const enc = await encryptJson(key, payload);
  const envelope: PortableVaultEnvelope = {
    magic: "DOCVAULT_V1",
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: DEFAULT_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: enc.iv,
    ciphertext: enc.data,
  };
  return new TextEncoder().encode(JSON.stringify(envelope));
}

export async function openPortableEnvelope<T>(
  fileBytes: Uint8Array,
  passphrase: string
): Promise<T> {
  let envelope: PortableVaultEnvelope;
  try {
    envelope = JSON.parse(new TextDecoder().decode(fileBytes)) as PortableVaultEnvelope;
  } catch {
    throw new Error("Invalid backup file format.");
  }

  if (envelope?.magic !== "DOCVAULT_V1" || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error("Unsupported or corrupted DocVault file.");
  }

  const salt = base64ToBytes(envelope.salt);
  const key = await deriveAesKey(
    passphrase,
    salt,
    envelope.iterations || DEFAULT_KDF_ITERATIONS
  );

  try {
    return await decryptJson<T>(key, {
      iv: envelope.iv,
      data: envelope.ciphertext,
    });
  } catch {
    throw new Error("Incorrect password or PIN for this backup file.");
  }
}
