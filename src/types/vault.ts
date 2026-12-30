export type DocType =
  | "aadhaar"
  | "passport"
  | "pan"
  | "dl"
  | "rc"
  | "insurance"
  | "card"
  | "bank"
  | "other";

export type DocCategory =
  | "identity"
  | "vehicle"
  | "finance"
  | "bank"
  | "certificate"
  | "education"
  | "other";

export type CertSubCategory =
  | "personal"
  | "education"
  | "employment"
  | "property"
  | "medical"
  | "other";

export type EducationLevel = "10th" | "12th" | "diploma" | "degree" | "masters" | "other";

export interface EducationCourse {
  id: string;
  profileId: string;
  level: EducationLevel;
  name: string;
  semesterCount: number;
  includeCombined: boolean;
  includeIndividualSems: boolean;
  includeProvisional: boolean;
  includeDegree: boolean;
  createdAt: number;
}

export type ProfileRelation =
  | "Self"
  | "Spouse"
  | "Parent"
  | "Child"
  | "Vehicle"
  | "Other";

export interface FamilyProfile {
  id: string;
  name: string;
  relation: ProfileRelation;
  color?: string;
  note?: string;
  createdAt: number;
}

export interface ExtractedField {
  key: string;
  label: string;
  value: string;
  maskedValue?: string;
  sensitive?: boolean;
  confidence?: "verified" | "checksum_ok" | "review";
}

export interface VaultDocument {
  id: string;
  profileId: string;
  type: DocType;
  category: DocCategory;
  title: string;
  issuer: string;
  holderName: string;
  primaryNumber: string;
  maskedNumber: string;
  expiryDate?: string;
  badge: string;
  statusLabel: string;
  fields: ExtractedField[];
  hasFrontImage: boolean;
  hasBackImage: boolean;
  hasPdfAttachment?: boolean;
  linkedDocId?: string;
  certCategory?: CertSubCategory;
  courseId?: string;
  courseName?: string;
  slotKey?: string;
  ocrSource: "qr" | "ocr" | "pdf" | "manual";
  createdAt: number;
  updatedAt: number;
  orderIndex: number;
}

export interface EncryptedBlobRecord {
  iv: string;
  data: string;
}

export interface PortableVaultEnvelope {
  magic: "DOCVAULT_V1";
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface PortableBundlePayload {
  exportedAt: number;
  kind: "family_transfer" | "full_backup";
  profiles: FamilyProfile[];
  documents: VaultDocument[];
  images: Record<string, { mimeType: string; base64: string }>;
}
