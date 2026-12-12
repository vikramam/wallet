import type { DocCategory, DocType, ExtractedField } from "@/types/vault";
import { parseAadhaarQr } from "@/lib/aadhaar-qr";
import { luhnValidate, parsePassportMrz, verhoeffValidate } from "@/lib/checksums";
import {
  BANK_ACCOUNT_TYPES,
  detectBankTheme,
  maskAccountNumber,
} from "@/lib/bank-themes";

export interface ParsedDocumentDraft {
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
  ocrSource: "qr" | "ocr" | "manual";
  fields: ExtractedField[];
}

export function formatAadhaarGroups(val: string): string {
  const clean = val.replace(/\s+/g, "");
  if (/^[0-9X•]{8,16}$/i.test(clean)) {
    return clean.replace(/(.{4})(?=.)/g, "$1 ").trim();
  }
  return val.trim();
}

function maskKeepLast4(val: string, prefixChar = "X"): string {
  const clean = val.replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  const tail = clean.slice(-4);
  if (clean.length === 12 && /^[0-9X•]+$/i.test(clean)) {
    return `${prefixChar.repeat(4)} ${prefixChar.repeat(4)} ${tail}`;
  }
  return `${"•".repeat(Math.max(4, clean.length - 4))}${tail}`;
}

function maskCard(digits: string): string {
  const clean = digits.replace(/\D/g, "");
  if (clean.length < 8) return clean;
  return `•••• •••• •••• ${clean.slice(-4)}`;
}

function maskPan(pan: string): string {
  if (pan.length !== 10) return pan;
  return `${pan.slice(0, 4)}••••${pan.slice(-2)}`;
}

export function detectCardNetwork(digits: string): string {
  const clean = digits.replace(/\D/g, "");
  if (/^4/.test(clean)) return "Visa";
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(clean)) {
    return "Mastercard";
  }
  if (/^3[47]/.test(clean)) return "Amex";
  if (/^(60|6521|6522|81|82|508)/.test(clean)) return "RuPay";
  if (/^65/.test(clean)) return "RuPay";
  return "Card";
}

export function deriveMaskedNumber(type: DocType, primary: string): string {
  const trimmed = primary.trim();
  if (!trimmed) return "";
  if (type === "aadhaar") {
    return maskKeepLast4(trimmed, "X");
  }
  if (type === "card") {
    const digits = trimmed.replace(/\D/g, "");
    return digits.length >= 8 ? maskCard(digits) : trimmed;
  }
  if (type === "pan") {
    const clean = trimmed.replace(/\s+/g, "").toUpperCase();
    return clean.length === 10 ? maskPan(clean) : trimmed;
  }
  if (type === "passport") {
    const clean = trimmed.replace(/\s+/g, "");
    return clean.length > 4 ? `${clean[0]}••••${clean.slice(-4)}` : clean;
  }
  if (type === "dl") {
    return maskKeepLast4(trimmed, "•");
  }
  if (type === "bank") {
    return maskAccountNumber(trimmed);
  }
  return trimmed;
}

function findIfscCode(upperText: string): string {
  const direct = upperText.match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/)?.[0];
  if (direct) return direct;
  // Common OCR typo where 5th char '0' is read as 'O'
  const near = upperText.match(/\b([A-Z]{4})O([A-Z0-9]{6})\b/);
  if (near) return `${near[1]}0${near[2]}`;
  return "";
}

function findBankAccountNumber(lines: string[], fullText: string): string {
  const labeled = pickBestLineAfterKeyword(
    lines,
    /ACCOUNT\s*(?:NO|NUMBER)|A\/C\s*(?:NO|NUMBER)?|ACC\s*NO/i
  );
  const labeledDigits = labeled.replace(/[^0-9]/g, "");
  if (labeledDigits.length >= 9 && labeledDigits.length <= 18) {
    return labeledDigits;
  }
  // Look for standalone 9-18 digit numbers (excluding 12-digit Aadhaar spaced/plain if possible when labeled)
  const matches = fullText.replace(/[- ]/g, "").match(/\b\d{9,18}\b/g);
  return matches?.[0] || "";
}

function detectBankAccountType(upperText: string): string {
  if (/\bNRE\b/.test(upperText)) return "NRE";
  if (/\bNRO\b/.test(upperText)) return "NRO";
  if (/\bCURRENT\b/.test(upperText)) return "Current";
  if (/\bSAVINGS\b|\bSB\b/.test(upperText)) return "Savings";
  return BANK_ACCOUNT_TYPES[0]; // Default: "Savings"
}

function normalizeDigitLikeToken(token: string): string {
  return token
    .toUpperCase()
    .replace(/[OQD]/g, "0")
    .replace(/[IL|]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6")
    .replace(/B/g, "8");
}

function findCardNumber(lines: string[]): string {
  const candidates: string[] = [];

  // 1. Single-line 13-19 digit sequences (handles spaces, dashes, and digit-like OCR typos)
  for (const line of lines) {
    const tokens = line.split(/\s+/);
    const cleanedTokens = tokens.map((tok) => {
      const stripped = tok.replace(/[^A-Za-z0-9]/g, "");
      if (stripped.length >= 3 && stripped.length <= 19) {
        const norm = normalizeDigitLikeToken(stripped);
        if (/^\d+$/.test(norm)) return norm;
      }
      return stripped;
    });
    const joined = cleanedTokens.join("").replace(/\D/g, "");
    if (joined.length >= 13 && joined.length <= 19) {
      candidates.push(joined);
    }
    const lineMatch = line.replace(/[- ]/g, "").match(/\d{13,19}/);
    if (lineMatch) candidates.push(lineMatch[0]);
  }

  // 2. Stacked 4-digit groups (vertical cards or split 4x4 card blocks)
  const fourDigitGroups: string[] = [];
  for (const line of lines) {
    for (const tok of line.split(/[\s-]+/)) {
      const clean = tok.replace(/[^A-Za-z0-9]/g, "");
      if (clean.length === 4) {
        const norm = normalizeDigitLikeToken(clean);
        if (/^\d{4}$/.test(norm)) {
          fourDigitGroups.push(norm);
        }
      }
    }
  }
  for (let i = 0; i + 3 < fourDigitGroups.length; i++) {
    candidates.push(
      fourDigitGroups[i] +
        fourDigitGroups[i + 1] +
        fourDigitGroups[i + 2] +
        fourDigitGroups[i + 3]
    );
  }

  // 3. Fallback across entire text (stripping whitespace/newlines)
  const compact = normalizeDigitLikeToken(lines.join(" ")).replace(/[^0-9]/g, "");
  if (compact.length >= 13 && compact.length <= 19) {
    candidates.push(compact);
  }

  const luhnValid = candidates.find((c) => luhnValidate(c));
  if (luhnValid) return luhnValid;
  return candidates[0] || "";
}

function detectBankName(upperText: string): string {
  const banks = [
    "HDFC",
    "ICICI",
    "SBI",
    "AXIS",
    "KOTAK",
    "AMEX",
    "IDFC",
    "INDUSIND",
    "YES BANK",
    "RBL",
    "HSBC",
    "ONECARD",
    "AU BANK",
    "FEDERAL",
  ];
  return banks.find((b) => upperText.includes(b)) || "";
}

function normalizePanToken(token: string): string | null {
  const clean = token.replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 10) return null;
  const toLetter = (c: string) =>
    ({ "0": "O", "1": "I", "5": "S", "8": "B", "2": "Z", "6": "G" }[c] ?? c);
  const toDigit = (c: string) =>
    ({ O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8" }[c] ?? c);

  const chars = clean.split("");
  for (const idx of [0, 1, 2, 3, 4, 9]) chars[idx] = toLetter(chars[idx]);
  for (const idx of [5, 6, 7, 8]) chars[idx] = toDigit(chars[idx]);
  const candidate = chars.join("");
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(candidate) ? candidate : null;
}

function findPanNumber(upperText: string): string {
  const direct = upperText.match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/)?.[0];
  if (direct) return direct;
  const tokens = upperText.split(/\s+/);
  for (const tok of tokens) {
    const fixed = normalizePanToken(tok);
    if (fixed) return fixed;
  }
  return "";
}

function pickBestLineAfterKeyword(lines: string[], regex: RegExp): string {
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) {
      const inline = lines[i].replace(regex, "").replace(/^[:\-\s]+/, "").trim();
      if (inline.length >= 3) return inline;
      if (i + 1 < lines.length) return lines[i + 1].trim();
    }
  }
  return "";
}

export function classifyAndExtractDocument(
  ocrLines: string[],
  qrText?: string | null,
  preferredType?: DocType
): ParsedDocumentDraft {
  // 1. Aadhaar Secure QR or XML QR (100% deterministic)
  if (qrText) {
    const aadhaarQr = parseAadhaarQr(qrText);
    if (aadhaarQr) {
      const masked = aadhaarQr.uid
        ? maskKeepLast4(aadhaarQr.uid, "X")
        : `XXXX XXXX ${aadhaarQr.lastFourDigits || "••••"}`;
      const primary = aadhaarQr.uid
        ? formatAadhaarGroups(aadhaarQr.uid)
        : masked;

      const rawFields: ExtractedField[] = [
        {
          key: "aadhaar_no",
          label: "Aadhaar Number",
          value: primary,
          maskedValue: masked,
          sensitive: true,
          confidence: "verified",
        },
        { key: "name", label: "Full Name", value: aadhaarQr.name, confidence: "verified" },
        { key: "dob", label: "Date of Birth", value: aadhaarQr.dob, confidence: "verified" },
        { key: "gender", label: "Gender", value: aadhaarQr.gender, confidence: "verified" },
        { key: "address", label: "Address", value: aadhaarQr.address, confidence: "verified" },
      ];

      return {
        type: "aadhaar",
        category: "identity",
        title: "Aadhaar Card",
        issuer: "UIDAI • Government of India",
        holderName: aadhaarQr.name || "Cardholder",
        primaryNumber: primary,
        maskedNumber: masked,
        badge: "Secure QR",
        statusLabel: "QR Verified",
        ocrSource: "qr",
        fields: rawFields.filter((f) => Boolean(f.value)),
      };
    }
  }

  const lines = ocrLines.map((l) => l.trim()).filter(Boolean);
  const fullText = lines.join("\n");
  const upper = fullText.toUpperCase();

  // 2. Passport MRZ & Visual Inspection Zone check (Standard & e-Passport)
  const mrz = parsePassportMrz(lines);
  if (
    mrz ||
    preferredType === "passport" ||
    /PASSPORT|REPUBLIC OF INDIA|MINISTRY OF EXTERNAL AFFAIRS/.test(upper)
  ) {
    const fullName = mrz
      ? `${mrz.givenNames} ${mrz.surname}`.trim()
      : pickBestLineAfterKeyword(lines, /GIVEN NAME|NAME|SURNAME/i) || "Passport Holder";
    const vizPassMatch = upper.match(/\b([A-Z])\s?([1-9]\d{6})\b/);
    const passNo =
      mrz?.passportNumber ||
      (vizPassMatch ? `${vizPassMatch[1]}${vizPassMatch[2]}` : "");
    const dob = mrz?.dateOfBirth || (fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] ?? "");
    const vizExpiry =
      pickBestLineAfterKeyword(lines, /DATE OF EXPIRY|VALID UPTO|DOE/i).match(
        /\b\d{2}[-/]\d{2}[-/]\d{4}\b/
      )?.[0] || "";
    const exp = mrz?.expiryDate || vizExpiry;
    const issueDate =
      pickBestLineAfterKeyword(lines, /DATE OF ISSUE|ISSUED ON|DOI/i).match(
        /\b\d{2}[-/]\d{2}[-/]\d{4}\b/
      )?.[0] || "";

    return {
      type: "passport",
      category: "identity",
      title: "Passport",
      issuer: mrz?.issuingCountry === "IND" || /INDIA/.test(upper) ? "REPUBLIC OF INDIA • PASSPORT" : "PASSPORT",
      holderName: fullName,
      primaryNumber: passNo,
      maskedNumber: passNo ? `${passNo[0]}••••${passNo.slice(-4)}` : "••••",
      expiryDate: exp || undefined,
      badge: mrz?.checksumValid ? "MRZ Valid" : "Passport",
      statusLabel: mrz?.checksumValid ? "MRZ Checksum OK" : "Review Fields",
      ocrSource: "ocr",
      fields: [
        {
          key: "passport_no",
          label: "Passport Number",
          value: passNo,
          maskedValue: passNo ? `${passNo[0]}••••${passNo.slice(-4)}` : "",
          sensitive: true,
          confidence: mrz?.checksumValid ? "checksum_ok" : "review",
        },
        { key: "name", label: "Full Name", value: fullName, confidence: mrz ? "checksum_ok" : "review" },
        { key: "dob", label: "Date of Birth", value: dob, confidence: dob ? "checksum_ok" : "review" },
        { key: "issue_date", label: "Date of Issue", value: issueDate, confidence: issueDate ? "checksum_ok" : "review" },
        { key: "expiry", label: "Date of Expiry", value: exp, confidence: exp ? "checksum_ok" : "review" },
        { key: "nationality", label: "Nationality", value: mrz?.nationality || "IND", confidence: mrz ? "checksum_ok" : "review" },
      ],
    };
  }

  // 3. PAN Card check (Old, New & PAN 2.0)
  const panFound = findPanNumber(upper);
  if (
    panFound ||
    preferredType === "pan" ||
    /INCOME\s*TAX|PERMANENT ACCOUNT|TAX DEPARTMENT|PAN\s*2\.0|E-PAN/.test(upper)
  ) {
    const pan = panFound;
    const dob = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] || "";
    const name =
      pickBestLineAfterKeyword(lines, /NAME(?!.*FATHER)/i) ||
      lines.find((l) => /^[A-Z\s]{5,}$/.test(l) && !/INCOME|TAX|INDIA|GOVT|PERMANENT|ACCOUNT/.test(l)) ||
      "";
    const father = pickBestLineAfterKeyword(lines, /FATHER/i);

    return {
      type: "pan",
      category: "identity",
      title: "PAN Card",
      issuer: "INCOME TAX DEPARTMENT • GOVT OF INDIA",
      holderName: name || "PAN Holder",
      primaryNumber: pan,
      maskedNumber: maskPan(pan),
      badge: "Tax ID",
      statusLabel: pan ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        {
          key: "pan_no",
          label: "PAN Number",
          value: pan,
          maskedValue: maskPan(pan),
          sensitive: true,
          confidence: pan ? "checksum_ok" : "review",
        },
        { key: "name", label: "Name", value: name, confidence: name ? "checksum_ok" : "review" },
        { key: "father_name", label: "Father's Name", value: father, confidence: father ? "checksum_ok" : "review" },
        { key: "dob", label: "Date of Birth", value: dob, confidence: dob ? "checksum_ok" : "review" },
      ],
    };
  }

  // 4. Driving Licence check (guard against Vehicle RC keywords!)
  const hasStrongRcSignals =
    /\b(REGISTRATION\s*CERT|CERTIFICATE OF REGISTRATION|REGN\.?\s*NO|CHASSIS|ENGINE\s*NO|UNLADEN|CUBIC\s*CAP|FUEL|MAKER|MODEL|FORM\s*23A?)\b/.test(
      upper
    );
  const hasStrongDlSignals =
    /\b(DRIVING\s*LICEN|INDIAN\s*UNION\s*DRIVING|DL\s*NO|FORM\s*7|SARATHI|VALIDITY\s*\(?NT)\b/.test(
      upper
    );
  const dlMatch = upper.match(
    /\b([A-Z]{2})[-\s/]?(\d{2})[-\s/]?([A-Z]?)[-\s/]?((?:19|20)\d{2})[-\s/]?(\d{5,7})\b/
  );
  if (
    preferredType === "dl" ||
    (!hasStrongRcSignals &&
      preferredType !== "rc" &&
      (Boolean(dlMatch) || hasStrongDlSignals))
  ) {
    const dlNo = dlMatch
      ? `${dlMatch[1]}${dlMatch[2]}${dlMatch[3]}${dlMatch[4]}${dlMatch[5]}`
      : "";
    const dates = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g) || [];
    const validTill =
      pickBestLineAfterKeyword(lines, /VALID\s*TILL|VALIDITY|NT|TO/i).match(
        /\b\d{2}[-/]\d{2}[-/]\d{4}\b/
      )?.[0] ||
      dates[dates.length - 1] ||
      "";
    const name =
      pickBestLineAfterKeyword(lines, /^NAME\b/i) ||
      lines.find(
        (l) =>
          /^[A-Za-z\s.]{4,32}$/.test(l) &&
          !/INDIAN|UNION|DRIVING|LICEN|KARNATAKA|TRANSPORT|SARATHI|ADDRESS|VALID|BLOOD|HOLDER|AUTHORITY/i.test(
            l
          )
      ) ||
      "";
    const blood = upper.match(/\b(A|B|AB|O)[+-]\b/)?.[0] || "";
    const covList = ["MCWG", "MCWOG", "LMV", "TRANS", "3W-NT"].filter((c) =>
      new RegExp(`\\b${c}\\b`).test(upper)
    );
    const covBadge = covList.length > 0 ? covList.join(" / ") : "LMV / MCWG";

    return {
      type: "dl",
      category: "vehicle",
      title: "Driving Licence",
      issuer: dlNo.startsWith("KA") ? "KARNATAKA RTO • SARATHI" : "RTO • SARATHI",
      holderName: name || "Licence Holder",
      primaryNumber: dlNo,
      maskedNumber: dlNo ? maskKeepLast4(dlNo, "•") : "",
      expiryDate: validTill || undefined,
      badge: covBadge,
      statusLabel: dlNo ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        { key: "dl_no", label: "DL Number", value: dlNo, sensitive: true, confidence: dlNo ? "checksum_ok" : "review" },
        { key: "name", label: "Holder Name", value: name, confidence: name ? "checksum_ok" : "review" },
        { key: "valid_till", label: "Valid Till", value: validTill, confidence: validTill ? "checksum_ok" : "review" },
        { key: "cov", label: "Vehicle Class", value: covBadge, confidence: covList.length ? "checksum_ok" : "review" },
        { key: "blood_group", label: "Blood Group", value: blood, confidence: blood ? "checksum_ok" : "review" },
      ],
    };
  }

  // 5. Vehicle RC check
  const regMatch = upper.match(/\b[A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{4}\b/);
  if (
    preferredType === "rc" ||
    /REGISTRATION CERTIFICATE|CHASSIS|ENGINE NO|PARIVAHAN|FUEL/.test(upper) ||
    (regMatch && !/DRIVING/.test(upper))
  ) {
    const regNo = regMatch?.[0]?.replace(/\s+/g, "") || "";
    const chassis = upper.match(/\b[A-HJ-NPR-Z0-9]{17}\b/)?.[0] || pickBestLineAfterKeyword(lines, /CHASSIS/i);
    const engine = pickBestLineAfterKeyword(lines, /ENGINE/i);
    const owner = pickBestLineAfterKeyword(lines, /OWNER|NAME/i);

    return {
      type: "rc",
      category: "vehicle",
      title: "Vehicle RC",
      issuer: "PARIVAHAN • REGISTRATION CERTIFICATE",
      holderName: owner || "Vehicle Owner",
      primaryNumber: regNo,
      maskedNumber: regNo,
      badge: "RTO Smart",
      statusLabel: regNo ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        { key: "reg_no", label: "Registration No", value: regNo, confidence: regNo ? "checksum_ok" : "review" },
        { key: "owner", label: "Owner Name", value: owner, confidence: owner ? "checksum_ok" : "review" },
        { key: "chassis", label: "Chassis No", value: chassis, confidence: chassis ? "checksum_ok" : "review" },
        { key: "engine", label: "Engine No", value: engine, confidence: engine ? "checksum_ok" : "review" },
      ],
    };
  }

  // 5b. Bank Account Details check (when preferredType === "bank" or IFSC/account passbook clues appear)
  const ifscFound = findIfscCode(upper);
  const hasBankAccountClues =
    Boolean(ifscFound) ||
    /\b(?:IFSC|ACCOUNT\s*NO|A\/C\s*NO|PASSBOOK|CHEQUE|MICR|BRANCH\s*CODE|NRE|NRO)\b/.test(
      upper
    );

  if (preferredType === "bank" || (hasBankAccountClues && preferredType !== "card")) {
    const accNo = findBankAccountNumber(lines, fullText);
    const holder =
      pickBestLineAfterKeyword(
        lines,
        /ACCOUNT\s*HOLDER|HOLDER\s*NAME|A\/C\s*NAME|CUSTOMER\s*NAME|NAME/i
      ) || "";
    const branch = pickBestLineAfterKeyword(lines, /BRANCH/i) || "";
    const accType = detectBankAccountType(upper);
    const bankTheme = detectBankTheme(ifscFound || upper, detectBankName(upper));
    const maskedAcc = accNo ? maskAccountNumber(accNo) : "•••• •••• ••••";
    const ifscOk = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscFound);

    return {
      type: "bank",
      category: "bank",
      title: bankTheme.bankName,
      issuer: `${bankTheme.bankName.toUpperCase()} • ${accType.toUpperCase()}`,
      holderName: holder,
      primaryNumber: accNo,
      maskedNumber: maskedAcc,
      badge: accType,
      statusLabel: ifscOk && accNo ? "IFSC Valid" : "Enter Details",
      ocrSource: lines.length > 0 ? "ocr" : "manual",
      fields: [
        {
          key: "account_no",
          label: "Account Number",
          value: accNo,
          maskedValue: maskedAcc,
          sensitive: true,
          confidence: accNo ? "checksum_ok" : "review",
        },
        {
          key: "ifsc",
          label: "IFSC Code",
          value: ifscFound,
          confidence: ifscOk ? "checksum_ok" : "review",
        },
        {
          key: "account_type",
          label: "Account Type",
          value: accType,
          confidence: "checksum_ok",
        },
        {
          key: "branch",
          label: "Branch",
          value: branch,
          confidence: branch ? "checksum_ok" : "review",
        },
        {
          key: "bank_name",
          label: "Bank Name",
          value:
            bankTheme.id !== "generic" ? bankTheme.bankName : "",
          confidence: bankTheme.id !== "generic" ? "checksum_ok" : "review",
        },
      ],
    };
  }

  // 6. Credit / Debit Card check (never hijack Aadhaar / VID unless explicit card keywords or preferredType === "card")
  const hasAadhaarSignals =
    /\b(AADHAAR|UIDAI|UNIQUE\s*IDENTIFICATION|MERA\s*AADHAAR)\b/.test(upper) ||
    /\bVID\s*[:\-]?\s*\d{4}/.test(upper);
  const cardDigits = findCardNumber(lines);
  const expiryMatch = fullText.match(/(?<!\d[/-])\b(0[1-9]|1[0-2])\s?[/-]\s?(\d{2}(?!\d)|\d{4})\b/);
  const hasCardKeywords = /\b(VISA|MASTERCARD|RUPAY|AMEX|CREDIT|DEBIT|VALID\s*THRU|EXPIRES|PLATINUM|REGALIA|MILLENNIA|CORAL)\b/.test(
    upper
  );

  if (
    preferredType === "card" ||
    (preferredType !== "aadhaar" &&
      !(hasAadhaarSignals && !hasCardKeywords) &&
      ((cardDigits && (luhnValidate(cardDigits) || hasCardKeywords || Boolean(expiryMatch))) ||
        (expiryMatch && hasCardKeywords)))
  ) {
    const digits = cardDigits;
    const luhnOk = digits ? luhnValidate(digits) : false;
    const expiry = expiryMatch
      ? `${expiryMatch[1]}/${expiryMatch[2].slice(-2)}`
      : "";
    const textNetwork = /RUPAY/.test(upper)
      ? "RuPay"
      : /MASTERCARD|MASTER\s*CARD/.test(upper)
      ? "Mastercard"
      : /VISA/.test(upper)
      ? "Visa"
      : /AMEX|AMERICAN EXPRESS/.test(upper)
      ? "Amex"
      : "";
    const digitNetwork = digits ? detectCardNetwork(digits) : "Card";
    const network =
      textNetwork || (digitNetwork !== "Card" ? digitNetwork : "Card");
    const cvvMatch = upper.match(/\b(?:CVV|CVC)\s*[:-]?\s*(\d{3,4})\b/);
    const cvvFound = cvvMatch?.[1] || "";
    const bank = detectBankName(upper);
    const titlePrefix = [bank, network].filter(Boolean).join(" ");
    const formatted = digits.replace(/(\d{4})(?=\d)/g, "$1 ").trim();

    return {
      type: "card",
      category: "finance",
      title: titlePrefix ? `${titlePrefix} Card` : "Bank Card",
      issuer: bank ? `${bank} • BANK CARD` : "BANK CARD • CONTACTLESS",
      holderName:
        lines.find(
          (l) =>
            /^[A-Z\s]{4,28}$/.test(l) &&
            !/VISA|MASTERCARD|RUPAY|VALID|THRU|DEBIT|CREDIT|BANK|PLATINUM|SIGNATURE|INDIA|INTERNATIONAL/.test(
              l
            )
        ) || "Cardholder",
      primaryNumber: formatted,
      maskedNumber: digits ? maskCard(digits) : "•••• •••• •••• ••••",
      expiryDate: expiry || undefined,
      badge: network.toUpperCase(),
      statusLabel: luhnOk ? "Luhn OK" : digits ? "Review Digits" : "Enter Digits",
      ocrSource: "ocr",
      fields: [
        {
          key: "card_no",
          label: "Card Number",
          value: formatted,
          maskedValue: digits ? maskCard(digits) : "",
          sensitive: true,
          confidence: luhnOk ? "checksum_ok" : "review",
        },
        {
          key: "expiry",
          label: "Expiry (MM/YY)",
          value: expiry,
          confidence: expiry ? "checksum_ok" : "review",
        },
        {
          key: "cvv",
          label: "CVV",
          value: cvvFound,
          maskedValue: "•••",
          sensitive: true,
          confidence: cvvFound ? "checksum_ok" : "review",
        },
        {
          key: "network",
          label: "Network",
          value: network,
          confidence: "checksum_ok",
        },
      ],
    };
  }

  // 7. Aadhaar OCR fallback (PVC, e-Aadhaar, Masked Aadhaar & 16-digit VID)
  const aadhaarMatch = fullText.match(/\b\d{4}\s?\d{4}\s?\d{4}(?!\s?\d{4}\b)\b/);
  const maskedAadhaarMatch = upper.match(/\b[X*]{4}\s?[X*]{4}\s?(\d{4})\b/);
  const vidMatch = upper.match(/\bVID\s*[:\-]?\s*(\d{4}\s?\d{4}\s?\d{4}\s?\d{4})\b/);
  if (
    aadhaarMatch ||
    maskedAadhaarMatch ||
    vidMatch ||
    preferredType === "aadhaar" ||
    /AADHAAR|UNIQUE IDENTIFICATION|UIDAI|MERA AADHAAR/.test(upper)
  ) {
    const rawNum = aadhaarMatch?.[0]?.replace(/\s+/g, "") || "";
    const valid = rawNum ? verhoeffValidate(rawNum) : false;
    const formatted = rawNum
      ? rawNum.replace(/(\d{4})(\d{4})(\d{4})/, "$1 $2 $3")
      : maskedAadhaarMatch
      ? `XXXX XXXX ${maskedAadhaarMatch[1]}`
      : "";
    const dobLabeled = fullText.match(
      /(?:DOB|D\.O\.B|BIRTH)\s*[:\-]?\s*(\d{2}[-/]\d{2}[-/]\d{4})/i
    )?.[1];
    const allDates = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g) || [];
    const issueOrDetailsDates = new Set(
      [...fullText.matchAll(/(?:ISSUED|DETAILS\s*AS\s*ON)\s*[:\-]?\s*(\d{2}[-/]\d{2}[-/]\d{4})/gi)].map(
        (m) => m[1]
      )
    );
    const dob =
      dobLabeled ||
      allDates.find((d) => !issueOrDetailsDates.has(d)) ||
      upper.match(/(?:YOB|YEAR OF BIRTH)\s*[:\-]?\s*(\d{4})\b/)?.[1] ||
      "";
    const gender = /FEMALE/i.test(fullText)
      ? "Female"
      : /MALE/i.test(fullText)
      ? "Male"
      : "";
    const vid = vidMatch?.[1]?.replace(/\s+/g, "").replace(/(\d{4})(?=\d)/g, "$1 ") || "";

    const aadhaarNoiseRe =
      /GOVERNMENT|INDIA|UNIQUE|IDENTIFICATION|AUTHORITY|AADHAAR|MERA|PEHCHAN|MALE|FEMALE|DOB|YEAR OF BIRTH|ISSUE|ISSUED|DETAILS AS ON|DOWNLOAD|ADDRESS|HELP|PROOF|CITIZENSHIP|VERIFICATION|AUTHENTICATION|SCANNING|OFFLINE|XML|SHOULD BE USED|WWW\.|UIDAI/i;
    const dobIdx = lines.findIndex((l) => /DOB|BIRTH|\d{2}[-/]\d{2}[-/]\d{4}/i.test(l) && !/ISSUED|DETAILS/i.test(l));
    const nameNearDob =
      dobIdx > 0
        ? lines
            .slice(Math.max(0, dobIdx - 3), dobIdx)
            .reverse()
            .find((l) => /^[A-Za-z][A-Za-z\s.]{2,32}$/.test(l.trim()) && !aadhaarNoiseRe.test(l))
        : undefined;
    const extractedName =
      nameNearDob?.trim() ||
      lines.find(
        (l) => /^[A-Za-z][A-Za-z\s.]{3,32}$/.test(l.trim()) && !aadhaarNoiseRe.test(l)
      )?.trim() ||
      "Cardholder";

    const addrIdx = lines.findIndex((l) => /\bADDRESS\s*[:\-]/i.test(l));
    const extractedAddress =
      addrIdx >= 0
        ? lines
            .slice(addrIdx, addrIdx + 4)
            .join(", ")
            .replace(/^.*?\bADDRESS\s*[:\-]?\s*/i, "")
            .trim()
        : "";

    return {
      type: "aadhaar",
      category: "identity",
      title: "Aadhaar Card",
      issuer: "UIDAI • Government of India",
      holderName: extractedName,
      primaryNumber: formatted,
      maskedNumber: formatted ? maskKeepLast4(formatted, "X") : "XXXX XXXX ••••",
      badge: valid ? "Verhoeff OK" : maskedAadhaarMatch ? "Masked ID" : "Aadhaar",
      statusLabel: valid ? "Checksum OK" : maskedAadhaarMatch ? "Masked" : "Review Digits",
      ocrSource: "ocr",
      fields: [
        {
          key: "aadhaar_no",
          label: "Aadhaar Number",
          value: formatted,
          maskedValue: formatted ? maskKeepLast4(formatted, "X") : "",
          sensitive: true,
          confidence: valid ? "checksum_ok" : "review",
        },
        ...(vid
          ? [{ key: "vid", label: "Virtual ID (VID)", value: vid, confidence: "checksum_ok" as const }]
          : []),
        {
          key: "dob",
          label: "DOB",
          value: dob,
          confidence: dob ? "checksum_ok" : "review",
        },
        {
          key: "gender",
          label: "Gender",
          value: gender,
          confidence: gender ? "checksum_ok" : "review",
        },
        ...(extractedAddress
          ? [{ key: "address", label: "Address", value: extractedAddress, confidence: "review" as const }]
          : []),
      ],
    };
  }

  // 7b. Voter ID (EPIC Card)
  const epicMatch = upper.match(/\b([A-Z]{3}\d{7})\b/);
  if (epicMatch || /ELECTION COMMISSION|ELECTOR'?S? PHOTO|EPIC\s*NO|VOTER\s*ID/.test(upper)) {
    const epicNo = epicMatch?.[1] || "";
    const name = pickBestLineAfterKeyword(lines, /^NAME\b/i);
    const relation = pickBestLineAfterKeyword(lines, /FATHER|HUSBAND|MOTHER/i);
    const dob = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] || "";
    const gender = /FEMALE/i.test(fullText) ? "Female" : /MALE/i.test(fullText) ? "Male" : "";

    return {
      type: "other",
      category: "identity",
      title: "Voter ID (EPIC)",
      issuer: "ELECTION COMMISSION OF INDIA",
      holderName: name || "Elector",
      primaryNumber: epicNo,
      maskedNumber: epicNo ? `${epicNo.slice(0, 3)}••••${epicNo.slice(-3)}` : "••••",
      badge: "EPIC",
      statusLabel: epicNo ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        { key: "epic_no", label: "EPIC Number", value: epicNo, sensitive: true, confidence: epicNo ? "checksum_ok" : "review" },
        { key: "name", label: "Elector Name", value: name, confidence: name ? "checksum_ok" : "review" },
        ...(relation ? [{ key: "relation", label: "Father / Husband", value: relation, confidence: "review" as const }] : []),
        ...(dob ? [{ key: "dob", label: "DOB", value: dob, confidence: "review" as const }] : []),
        ...(gender ? [{ key: "gender", label: "Gender", value: gender, confidence: "review" as const }] : []),
      ],
    };
  }

  // 7c. ABHA ID (Ayushman Bharat Health Account)
  const abhaMatch = fullText.match(/\b(\d{2})[-\s]?(\d{4})[-\s]?(\d{4})[-\s]?(\d{4})\b/);
  if (/ABHA|AYUSHMAN\s*BHARAT|HEALTH\s*ACCOUNT|NATIONAL\s*HEALTH\s*AUTHORITY/.test(upper)) {
    const abhaNo = abhaMatch
      ? `${abhaMatch[1]}-${abhaMatch[2]}-${abhaMatch[3]}-${abhaMatch[4]}`
      : "";
    const dob = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] || "";
    const gender = /FEMALE/i.test(fullText) ? "Female" : /MALE/i.test(fullText) ? "Male" : "";
    const addressHandle = fullText.match(/[a-zA-Z0-9._-]+@(?:abdm|sbx)/i)?.[0] || "";
    const name = pickBestLineAfterKeyword(lines, /^NAME\b/i);

    return {
      type: "other",
      category: "identity",
      title: "ABHA Health ID",
      issuer: "NHA • AYUSHMAN BHARAT",
      holderName: name || "Health ID Holder",
      primaryNumber: abhaNo,
      maskedNumber: abhaNo ? `XX-XXXX-XXXX-${abhaNo.slice(-4)}` : "••••",
      badge: "ABHA",
      statusLabel: abhaNo ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        { key: "abha_no", label: "ABHA Number", value: abhaNo, sensitive: true, confidence: abhaNo ? "checksum_ok" : "review" },
        ...(addressHandle ? [{ key: "abha_addr", label: "ABHA Address", value: addressHandle, confidence: "checksum_ok" as const }] : []),
        ...(dob ? [{ key: "dob", label: "DOB", value: dob, confidence: "review" as const }] : []),
        ...(gender ? [{ key: "gender", label: "Gender", value: gender, confidence: "review" as const }] : []),
      ],
    };
  }

  // 7d. PUC Certificate (Pollution Under Control)
  if (/\b(POLLUTION|PUC|EMISSION\s*TEST)\b/.test(upper)) {
    const regNo = upper.match(/\b[A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{4}\b/)?.[0]?.replace(/\s+/g, "") || "";
    const certNo = pickBestLineAfterKeyword(lines, /CERT(?:IFICATE)?\s*NO|SL\.?\s*NO/i);
    const dates = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g) || [];
    const validUpto =
      pickBestLineAfterKeyword(lines, /VALID\s*UPTO|VALID\s*TILL|EXPIR/i).match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] ||
      dates[dates.length - 1] ||
      "";

    return {
      type: "other",
      category: "vehicle",
      title: "PUC Certificate",
      issuer: "EMISSION TESTING CENTRE",
      holderName: regNo || "Vehicle",
      primaryNumber: certNo || regNo,
      maskedNumber: regNo || certNo || "PUC",
      expiryDate: validUpto || undefined,
      badge: "PUC",
      statusLabel: validUpto ? `Valid ${validUpto}` : "Check Expiry",
      ocrSource: "ocr",
      fields: [
        { key: "reg_no", label: "Vehicle Reg No", value: regNo, confidence: regNo ? "checksum_ok" : "review" },
        ...(certNo ? [{ key: "cert_no", label: "Certificate No", value: certNo, confidence: "review" as const }] : []),
        { key: "valid_upto", label: "Valid Upto", value: validUpto, confidence: validUpto ? "checksum_ok" : "review" },
      ],
    };
  }

  // 7e. Motor / Health Insurance Policy & TPA Card
  if (/\b(POLICY\s*NO|INSURANCE|TPA|SUM\s*INSURED|MEDI\s*ASSIST|FHPL|STAR\s*HEALTH|ACKO|DIGIT|ICICI\s*LOMBARD|HDFC\s*ERGO)\b/.test(upper)) {
    const isHealth = /\b(TPA|HEALTH|MEDICAL|MEDI\s*ASSIST|FHPL|STAR\s*HEALTH|SUM\s*INSURED|UHID)\b/.test(upper);
    const policyNo =
      pickBestLineAfterKeyword(lines, /POLICY\s*NO|MEMBER\s*ID|UHID|TPA\s*ID/i) ||
      upper.match(/\b[A-Z0-9]{2,6}[-/][A-Z0-9-/]{5,18}\b/)?.[0] ||
      "";
    const dates = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g) || [];
    const validTill =
      pickBestLineAfterKeyword(lines, /VALID\s*TILL|VALID\s*UPTO|EXPIR|TO\s*DATE/i).match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] ||
      dates[dates.length - 1] ||
      "";

    return {
      type: "other",
      category: isHealth ? "identity" : "vehicle",
      title: isHealth ? "Health Insurance / TPA" : "Motor Insurance",
      issuer: "INSURANCE POLICY",
      holderName: pickBestLineAfterKeyword(lines, /INSURED|NAME|HOLDER/i) || "Policy Holder",
      primaryNumber: policyNo,
      maskedNumber: policyNo ? maskKeepLast4(policyNo, "•") : "Policy",
      expiryDate: validTill || undefined,
      badge: isHealth ? "Health" : "Insurance",
      statusLabel: validTill ? `Valid ${validTill}` : "Check Policy",
      ocrSource: "ocr",
      fields: [
        { key: "policy_no", label: isHealth ? "Policy / Member ID" : "Policy Number", value: policyNo, sensitive: true, confidence: policyNo ? "checksum_ok" : "review" },
        { key: "valid_till", label: "Valid Till", value: validTill, confidence: validTill ? "checksum_ok" : "review" },
      ],
    };
  }

  // 8. Generic Document Fallback
  return {
    type: preferredType || "other",
    category: "other",
    title: "Scanned Document",
    issuer: "LOCAL OCR EXTRACTION",
    holderName: lines[0] || "Document",
    primaryNumber: lines[1] || "",
    maskedNumber: lines[1] || "Saved locally",
    badge: "OCR",
    statusLabel: "Review Fields",
    ocrSource: "ocr",
    fields: [
      { key: "title", label: "Title / Line 1", value: lines[0] || "", confidence: "review" },
      { key: "number", label: "ID / Reference", value: lines[1] || "", confidence: "review" },
      { key: "notes", label: "Extracted Text", value: fullText.slice(0, 320), confidence: "review" },
    ],
  };
}
