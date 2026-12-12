// Verhoeff Checksum (used by UIDAI 12-digit Aadhaar numbers)
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValidate(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 12) return false;
  if (/^(\d)\1{11}$/.test(digits)) return false;
  let c = 0;
  const arr = digits.split("").reverse().map(Number);
  for (let i = 0; i < arr.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][arr[i]]];
  }
  return c === 0;
}

// Luhn Checksum (used by 13-19 digit Credit / Debit cards)
export function luhnValidate(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (doubleIt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

// ICAO 9303 MRZ Check Digit
const MRZ_WEIGHTS = [7, 3, 1];

export function computeMrzCheckDigit(field: string): number {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    const ch = field[i];
    let val = 0;
    if (ch >= "0" && ch <= "9") val = ch.charCodeAt(0) - 48;
    else if (ch >= "A" && ch <= "Z") val = ch.charCodeAt(0) - 55;
    else val = 0; // '<'
    sum += val * MRZ_WEIGHTS[i % 3];
  }
  return sum % 10;
}

export interface ParsedMrzResult {
  passportNumber: string;
  nationality: string;
  issuingCountry: string;
  surname: string;
  givenNames: string;
  dateOfBirth: string;
  sex: string;
  expiryDate: string;
  checksumValid: boolean;
}

function formatMrzDate(yymmdd: string, isExpiry = false): string {
  if (!/^\d{6}$/.test(yymmdd)) return yymmdd;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const year = isExpiry ? (yy <= 50 ? 2000 + yy : 1900 + yy) : yy <= 26 ? 2000 + yy : 1900 + yy;
  return `${dd}/${mm}/${year}`;
}

export function parsePassportMrz(lines: string[]): ParsedMrzResult | null {
  const cleanLines = lines
    .map((l) => l.replace(/\s+/g, "").toUpperCase())
    .filter((l) => l.length >= 20 && (l.includes("<") || l.includes("IND")));

  const line1Idx = cleanLines.findIndex(
    (l) => l.startsWith("P<") || (l.startsWith("P") && l.includes("IND"))
  );
  if (line1Idx === -1 || line1Idx + 1 >= cleanLines.length) return null;

  const l1 = cleanLines[line1Idx].padEnd(44, "<").slice(0, 44);
  const l2 = cleanLines[line1Idx + 1].padEnd(44, "<").slice(0, 44);

  const issuingCountry = l1.slice(2, 5).replace(/</g, "");
  const nameParts = l1.slice(5).split("<<");
  const surname = (nameParts[0] || "").replace(/</g, " ").trim();
  const givenNames = (nameParts.slice(1).join(" ") || "").replace(/</g, " ").trim();

  const rawPass = l2.slice(0, 9);
  const passCheck = l2[9];
  const nationality = l2.slice(10, 13).replace(/</g, "");
  const rawDob = l2.slice(13, 19);
  const dobCheck = l2[19];
  const sex = l2[20] === "M" ? "Male" : l2[20] === "F" ? "Female" : "Other";
  const rawExp = l2.slice(21, 27);
  const expCheck = l2[27];

  const passOk = String(computeMrzCheckDigit(rawPass)) === passCheck;
  const dobOk = String(computeMrzCheckDigit(rawDob)) === dobCheck;
  const expOk = String(computeMrzCheckDigit(rawExp)) === expCheck;

  return {
    passportNumber: rawPass.replace(/</g, ""),
    nationality,
    issuingCountry,
    surname,
    givenNames,
    dateOfBirth: formatMrzDate(rawDob, false),
    sex,
    expiryDate: formatMrzDate(rawExp, true),
    checksumValid: passOk && dobOk && expOk,
  };
}
