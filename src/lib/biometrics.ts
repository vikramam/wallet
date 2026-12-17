import { Capacitor } from "@capacitor/core";
import { BiometricAuth } from "@aparajita/capacitor-biometric-auth";
import type { EncryptedBlobRecord } from "@/types/vault";
import { base64ToBytes, bytesToBase64, decryptBytes, encryptBytes } from "@/lib/crypto";

export interface BiometricUnlockRecord {
  id: "biometric_unlock";
  credentialId: string;
  prfSalt: string;
  wrappedVaultKey: EncryptedBlobRecord;
  createdAt: number;
}

type PrfExtensionInput = AuthenticationExtensionsClientInputs & {
  prf?: {
    eval?: {
      first: BufferSource;
    };
  };
};

type PrfExtensionOutput = AuthenticationExtensionsClientOutputs & {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: ArrayBuffer;
    };
  };
};

export function isWebAuthnSupported(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return true;
  return (
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

async function deriveKeyFromPrfOutput(
  prfBytes: ArrayBuffer,
  salt: Uint8Array
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    prfBytes,
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
      info: new TextEncoder().encode("docvault-biometric-wrap-v1"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function getPrfAssertion(
  credentialId: Uint8Array,
  prfSalt: Uint8Array
): Promise<ArrayBuffer> {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const extensions: PrfExtensionInput = {
    prf: {
      eval: {
        first: prfSalt.buffer.slice(
          prfSalt.byteOffset,
          prfSalt.byteOffset + prfSalt.byteLength
        ) as ArrayBuffer,
      },
    },
  };

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [
        {
          type: "public-key",
          id: credentialId.buffer.slice(
            credentialId.byteOffset,
            credentialId.byteOffset + credentialId.byteLength
          ) as ArrayBuffer,
        },
      ],
      userVerification: "required",
      timeout: 60_000,
      extensions,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error("Biometric prompt was cancelled.");
  }

  const ext = assertion.getClientExtensionResults() as PrfExtensionOutput;
  const prfFirst = ext?.prf?.results?.first;
  if (!prfFirst) {
    throw new Error(
      "This browser/device does not support WebAuthn PRF key unlock yet. Use your Vault PIN."
    );
  }
  return prfFirst;
}

export async function enrollBiometricKey(
  vaultKey: CryptoKey
): Promise<BiometricUnlockRecord> {
  if (Capacitor.isNativePlatform()) {
    const info = await BiometricAuth.checkBiometry();
    if (!info.isAvailable) {
      throw new Error(
        info.reason || "Fingerprint / Biometrics not enrolled on this device."
      );
    }
    await BiometricAuth.authenticate({
      reason: "Enable Fingerprint unlock for DocVault",
      allowDeviceCredential: true,
      androidTitle: "DocVault Fingerprint",
      androidConfirmationRequired: false,
    });

    const rawVaultKey = new Uint8Array(
      await crypto.subtle.exportKey("raw", vaultKey)
    );
    const nativeSecret = crypto.getRandomValues(new Uint8Array(32));
    const prfSalt = crypto.getRandomValues(new Uint8Array(32));
    const wrapKey = await deriveKeyFromPrfOutput(
      nativeSecret.buffer.slice(
        nativeSecret.byteOffset,
        nativeSecret.byteOffset + nativeSecret.byteLength
      ) as ArrayBuffer,
      prfSalt
    );
    const wrappedVaultKey = await encryptBytes(wrapKey, rawVaultKey);

    return {
      id: "biometric_unlock",
      credentialId: `native:${bytesToBase64(nativeSecret)}`,
      prfSalt: bytesToBase64(prfSalt),
      wrappedVaultKey,
      createdAt: Date.now(),
    };
  }

  if (!isWebAuthnSupported()) {
    throw new Error("Face ID / Fingerprint (WebAuthn) is not supported here.");
  }

  const rawVaultKey = new Uint8Array(
    await crypto.subtle.exportKey("raw", vaultKey)
  );
  const prfSalt = crypto.getRandomValues(new Uint8Array(32));
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));

  const createExtensions: PrfExtensionInput = {
    prf: {
      eval: {
        first: prfSalt.buffer.slice(
          prfSalt.byteOffset,
          prfSalt.byteOffset + prfSalt.byteLength
        ) as ArrayBuffer,
      },
    },
  };

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: "DocVault",
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: "docvault-owner",
        displayName: "DocVault Owner",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "preferred",
        userVerification: "required",
      },
      timeout: 60_000,
      extensions: createExtensions,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Biometric setup cancelled.");
  }

  const credIdBytes = new Uint8Array(credential.rawId);
  const createExt = credential.getClientExtensionResults() as PrfExtensionOutput;

  if (createExt?.prf?.enabled === false) {
    throw new Error(
      "Passkey PRF is unavailable on this browser. Please continue using your Vault PIN."
    );
  }

  // Some browsers return prf.results.first during create(), others require a follow-up get()
  const prfSecret =
    createExt?.prf?.results?.first ??
    (await getPrfAssertion(credIdBytes, prfSalt));

  const wrapKey = await deriveKeyFromPrfOutput(prfSecret, prfSalt);
  const wrappedVaultKey = await encryptBytes(wrapKey, rawVaultKey);

  return {
    id: "biometric_unlock",
    credentialId: bytesToBase64(credIdBytes),
    prfSalt: bytesToBase64(prfSalt),
    wrappedVaultKey,
    createdAt: Date.now(),
  };
}

export async function unwrapBiometricVaultKey(
  record: BiometricUnlockRecord
): Promise<CryptoKey> {
  if (Capacitor.isNativePlatform() && record.credentialId.startsWith("native:")) {
    await BiometricAuth.authenticate({
      reason: "Unlock your DocVault",
      allowDeviceCredential: true,
      androidTitle: "Unlock DocVault",
      androidConfirmationRequired: false,
    });

    const nativeSecret = base64ToBytes(record.credentialId.slice("native:".length));
    const prfSalt = base64ToBytes(record.prfSalt);
    const wrapKey = await deriveKeyFromPrfOutput(
      nativeSecret.buffer.slice(
        nativeSecret.byteOffset,
        nativeSecret.byteOffset + nativeSecret.byteLength
      ) as ArrayBuffer,
      prfSalt
    );
    const rawVaultKey = await decryptBytes(wrapKey, record.wrappedVaultKey);

    return crypto.subtle.importKey(
      "raw",
      rawVaultKey.buffer.slice(
        rawVaultKey.byteOffset,
        rawVaultKey.byteOffset + rawVaultKey.byteLength
      ) as ArrayBuffer,
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  if (!isWebAuthnSupported()) {
    throw new Error("Biometric unlock is unavailable in this browser.");
  }

  const credId = base64ToBytes(record.credentialId);
  const prfSalt = base64ToBytes(record.prfSalt);
  const prfSecret = await getPrfAssertion(credId, prfSalt);
  const wrapKey = await deriveKeyFromPrfOutput(prfSecret, prfSalt);
  const rawVaultKey = await decryptBytes(wrapKey, record.wrappedVaultKey);

  return crypto.subtle.importKey(
    "raw",
    rawVaultKey.buffer.slice(
      rawVaultKey.byteOffset,
      rawVaultKey.byteOffset + rawVaultKey.byteLength
    ) as ArrayBuffer,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}
