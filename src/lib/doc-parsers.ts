import type { DocCategory, DocType, ExtractedField } from "@/types/vault";
import type { PdfPageSpatial } from "@/lib/pdf-reader";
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
  ocrSource: "qr" | "ocr" | "pdf" | "manual";
  unidentified?: boolean;
  fields: ExtractedField[];
}

export function formatAadhaarGroups(val: string): string {
  const clean = val.replace(/\s+/g, "");
  if (/^[0-9X•]{8,16}$/i.test(clean)) {
    return clean.replace(/(.{4})(?=.)/g, "$1 ").trim();
  }
  return val.trim();
}

export function formatVehicleReg(val: string): string {
  const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const stdMatch = clean.match(/^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/);
  if (stdMatch) {
    return `${stdMatch[1]} ${stdMatch[2]} ${stdMatch[3]} ${stdMatch[4]}`;
  }
  const bhMatch = clean.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
  if (bhMatch) {
    return `${bhMatch[1]} ${bhMatch[2]} ${bhMatch[3]} ${bhMatch[4]}`;
  }
  return val.trim();
}

export function formatDocDisplayNumber(type: string, val: string): string {
  if (!val) return "";
  if (type === "aadhaar") return formatAadhaarGroups(val);
  if (type === "rc") return formatVehicleReg(val);
  return val;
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
  // Common OCR typo where 5th char '0' is read as 'O' — require at least one digit in the 6-char branch code
  // so ordinary English words like "HYDROSTATIC" or "APPROPRIATE" never match as IFSC.
  const near = upperText.match(/\b([A-Z]{4})O(?=[A-Z0-9]*\d)([A-Z0-9]{6})\b/);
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
  preferredType?: DocType,
  pdfPages?: PdfPageSpatial[]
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

  const isHealthTpa = /\b(TPA|MEDI\s*ASSIST|FHPL|STAR\s*HEALTH|UHID|HEALTH\s*INSURANCE|MEDICLAIM)\b/.test(upper);
  const isMotorIns =
    preferredType === "insurance" ||
    (!isHealthTpa &&
      /\b(MOTOR\s*INSURANCE|VEHICLE\s*INSURANCE|PRIVATE\s*CAR|TWO\s*WHEELER|PACKAGE\s*POLICY|COMPREHENSIVE\s*PLAN|COMPREHENSIVE|THIRD[\s-]*PARTY\s*(?:COVER|EXPIRES?|VALIDITY)|OWN\s*DAMAGE\s*(?:COVER|EXPIRES?|VALIDITY)|PERIOD\s*OF\s*INSURANCE|CERTIFICATE\s*OF\s*INSURANCE|ENDORSEMENT\s*SCHEDULE|INSURED'?S?\s*DECLARED\s*VALUE|FORM\s*51\s*OF\s*CENTRAL\s*MOTOR|UIN\s*:\s*IRDAN?\w+|ICICI\s*LOMBARD|HDFC\s*ERGO|BAJAJ\s*ALLIANZ|TATA\s*AIG|ACKO|GO\s*DIGIT|DIGIT\s*INSURANCE|NEW\s*INDIA\s*ASSURANCE|ORIENTAL\s*INSURANCE|UNITED\s*INDIA\s*INSURANCE|SBI\s*GENERAL|IFFCO[\s-]*TOKIO|CHOLAMANDALAM|ROYAL\s*SUNDARAM)\b/.test(
        upper
      ));

  const looksLikeFinancialOrBill =
    /\b(INVOICE|TAX\s*INVOICE|GSTIN|CGST|SGST|IGST|TOTAL\s*AMOUNT|TAXABLE\s*VALUE|ASSESSMENT\s*YEAR|ITR-?V|STATEMENT\s*OF\s*ACCOUNT|SALARY\s*SLIP|PAYSLIP)\b/.test(
      upper
    );

  // 2. Passport MRZ & Visual Inspection Zone check (Standard & e-Passport)
  const cleanForPassport = upper.replace(/\bPASSPORT\s*(?:SIZE|PHOTO|PHOTOGRAPH)\b/g, "");
  const hasPassportHeader = /REPUBLIC OF INDIA|MINISTRY OF EXTERNAL AFFAIRS|\bPASSPORT\b/.test(
    cleanForPassport
  );
  const hasPassportFieldCue =
    /\b(PASSPORT\s*NO|TYPE\s*\/\s*TYPE|GIVEN\s*NAME|SURNAME|DATE\s*OF\s*EXPIRY|PLACE\s*OF\s*BIRTH|PLACE\s*OF\s*ISSUE|NATIONALITY)\b/.test(
      cleanForPassport
    ) || /\bIND\b/.test(cleanForPassport);
  const hasPassportSignals = hasPassportHeader && hasPassportFieldCue && !looksLikeFinancialOrBill;
  const hasMrzChevrons = lines.some((l) => /P<|<<[A-Z<]{2,}/.test(l.toUpperCase()));
  const rawMrz = !isMotorIns ? parsePassportMrz(lines) : null;
  const mrz = rawMrz && (hasMrzChevrons || hasPassportSignals) ? rawMrz : null;
  if (
    mrz ||
    preferredType === "passport" ||
    (!isMotorIns && hasPassportSignals)
  ) {
    const isManualBlank = lines.length === 0;
    const fullName = mrz
      ? `${mrz.givenNames} ${mrz.surname}`.trim()
      : isManualBlank
        ? ""
        : pickBestLineAfterKeyword(lines, /GIVEN NAME|NAME|SURNAME/i) || "Passport Holder";
    const passAfterLabel = pickBestLineAfterKeyword(lines, /PASSPORT\s*NO\.?/i)
      .toUpperCase()
      .replace(/\s+/g, "")
      .match(/^([A-Z]{2}\d{6}|[A-Z][1-9]\d{6})\b/)?.[1];
    const vizPassMatch = upper.match(/\b([A-Z]{2}\s?\d{6}|[A-Z]\s?[1-9]\d{6})\b/);
    const passNo =
      mrz?.passportNumber ||
      passAfterLabel ||
      (vizPassMatch ? vizPassMatch[1].replace(/\s+/g, "") : "");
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
      badge: "Passport",
      statusLabel: mrz?.checksumValid ? "Verified" : "Review Fields",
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
  // Guard against Voter ID (EPIC) false positives such as "COMMISSION" -> "COMMI5510N"
  const looksLikeVoterId =
    preferredType !== "pan" &&
    /ELECTION\s*COMMISSION|ELECTOR'?S?\s*PHOTO|ELECTOR'?S?\s*NAME|VOTER\s*ID|\bEPIC\b/.test(
      upper
    ) &&
    !/INCOME\s*TAX|PERMANENT ACCOUNT/.test(upper);
  const panFound = findPanNumber(upper);
  const hasStrictPanShape = /\b[A-Z]{3}[ABCFGHLJPTF][A-Z]\d{4}[A-Z]\b/.test(upper);
  const hasPanCardHeader =
    /INCOME\s*TAX\s*DEPARTMENT|PERMANENT\s*ACCOUNT\s*NUMBER|PAN\s*2\.0|E-PAN/.test(upper) ||
    (/GOVT\.?\s*OF\s*INDIA/.test(upper) && /FATHER|BIRTH|\bDOB\b/.test(upper));
  if (
    preferredType === "pan" ||
    (!isMotorIns &&
      !isHealthTpa &&
      !looksLikeVoterId &&
      !looksLikeFinancialOrBill &&
      Boolean(panFound) &&
      hasStrictPanShape &&
      hasPanCardHeader)
  ) {
    const pan = panFound;

    const extractPanDob = (): string => {
      const formatValidDob = (d: string, m: string, y: string): string => {
        const dd = Number(d);
        const mm = Number(m);
        if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return "";
        return `${d}/${m}/${y}`;
      };

      // 1. Standard date with /, -, or . (with optional spaces around separators)
      const sepMatch = fullText.match(
        /(\d{2})\s*[-/.]\s*(\d{2})\s*[-/.]\s*((?:19|20)\d{2})/
      );
      if (sepMatch) {
        const valid = formatValidDob(sepMatch[1], sepMatch[2], sepMatch[3]);
        if (valid) return valid;
      }

      // 2. Fallback near "Date of Birth" / "DOB" label (handles missing slashes or O/I OCR typos)
      const dobLabelIdx = lines.findIndex((l) => /BIRTH|\bDOB\b/i.test(l));
      if (dobLabelIdx >= 0) {
        for (
          let i = dobLabelIdx;
          i < Math.min(lines.length, dobLabelIdx + 3);
          i++
        ) {
          const norm = normalizeDigitLikeToken(lines[i]);
          const sepNear = norm.match(
            /(\d{2})\s*[-/.]\s*(\d{2})\s*[-/.]\s*((?:19|20)\d{2})/
          );
          if (sepNear) {
            const valid = formatValidDob(sepNear[1], sepNear[2], sepNear[3]);
            if (valid) return valid;
          }
          // Compact 8-digit or 1-confused-slash (e.g., 14111996 or 1411111996)
          const digitsOnly = norm.replace(/\D/g, "");
          if (digitsOnly.length === 8) {
            const valid = formatValidDob(
              digitsOnly.slice(0, 2),
              digitsOnly.slice(2, 4),
              digitsOnly.slice(4, 8)
            );
            if (valid) return valid;
          }
          if (digitsOnly.length === 10 && digitsOnly[2] === "1" && digitsOnly[5] === "1") {
            const valid = formatValidDob(
              digitsOnly.slice(0, 2),
              digitsOnly.slice(3, 5),
              digitsOnly.slice(6, 10)
            );
            if (valid) return valid;
          }
        }
      }
      return "";
    };

    const dob = extractPanDob();

    const stripPanBackText = (s: string) =>
      s
        .replace(
          /\b(?:INCOME\s*TAX\s*PAN|PROTEAN|NSDL|SAPPHIRE|BANER|PUNE|TEL\s*:|TININFO|IF\s+THIS\s+CARD|HOLO\s*GRAM|PLEASE\s+INFORM|FORMERLY|RETURN\s+TO|4TH\s+FLOOR|E-?MAIL|PAN\s+APPLICATION|CARD\s+NOT\s+VALID)\b.*$/i,
          ""
        )
        .replace(/^[:/\-\s.'’]+|[:/\-\s.'’]+$/g, "")
        .trim();

    const isPanNoiseLine = (s: string) => {
      const cleaned = stripPanBackText(s);
      if (cleaned.length < 3 || /\d/.test(cleaned)) return true;
      if (pan && cleaned.replace(/\s+/g, "").toUpperCase() === pan) return true;
      if (
        /\b(?:INCOME|TAX|DEPT|DEPARTMENT|GOVT|GOVERNMENT|INDIA|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|DIGITALLY|SIGNED|APPLICATION|UNLESS|PHYSICALLY|DATE\s*OF\s*BIRTH|DOB|FATHER|NAME|PROTEAN|NSDL|SAPPHIRE|BANER|PUNE|HOLO|GRAM|RETURN|LOST|FOLD|CUT|SECTION|RULE|ELECTRONICALLY|AMENDMENT|EXPLANATION|GOOGLE\s*PLAY|ENHANCED\s*QR|VALID\s*MODE|CLICK\s*HERE)\b/i.test(
          cleaned
        )
      ) {
        return true;
      }
      return !/^[A-Za-z][A-Za-z\s.'-]{2,}$/.test(cleaned);
    };

    const extractPanField = (
      matchLine: (line: string) => boolean,
      stripLabel: (line: string) => string
    ): string => {
      for (let i = 0; i < lines.length; i++) {
        if (!matchLine(lines[i])) continue;
        const inline = stripPanBackText(stripLabel(lines[i]));
        if (inline.length >= 3 && !isPanNoiseLine(inline)) {
          return inline;
        }
        for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) {
          const cand = stripPanBackText(lines[j]);
          if (!isPanNoiseLine(cand)) return cand;
        }
      }
      return "";
    };

    const father = extractPanField(
      (l) => /\bFATHER/i.test(l),
      (l) => l.replace(/^.*?\bFATHER(?:'?S|’?S)?\s*(?:NAME)?[:/\-\s.]*/i, "")
    );
    const name =
      extractPanField(
        (l) => /\bNAME\b/i.test(l) && !/\bFATHER/i.test(l),
        (l) => l.replace(/^.*?\bNAME\b[:/\-\s.]*/i, "")
      ) ||
      lines
        .map(stripPanBackText)
        .find((l) => !isPanNoiseLine(l) && l !== father && /^[A-Z\s.]{5,}$/.test(l)) ||
      "";

    const isManualBlank = lines.length === 0;
    return {
      type: "pan",
      category: "identity",
      title: "PAN Card",
      issuer: "INCOME TAX DEPARTMENT • GOVT OF INDIA",
      holderName: isManualBlank ? "" : name || "PAN Holder",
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

  // 4. Driving Licence check (guard against Vehicle RC, invoices, and generic mentions)
  const INDIAN_RTO_STATES =
    /^(?:AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TN|TR|TS|UK|UP|WB|BH)$/;
  const hasStrongRcSignals =
    /\b(REGISTRATION\s*CERT|CERTIFICATE OF REGISTRATION|REGN\.?\s*NO|CHASSIS|ENGINE\s*NO|UNLADEN|CUBIC\s*CAP|FUEL|MAKER|MODEL|FORM\s*23A?)\b/.test(
      upper
    );
  const hasDlHeader =
    /\b(INDIAN\s*UNION\s*DRIVING|UNION\s*OF\s*INDIA\s*DRIVING|DRIVING\s*LICEN[CS]E|DL\s*NO|FORM\s*7|SARATHI)\b/.test(
      upper
    );
  const hasDlFieldCue =
    /\b(MCWG|LMV|TRANS|VALIDITY\s*\(?NT|AUTHORIZATION\s*TO\s*DRIVE|BLOOD\s*GROUP|DATE\s*OF\s*EXPIRY|VALID\s*(?:TILL|UPTO)|RTO|SARATHI|\bDOB\b)\b/.test(
      upper
    );
  const dlMatch = upper.match(
    /\b([A-Z]{2})[-\s/]?(\d{2})[-\s/]?([A-Z]?)[-\s/]?((?:19|20)\d{2})[-\s/]?(\d{5,7})\b/
  );
  const dlHasValidState = Boolean(dlMatch && INDIAN_RTO_STATES.test(dlMatch[1]));
  if (
    preferredType === "dl" ||
    (!isMotorIns &&
      !isHealthTpa &&
      !looksLikeFinancialOrBill &&
      !hasStrongRcSignals &&
      preferredType !== "rc" &&
      ((dlHasValidState && (hasDlHeader || hasDlFieldCue)) ||
        (hasDlHeader && hasDlFieldCue)))
  ) {
    const dlNo = dlMatch
      ? `${dlMatch[1]}${dlMatch[2]}${dlMatch[3]}${dlMatch[4]}${dlMatch[5]}`
      : "";
    const dates = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g) || [];
    const parseDmyTs = (dStr: string): number => {
      const [dd, mm, yyyy] = dStr.split(/[-/]/).map(Number);
      const t = new Date(yyyy, mm - 1, dd).getTime();
      return Number.isNaN(t) ? 0 : t;
    };
    const expiryLineIdx = lines.findIndex((l) =>
      /(?:DATE\s*OF\s*EXPIR|EXPIR(?:Y|ES)|VALID\s*(?:TILL|UPTO|THRU)|VALIDITY\s*\(?NT\b|\bVALID\s*UP\s*TO\b)/i.test(
        l
      )
    );
    const expiryWindow =
      expiryLineIdx >= 0
        ? [lines[expiryLineIdx], lines[expiryLineIdx + 1] || ""].join(" ")
        : "";
    const latestDate =
      dates.length > 0
        ? [...dates].sort((a, b) => parseDmyTs(b) - parseDmyTs(a))[0]
        : "";
    const validTill =
      expiryWindow.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] ||
      latestDate ||
      "";
    const dlNameNoiseRe =
      /\b(?:DOB|DATE\s*OF\s*BIRTH|INDIAN|UNION|DRIVING|LICEN|KARNATAKA|TRANSPORT|SARATHI|ADDRESS|VALID|BLOOD|HOLDER|AUTHORITY|ISSUE|EXPIRY|SON\s*OF|DAUGHTER|WIFE|SIGNATURE)\b/i;
    const rawPickedDlName = pickBestLineAfterKeyword(lines, /^NAME\b/i).replace(
      /^[:\-\s.]+/,
      ""
    );
    const name =
      (rawPickedDlName && !dlNameNoiseRe.test(rawPickedDlName)
        ? rawPickedDlName
        : "") ||
      lines.find(
        (l) => /^[A-Za-z\s.]{4,32}$/.test(l) && !dlNameNoiseRe.test(l)
      ) ||
      "";
    const blood = upper.match(/\b(A|B|AB|O)[+-]\b/)?.[0] || "";
    const covList = ["MCWG", "MCWOG", "LMV", "TRANS", "3W-NT"].filter((c) =>
      new RegExp(`\\b${c}\\b`).test(upper)
    );
    const isManualBlank = lines.length === 0;
    const covBadge =
      covList.length > 0
        ? covList.join(" / ")
        : isManualBlank
          ? ""
          : "LMV / MCWG";

    return {
      type: "dl",
      category: "vehicle",
      title: "Driving Licence",
      issuer: dlNo.startsWith("KA") ? "KARNATAKA RTO • SARATHI" : "RTO • SARATHI",
      holderName: isManualBlank ? "" : name || "Licence Holder",
      primaryNumber: dlNo,
      maskedNumber: dlNo ? maskKeepLast4(dlNo, "•") : "",
      expiryDate: validTill || undefined,
      badge: covBadge || "DL",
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

  // 5. Vehicle RC check (DigiLocker A4, New Indian Union Chip RC, & Classic FORM-23A Smart Card)
  const regMatch = upper.match(
    /\b((?!(?:TO|IN|ON|AT|BY|OF|NO|ID)\b)[A-Z]{2})\s?(\d{1,2})\s?(?!(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b)([A-Z]{1,3})\s?(\d{4})\b/
  );
  const regHasValidState = Boolean(regMatch && INDIAN_RTO_STATES.test(regMatch[1]));
  const looksLikeTollOrChallan = /\b(FASTAG|TOLL\s*PLAZA|TOLL\s*RECEIPT|CHALLAN|PARKING\s*RECEIPT|FUEL\s*BILL)\b/.test(
    upper
  );
  const hasRcHeader =
    /\b(REGISTRATION\s*CERT|CERTIFICATE\s*OF\s*REGISTRATION|FORM-?23A?|PARIVAHAN|VIRTUAL\s*RC|REGISTERING\s*AUTHORITY)\b/.test(
      upper
    );
  const rcTechCueCount = [
    /\bCHAS+IS\b/,
    /\bENGINE\.?\s*NO\b/,
    /\bFUEL\s*TYPE\b/,
    /\bMAKER'?S?\s*NAME\b/,
    /\bMODEL\s*NAME\b/,
    /\bVEHICLE\s*CLASS\b/,
    /\bUNLADEN\b/,
    /\bCUBIC\s*CAP/,
    /\bREGN\.?\s*(?:NO|NUMBER|DATE)\b/,
  ].filter((rx) => rx.test(upper)).length;
  if (
    preferredType === "rc" ||
    (!isMotorIns &&
      !isHealthTpa &&
      !looksLikeFinancialOrBill &&
      !looksLikeTollOrChallan &&
      !/DRIVING/.test(upper) &&
      (hasRcHeader || rcTechCueCount >= 2 || (regHasValidState && rcTechCueCount >= 1)))
  ) {
    const anyDateRe = /\b\d{2}[-/](?:[A-Za-z]{3}|\d{2})[-/]\d{4}\b/;
    const findDateAfter = (kw: RegExp): string => {
      const val = pickBestLineAfterKeyword(lines, kw);
      const m = val.match(anyDateRe);
      if (m) return m[0];
      // Check fullText inline (handles 2-column cards)
      const inline = fullText.match(new RegExp(`${kw.source}[^\\n\\r]{0,20}?(${anyDateRe.source})`, "i"));
      return inline?.[1] || "";
    };
    const cleanVal = (raw: string): string =>
      raw
        .replace(/\b(?:MFR|CLASS|COLOUR|COLOR|O\.?SL\.?NO|S\/W\/D|OWNER\s*SNO|CUBIC\s*CAP|ENGINE|UNLADEN|SEATING|CC)\b.*$/i, "")
        .replace(/^[:\-\s.]+|[:\-\s]+$/g, "")
        .trim();

    const regNo = regMatch?.[0]?.replace(/\s+/g, "") || "";
    const isAlnumId = (tok: string, minLen: number) =>
      tok.length >= minLen &&
      tok.length <= 20 &&
      /\d/.test(tok) &&
      !/^(?:COLOUR|COLOR|CHASSIS|ENGINE|NUMBER|CLASS|MOTOR|SILVER|OWNER|SERIAL|PETROL|DIESEL)$/i.test(
        tok
      );

    const chassisByLabel = (() => {
      const idx = lines.findIndex((l) => /[CG]HAS+[I1]S/i.test(l));
      if (idx === -1) return "";
      const after = lines[idx]
        .replace(/^.*?[CG]HAS+[I1]S\.?\s*(?:NO|NUMBER)?[:\-\s.]*/i, "")
        .split(/\bENGINE\b/i)[0]
        .trim();
      const inlineTok = after.split(/\s+/)[0]?.replace(/[^A-Za-z0-9]/g, "") || "";
      if (isAlnumId(inlineTok, 10)) return inlineTok.toUpperCase();
      for (let j = idx + 1; j < Math.min(lines.length, idx + 3); j++) {
        const nextTok = lines[j].split(/\s+/)[0]?.replace(/[^A-Za-z0-9]/g, "") || "";
        if (isAlnumId(nextTok, 10)) return nextTok.toUpperCase();
      }
      return "";
    })();
    const chassis =
      chassisByLabel ||
      upper.match(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{17}\b/)?.[0] ||
      "";
    const engineByLabel = (() => {
      const idx = lines.findIndex((l) => /ENG[I1]N[E3]?/i.test(l));
      if (idx === -1) return "";
      const after = lines[idx]
        .replace(/^.*?ENG[I1]N[E3]?\s*(?:\/\s*MOTOR)?\.?\s*(?:NO|NUMBER)?[:\-\s.]*/i, "")
        .split(/\b(?:CLASS|COLOUR|COLOR|CUBIC|MFR)\b/i)[0]
        .trim();
      const inlineTok = after.split(/\s+/)[0]?.replace(/[^A-Za-z0-9]/g, "") || "";
      if (isAlnumId(inlineTok, 6)) return inlineTok.toUpperCase();
      for (let j = idx + 1; j < Math.min(lines.length, idx + 4); j++) {
        const words = lines[j].split(/\s+/);
        for (const w of words) {
          const tok = w.replace(/[^A-Za-z0-9]/g, "");
          if (isAlnumId(tok, 6) && tok.toUpperCase() !== chassis) {
            return tok.toUpperCase();
          }
        }
      }
      return "";
    })();
    const engine = engineByLabel || "";
    const isBadOwnerLine = (s: string) =>
      /\b(?:SERIAL|SNO|INDIVIDUAL|SON|WIFE|DAUGHTER|CHASSIS|ENGINE|FUEL|PETROL|DIESEL|EMISSION|ADDRESS|ISSUED|VALIDITY|NUMBER|DATE|OWNER\s*DETAILS|VIRTUAL)\b/i.test(
        s
      ) || /^\d+$/.test(s.trim());

    const ownerNameIdx = lines.findIndex((l) =>
      /[O0]WNER\s*NA[MN]E|OWNERNAME|^\s*NAME\b/i.test(l)
    );
    let owner = "";
    if (ownerNameIdx >= 0) {
      const inline = cleanVal(
        lines[ownerNameIdx].replace(/^.*?([O0]WNER\s*NA[MN]E|OWNERNAME|\bNAME)[:\-\s.]*/i, "")
      );
      if (inline.length >= 3 && !isBadOwnerLine(inline)) {
        owner = inline;
      } else {
        for (let j = ownerNameIdx + 1; j < Math.min(lines.length, ownerNameIdx + 3); j++) {
          const cand = cleanVal(lines[j]);
          if (cand.length >= 3 && !isBadOwnerLine(cand)) {
            owner = cand;
            break;
          }
        }
      }
    }
    // Fallback for Chip RC / mParivahan when "Owner Name" label is garbled: line right above "Son / Daughter / Wife of"
    if (!owner) {
      const relIdx = lines.findIndex((l) =>
        /SON\s*\/\s*(?:DAUGHTER\s*\/\s*)?WIFE|S\s*\/\s*W\s*\/\s*D|S\/W\/D/i.test(l)
      );
      if (relIdx > 0) {
        const prev = cleanVal(lines[relIdx - 1]).replace(/^NAME[:\-\s.]*/i, "").trim();
        if (prev.length >= 3 && !isBadOwnerLine(prev) && /^[A-Za-z][A-Za-z\s.]{2,40}$/.test(prev)) {
          owner = prev;
        }
      }
    }

    // Collect all dates on the card (handles DD/MM/YYYY, DD-MM-YYYY, DD-MMM-YYYY)
    const allRcDates = fullText.match(new RegExp(anyDateRe.source, "g")) || [];
    const labeledRegDate = findDateAfter(
      /(?:REG\.?\s*DATE|REGN\.?\s*DATE|DATE\s*OF\s*REGN\.?|REGISTRATION\s*DATE)/i
    );
    const labeledValidity =
      findDateAfter(/(?:REG\/FC\s*UPTO|REG\.?\s*UPTO|REGN\.?\s*VALIDITY\*?|FITNESS\s*(?:CERTIFICATE\s*)?VALID\s*UP\s*TO)/i) ||
      findDateAfter(/TAX\s*(?:VALID\s*)?UP\s*TO/i);

    // On 3-column header rows (Chip RC: Regn No | Date of Regn | Regn Validity),
    // the row underneath holds [regDate, validity] in order.
    const regDate =
      labeledRegDate && labeledRegDate !== labeledValidity
        ? labeledRegDate
        : allRcDates[0] || labeledRegDate || "";
    const validUpto =
      labeledValidity && labeledValidity !== regDate
        ? labeledValidity
        : allRcDates.find((d) => d !== regDate) || labeledValidity || "";

    const modelIdx = lines.findIndex((l) => /(?:VEHICLE\s*)?MODEL(?:\s*NAME)?\b/i.test(l));
    let model = "";
    if (modelIdx >= 0) {
      const afterModel = lines[modelIdx]
        .replace(/^.*?(?:VEHICLE\s*)?MODEL(?:\s*NAME)?\b[:\-\s.]*/i, "")
        .replace(/\b(?:VEHICLE\s*COLOR|COLOUR|COLOR|BODY|NO\.?\s*OF\s*CYL|UNLADEN|SEATING|MFR|CLASS)\b.*$/i, "")
        .replace(/^[:\-\s.]+|[:\-\s]+$/g, "")
        .trim();
      if (afterModel.length >= 2 && !/^(?:NAME|NO|NUMBER)$/i.test(afterModel)) {
        model = afterModel;
      } else if (modelIdx + 1 < lines.length) {
        const nextModel = lines[modelIdx + 1]
          .replace(/\b(?:VEHICLE\s*COLOR|COLOUR|COLOR|BODY|NO\.?\s*OF\s*CYL|UNLADEN|SEATING|REGISTRATION\s*DATE)\b.*$/i, "")
          .replace(/^[:\-\s.]+|[:\-\s]+$/g, "")
          .trim();
        if (nextModel.length >= 2 && !/^(?:NAME|NO|NUMBER)$/i.test(nextModel)) {
          model = nextModel;
        }
      }
    }

    const authority = cleanVal(
      pickBestLineAfterKeyword(lines, /ISSUING\s*AUTHORITY|REGISTERING\s*AUTHORITY/i)
    );

    const badge = /DIGILOCKER/i.test(upper)
      ? "DigiLocker"
      : /FORM-?23A?/i.test(upper)
      ? "FORM-23A"
      : "RTO Smart";

    const isManualBlank = lines.length === 0;
    const formattedRegNo = regNo ? formatVehicleReg(regNo) : "";

    return {
      type: "rc",
      category: "vehicle",
      title: isManualBlank ? "" : model ? `${model} RC` : "Vehicle RC",
      issuer: authority || (regNo.startsWith("KA") ? "KARNATAKA RTO • PARIVAHAN" : "PARIVAHAN • REGISTRATION CERTIFICATE"),
      holderName: isManualBlank ? "" : owner || "Vehicle Owner",
      primaryNumber: formattedRegNo,
      maskedNumber: formattedRegNo,
      expiryDate: validUpto || undefined,
      badge,
      statusLabel: formattedRegNo ? "Verified" : "Check Number",
      ocrSource: "ocr",
      fields: [
        { key: "reg_no", label: "Registration Number", value: formattedRegNo, confidence: formattedRegNo ? "checksum_ok" : "review" },
        { key: "reg_date", label: "Date of Registration", value: regDate, confidence: regDate ? "checksum_ok" : "review" },
        { key: "valid_upto", label: "Validity", value: validUpto, confidence: validUpto ? "checksum_ok" : "review" },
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

  if (
    preferredType === "bank" ||
    (!isMotorIns &&
      !isHealthTpa &&
      hasBankAccountClues &&
      preferredType !== "card")
  ) {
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

  // 6. Credit / Debit Card check (never hijack Aadhaar / PUC / Vehicle / Govt IDs unless preferredType === "card")
  const hasAadhaarSignals =
    /\b(AADHAAR|UIDAI|UNIQUE\s*IDENTIFICATION|MERA\s*AADHAAR)\b/.test(upper) ||
    /\bVID\s*[:\-]?\s*\d{4}/.test(upper);
  const hasNonCardDocSignals =
    /\b(POLLUTION|PUCC|EMISSION|PARIVAHAN|VAHAN|DRIVING\s*LICEN[CS]E|PASSPORT|ELECTION|INCOME\s*TAX|INSURANCE|POLICY)\b/.test(
      upper
    );
  const cardDigits = findCardNumber(lines);
  const expiryMatch = fullText.match(/(?<!\d[/-])\b(0[1-9]|1[0-2])\s?[/-]\s?(\d{2}(?!\d)|\d{4})\b/);
  const hasCardKeywords = /\b(VISA|MASTERCARD|RUPAY|AMEX|CREDIT|DEBIT|VALID\s*THRU|EXPIRES|PLATINUM|REGALIA|MILLENNIA|CORAL)\b/.test(
    upper
  );
  const hasKnownCardBin = Boolean(
    cardDigits && detectCardNetwork(cardDigits) !== "Card"
  );
  const hasCardBank = Boolean(detectBankName(upper));
  const strongCardEvidence =
    (hasCardKeywords && (Boolean(cardDigits) || Boolean(expiryMatch))) ||
    (Boolean(cardDigits) &&
      luhnValidate(cardDigits) &&
      hasKnownCardBin &&
      (Boolean(expiryMatch) || hasCardBank));

  if (
    preferredType === "card" ||
    (!isMotorIns &&
      !isHealthTpa &&
      !hasNonCardDocSignals &&
      preferredType !== "aadhaar" &&
      !(hasAadhaarSignals && !hasCardKeywords) &&
      strongCardEvidence)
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
    const isManualBlank = lines.length === 0;
    const digitNetwork = digits ? detectCardNetwork(digits) : "";
    const network =
      textNetwork ||
      (digitNetwork && digitNetwork !== "Card" ? digitNetwork : isManualBlank ? "" : "Card");
    const cvvMatch = upper.match(/\b(?:CVV|CVC)\s*[:-]?\s*(\d{3,4})\b/);
    const cvvFound = cvvMatch?.[1] || "";
    const bank = detectBankName(upper);
    const titlePrefix = [bank, network].filter(Boolean).join(" ");
    const formatted = digits.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
    const detectedHolder = lines.find(
      (l) =>
        /^[A-Z\s]{4,28}$/.test(l) &&
        !/VISA|MASTERCARD|RUPAY|VALID|THRU|DEBIT|CREDIT|BANK|PLATINUM|SIGNATURE|INDIA|INTERNATIONAL/.test(
          l
        )
    );

    return {
      type: "card",
      category: "finance",
      title: isManualBlank
        ? ""
        : titlePrefix
          ? `${titlePrefix} Card`
          : "Bank Card",
      issuer: bank ? `${bank} • BANK CARD` : "BANK CARD • CONTACTLESS",
      holderName: isManualBlank ? "" : detectedHolder || "Cardholder",
      primaryNumber: formatted,
      maskedNumber: digits ? maskCard(digits) : "•••• •••• •••• ••••",
      expiryDate: expiry || undefined,
      badge: (network || "CARD").toUpperCase(),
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
          confidence: network ? "checksum_ok" : "review",
        },
      ],
    };
  }

  // 7. Aadhaar OCR fallback (PVC, e-Aadhaar, Masked Aadhaar & 16-digit VID)
  const aadhaarMatch = fullText.match(/\b\d{4}\s?\d{4}\s?\d{4}(?!\s?\d{4}\b)\b/);
  const maskedAadhaarMatch = upper.match(/\b[X*]{4}\s?[X*]{4}\s?(\d{4})\b/);
  const vidMatch = upper.match(/\bVID\s*[:\-]?\s*(\d{4}\s?\d{4}\s?\d{4}\s?\d{4})\b/);
  const rawAadhaarCandidate = aadhaarMatch?.[0]?.replace(/\s+/g, "") || "";
  const aadhaarChecksumValid = rawAadhaarCandidate ? verhoeffValidate(rawAadhaarCandidate) : false;
  const hasExplicitAadhaarContext =
    /AADHAAR|UNIQUE\s*IDENTIFICATION|UIDAI|MERA\s*AADHAAR|ENROLMENT/.test(upper) ||
    Boolean(vidMatch);
  const hasAadhaarSupportingCue = /\b(GOVERNMENT\s*OF\s*INDIA|DOB|YOB|YEAR\s*OF\s*BIRTH|MALE|FEMALE|TRANSGENDER|ADDRESS|S\/O|D\/O|W\/O)\b/.test(
    upper
  );
  if (
    preferredType === "aadhaar" ||
    (!isMotorIns &&
      !isHealthTpa &&
      !looksLikeFinancialOrBill &&
      (hasExplicitAadhaarContext ||
        (aadhaarChecksumValid && hasAadhaarSupportingCue) ||
        (Boolean(maskedAadhaarMatch) && hasAadhaarSupportingCue)))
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
      /GOVERNMENT|INDIA|UNIQUE|IDENTIFICATION|AUTHORITY|AADHAAR|MERA|PEHCHAN|MALE|FEMALE|DOB|YEAR OF BIRTH|ISSUE|ISSUED|DETAILS AS ON|DOWNLOAD|ADDRESS|HELP|PROOF|CITIZENSHIP|VERIFICATION|AUTHENTICATION|SCANNING|OFFLINE|XML|SHOULD BE USED|WWW\.|UIDAI|ENROLMENT|SIGNATURE|NOT VERIFIED|INFORMATION|MAADHAAR|BIOMETRICS|CONSENT|ENTITIES|OBLIGATED|SERVICES|VIRTUAL|YEARS|EQUALLY|LETTER|FORMS|UPDATE|EMAIL|MOBILE|SECURE|LOCK|UNLOCK|YOUR AADHAAR|GALLI|LANE|ROAD|STREET|NEAR|COLONY|NAGAR|LAYOUT|CROSS|SECTOR|TALUK|DIST|PARK|AVENUE|FLOOR|CHOWK/i;
    const dobIdx = lines.findIndex(
      (l) => /DOB|BIRTH|\d{2}[-/]\d{2}[-/]\d{4}/i.test(l) && !/ISSUED|DETAILS/i.test(l)
    );
    const extractLeadingName = (raw: string): string | null => {
      // Handle side-by-side Front+Back Aadhaar where back address/digits merge onto the same line
      const trimmed = raw.trim();
      const m = trimmed.match(/^([A-Za-z][A-Za-z.']*(?:\s+[A-Za-z][A-Za-z.']*){1,3})\b/);
      if (m && !aadhaarNoiseRe.test(m[1]) && m[1].length >= 4 && m[1].length <= 36) {
        return m[1].trim();
      }
      // Fallback: find a clean multi-word English name token sequence inside the line
      const inner = trimmed.match(/\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-zA-Z.']*){1,3})\b/);
      if (inner && !aadhaarNoiseRe.test(inner[1]) && inner[1].length >= 4 && inner[1].length <= 36) {
        return inner[1].trim();
      }
      return null;
    };

    const nameNearDob =
      dobIdx > 0
        ? lines
            .slice(Math.max(0, dobIdx - 3), dobIdx)
            .reverse()
            .map(extractLeadingName)
            .find(Boolean)
        : undefined;
    const isManualBlank = lines.length === 0;
    const extractedName = isManualBlank
      ? ""
      : nameNearDob ||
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
        ...(isManualBlank || extractedAddress
          ? [{ key: "address", label: "Address", value: extractedAddress, confidence: "review" as const }]
          : []),
      ],
    };
  }

  // 7b. Voter ID (EPIC Card — both classic & newer colored/barcode formats)
  const cleanQrEpic = (qrText || "").trim().toUpperCase().replace(/\s+/g, "");
  const qrEpicMatch = /^[A-Z]{3}\d{7}$/.test(cleanQrEpic) ? cleanQrEpic : "";
  const strictEpicMatch = upper.match(/\b([A-Z]{3})\s?(\d{7})\b/);
  const fuzzyEpicMatch = !strictEpicMatch
    ? upper.match(/(?:^|[^A-Z])([A-Z]{3})\s*([0-9OSIZB]{7})(?![0-9A-Z])/)
    : null;
  const fuzzyEpicCandidate = fuzzyEpicMatch
    ? `${fuzzyEpicMatch[1]}${fuzzyEpicMatch[2]
        .replace(/O/g, "0")
        .replace(/S/g, "5")
        .replace(/I/g, "1")
        .replace(/Z/g, "2")
        .replace(/B/g, "8")}`
    : "";
  const isLikelyEpicPrefix =
    fuzzyEpicCandidate &&
    !/^(?:THE|AND|FOR|NOT|IND|GOV|PIC)\d{7}$/.test(fuzzyEpicCandidate);

  const hasVoterExplicitContext =
    /ELECTION\s*COMMISSION|ELECTOR'?S?\s*PHOTO|ELECTOR'?S?\s*NAME|EPIC\s*NO|VOTER\s*ID|ELECTORAL\s*ROLL|ASSEMBLY\s*CONSTITUENCY/.test(
      upper
    );
  const hasVoterSupportingCue =
    /\b(ELECTION|ELECTOR|FATHER'?S?\s*NAME|HUSBAND'?S?\s*NAME|CONSTITUENCY|PART\s*NO|AGE|GENDER|SEX|DOB)\b/.test(
      upper
    );

  const epicNo =
    qrEpicMatch ||
    (strictEpicMatch ? `${strictEpicMatch[1]}${strictEpicMatch[2]}` : "") ||
    (hasVoterExplicitContext && isLikelyEpicPrefix ? fuzzyEpicCandidate : "");

  if (
    !isMotorIns &&
    !isHealthTpa &&
    !looksLikeFinancialOrBill &&
    (Boolean(qrEpicMatch) ||
      hasVoterExplicitContext ||
      (Boolean(strictEpicMatch) && hasVoterSupportingCue))
  ) {
    const cleanVoterVal = (s: string) =>
      s
        .replace(/\bEPIC\b/gi, "")
        .replace(/^[:\-\s.]+|[:\-\s.]+$/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();

    const extractVoterField = (
      matchLine: (l: string) => boolean,
      stripLabel: (l: string) => string
    ): string => {
      for (let i = 0; i < lines.length; i++) {
        if (!matchLine(lines[i])) continue;
        const inline = cleanVoterVal(stripLabel(lines[i]));
        if (inline.length >= 2 && /[A-Za-z]/.test(inline)) return inline;
        if (i + 1 < lines.length) {
          const next = cleanVoterVal(lines[i + 1]);
          if (next.length >= 2 && /[A-Za-z]/.test(next)) return next;
        }
      }
      return "";
    };

    const name = extractVoterField(
      (l) =>
        /(?:ELECTOR'?S?\s*NAME|\bNAME)\b/i.test(l) &&
        !/FATHER|HUSBAND|MOTHER/i.test(l),
      (l) => l.replace(/^.*?(?:ELECTOR'?S?\s*NAME|\bNAME)\b[:\-\s]*/i, "")
    );
    const relation = extractVoterField(
      (l) => /(?:FATHER'?S?|HUSBAND'?S?|MOTHER'?S?)\s*(?:NAME)?\b/i.test(l),
      (l) =>
        l.replace(
          /^.*?(?:FATHER'?S?|HUSBAND'?S?|MOTHER'?S?)\s*(?:NAME)?\b[:\-\s]*/i,
          ""
        )
    );
    const dob = fullText.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0] || "";
    const gender = /FEMALE/i.test(fullText) ? "Female" : /MALE/i.test(fullText) ? "Male" : "";

    return {
      type: "other",
      category: "identity",
      title: "Voter ID",
      issuer: "ELECTION COMMISSION OF INDIA",
      holderName: name || "Elector",
      primaryNumber: epicNo,
      maskedNumber: epicNo ? `${epicNo.slice(0, 3)}••••${epicNo.slice(-3)}` : "••••",
      badge: "EPIC",
      statusLabel: epicNo ? "Verified" : "Check Number",
      ocrSource: qrEpicMatch ? "qr" : "ocr",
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
  if (
    !isMotorIns &&
    !isHealthTpa &&
    !looksLikeFinancialOrBill &&
    /\bABHA\b|AYUSHMAN\s*BHARAT|HEALTH\s*ACCOUNT|NATIONAL\s*HEALTH\s*AUTHORITY/.test(upper)
  ) {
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

  // 7d. PUC Certificate (Pollution Under Control / PUCC)
  if (
    !isMotorIns &&
    !isHealthTpa &&
    /\b(POLLUTION(?:\s*UNDER\s*(?:CONTROL|CHECK))?|PUCC?|EMISSION\s*TEST|FORM\s*59A?)\b/.test(upper)
  ) {
    const pucVehRx =
      /\b((?!(?:TO|IN|ON|AT|BY|OF|NO|ID)\b)[A-Z]{2}[\s-]*\d{1,2}[\s-]*(?!(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b)[A-Z]{1,3}[\s-]*\d{4}|\d{2}[\s-]*BH[\s-]*\d{4}[\s-]*[A-Z]{1,2})\b/i;
    const regLabeled = pickBestLineAfterKeyword(
      lines,
      /(?:VEHICLE|REG(?:ISTRATION)?|REGN\.?)\s*(?:NO|NUMBER)\b/i
    );
    const rawRegMatch = regLabeled.toUpperCase().match(pucVehRx) || upper.match(pucVehRx);
    const regNo = rawRegMatch ? formatVehicleReg(rawRegMatch[1]) : "";
    const certNo = pickBestLineAfterKeyword(lines, /PUCC?\s*NO|CERT(?:IFICATE)?\s*NO|SL\.?\s*NO/i)
      .replace(/^[:\-\s.]+|[:\-\s.]+$/g, "")
      .trim();
    const pucDateRx = /\b\d{2}[-/](?:[A-Za-z]{3}|\d{2})[-/]\d{4}\b/;
    const validLine = pickBestLineAfterKeyword(
      lines,
      /VALID\s*(?:UPTO|UP\s*TO|TILL|DATE)|EXPIR(?:Y|ES)\s*DATE/i
    );
    const allDates = fullText.match(new RegExp(pucDateRx.source, "g")) || [];
    const validUpto =
      validLine.match(pucDateRx)?.[0] ||
      allDates[allDates.length - 1] ||
      "";
    const customerName = pickBestLineAfterKeyword(lines, /CUSTOMER\s*NAME|OWNER\s*NAME/i)
      .replace(/^[:\-\s.]+|[:\-\s.]+$/g, "")
      .trim();

    const isManualBlank = lines.length === 0;

    return {
      type: "other",
      category: "vehicle",
      title: "PUC Certificate",
      issuer: "EMISSION TESTING CENTRE",
      holderName: isManualBlank ? "" : customerName || regNo || "Vehicle",
      primaryNumber: certNo || regNo,
      maskedNumber: regNo || certNo || "PUC",
      expiryDate: validUpto || undefined,
      badge: "PUC",
      statusLabel: validUpto ? `Valid ${validUpto}` : "Check Expiry",
      ocrSource: "ocr",
      fields: [
        { key: "reg_no", label: "Vehicle Reg No", value: regNo, confidence: regNo ? "checksum_ok" : "review" },
        ...(certNo || isManualBlank ? [{ key: "cert_no", label: "Certificate No", value: certNo, confidence: "review" as const }] : []),
        { key: "valid_upto", label: "Valid Upto", value: validUpto, confidence: validUpto ? "checksum_ok" : "review" },
      ],
    };
  }

  // 7e. Vehicle / Motor Insurance Policy (PDF or Image)
  if (isMotorIns) {
    const MONTHS: Record<string, string> = {
      JAN: "01", JANUARY: "01",
      FEB: "02", FEBRUARY: "02",
      MAR: "03", MARCH: "03",
      APR: "04", APRIL: "04",
      MAY: "05",
      JUN: "06", JUNE: "06",
      JUL: "07", JULY: "07",
      AUG: "08", AUGUST: "08",
      SEP: "09", SEPT: "09", SEPTEMBER: "09",
      OCT: "10", OCTOBER: "10",
      NOV: "11", NOVEMBER: "11",
      DEC: "12", DECEMBER: "12",
    };
    const normYear = (y: string) => (y.length === 2 ? `20${y}` : y);
    const normalizeDateToken = (raw: string): string => {
      const numMatch = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
      if (numMatch) return `${numMatch[1]}/${numMatch[2]}/${numMatch[3]}`;
      const monMatch = raw
        .toUpperCase()
        .match(/^(\d{1,2})(?:ST|ND|RD|TH)?[-\s]+([A-Z]{3,9})[-\s,]+(\d{2}|\d{4})$/);
      if (monMatch && MONTHS[monMatch[2]]) {
        return `${monMatch[1].padStart(2, "0")}/${MONTHS[monMatch[2]]}/${normYear(monMatch[3])}`;
      }
      const ydmMatch = raw
        .toUpperCase()
        .match(/^(\d{4})[-\s]+(\d{1,2})(?:ST|ND|RD|TH)?[-\s]+([A-Z]{3,9})$/);
      if (ydmMatch && MONTHS[ydmMatch[3]]) {
        return `${ydmMatch[2].padStart(2, "0")}/${MONTHS[ydmMatch[3]]}/${ydmMatch[1]}`;
      }
      const mdyMatch = raw
        .toUpperCase()
        .match(/^([A-Z]{3,9})\s+(\d{1,2})(?:ST|ND|RD|TH)?,?\s+(\d{2}|\d{4})$/);
      if (mdyMatch && MONTHS[mdyMatch[1]]) {
        return `${mdyMatch[2].padStart(2, "0")}/${MONTHS[mdyMatch[1]]}/${normYear(mdyMatch[3])}`;
      }
      return "";
    };
    const extractDatesFromText = (txt: string): Array<{ formatted: string; ts: number }> => {
      const monthNames = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
      const dateRx = new RegExp(
        `\\b(?:\\d{2}[-/]\\d{2}[-/]\\d{4}|\\d{4}\\s+\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthNames})|\\d{1,2}(?:st|nd|rd|th)?[-\\s]+(?:${monthNames})[-\\s,]+(?:\\d{4}|\\d{2})|(?:${monthNames})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(?:\\d{4}|\\d{2}))\\b`,
        "gi"
      );
      const matches = txt.match(dateRx) || [];
      const seen = new Set<string>();
      const out: Array<{ formatted: string; ts: number }> = [];
      for (const m of matches) {
        const cleaned = m
          .replace(/^(\d{1,2})([A-Za-z]+)/, "$1 $2")
          .replace(/([A-Za-z]+),?\s*(\d{2,4})/, "$1 $2")
          .replace(/\s+/g, " ")
          .trim();
        const fmt = normalizeDateToken(cleaned);
        if (!fmt || seen.has(fmt)) continue;
        seen.add(fmt);
        const [dd, mm, yyyy] = fmt.split("/").map(Number);
        const ts = new Date(yyyy, mm - 1, dd).getTime();
        if (!Number.isNaN(ts)) out.push({ formatted: fmt, ts });
      }
      return out;
    };

    const INSURER_LIST: Array<[RegExp, string]> = [
      [/ICICI\s*LOMBARD/i, "ICICI Lombard"],
      [/HDFC\s*ERGO/i, "HDFC ERGO"],
      [/\bACKO\b/i, "ACKO General"],
      [/GO\s*DIGIT|DIGIT\s*GENERAL/i, "Go Digit"],
      [/BAJAJ\s*ALLIANZ/i, "Bajaj Allianz"],
      [/TATA\s*AIG/i, "Tata AIG"],
      [/SBI\s*GENERAL/i, "SBI General"],
      [/RELIANCE\s*GENERAL/i, "Reliance General"],
      [/KOTAK\s*(?:MAHINDRA\s*)?GENERAL/i, "Kotak General"],
      [/CHOLA(?:MANDALAM)?\s*MS/i, "Cholamandalam MS"],
      [/ROYAL\s*SUNDARAM/i, "Royal Sundaram"],
      [/FUTURE\s*GENERALI/i, "Future Generali"],
      [/IFFCO[\s-]*TOKIO/i, "IFFCO Tokio"],
      [/NEW\s*INDIA\s*ASSURANCE/i, "New India Assurance"],
      [/ORIENTAL\s*INSURANCE/i, "Oriental Insurance"],
      [/UNITED\s*INDIA\s*INSURANCE/i, "United India Insurance"],
      [/NATIONAL\s*INSURANCE/i, "National Insurance"],
      [/LIBERTY\s*GENERAL/i, "Liberty General"],
      [/MAGMA\s*HDI/i, "Magma HDI"],
      [/UNIVERSAL\s*SOMPO/i, "Universal Sompo"],
      [/ZUNO|EDELWEISS\s*GENERAL/i, "Zuno General"],
    ];
    const isManualBlank = lines.length === 0;
    const insurer = isManualBlank
      ? ""
      : INSURER_LIST.find(([rx]) => rx.test(fullText))?.[1] || "Motor Insurance";

    // Policy number: check lines near Policy No / Certificate No, excluding GSTIN/UIN/CIN/Reg and dates
    const pickPolicyToken = (txt: string): string => {
      const candidates = [
        txt.match(/\b\d{6,14}(?:\s+\d{2,4}){1,3}\b/)?.[0],
        txt.match(/\b(?=[A-Z0-9/-]{7,32}\b)(?=.*\d)[A-Z0-9]+(?:[/-][A-Z0-9]+)+\b/i)?.[0],
        txt.match(/\b(?=[A-Z0-9]{8,24}\b)(?=.*\d)[A-Z0-9]+\b/i)?.[0],
      ].filter((t): t is string => Boolean(t));
      for (const tok of candidates) {
        if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(tok)) continue;
        if (/^(GSTIN|IRDAI|UIN|CIN|PAN)/i.test(tok)) continue;
        return tok.toUpperCase();
      }
      return "";
    };
    let policyNo = "";
    for (let i = 0; i < lines.length; i++) {
      if (/(?:POLICY|CERTIFICATE|COVER\s*NOTE)\s*(?:NO|NUMBER|#)/i.test(lines[i])) {
        const sameLine = lines[i].replace(
          /^.*?(?:POLICY|CERTIFICATE|COVER\s*NOTE)\s*(?:NO|NUMBER|#)[:.\s-]*/i,
          ""
        );
        const tok =
          pickPolicyToken(sameLine) ||
          pickPolicyToken(lines[i + 1] || "");
        if (tok) {
          policyNo = tok;
          break;
        }
      }
    }
    if (!policyNo) {
      const fallbackTok = upper.match(
        /\b(?=[A-Z0-9/-]{10,30}\b)(?=.*\d)(?!2[0-9][A-Z]{5}\d{4}[A-Z])[A-Z0-9]+(?:[/-][A-Z0-9]+){1,4}\b/
      )?.[0];
      if (fallbackTok) policyNo = fallbackTok;
    }

    // Coverage Type: Comprehensive / Third Party / Standalone OD
    let coverageType = "Comprehensive";
    if (
      /\b(THIRD\s*PARTY\s*(?:ONLY|PLAN)|LIABILITY\s*ONLY(?:\s*POLICY)?|ACT\s*ONLY|TP\s*ONLY)\b/i.test(
        fullText
      ) &&
      !/\b(COMPREHENSIVE|PACKAGE\s*POLICY|OWN\s*DAMAGE\s*PREMIUM|BUMPER\s*TO\s*BUMPER|ZERO\s*DEP)\b/i.test(
        fullText
      )
    ) {
      coverageType = "Third Party";
    } else if (/\b(STANDALONE\s*OWN\s*DAMAGE|SAOD|OWN\s*DAMAGE\s*ONLY)\b/i.test(fullText)) {
      coverageType = "Standalone OD";
    }

    // Spatial 2D box date lookup for visual policy cards (e.g. ACKO Policy Starts / OD Expires / TP Expires)
    const extractSpatialBoxDates = (labelRx: RegExp): Array<{ formatted: string; ts: number }> => {
      if (!pdfPages || pdfPages.length === 0) return [];
      for (const pg of pdfPages) {
        // Find items or same-row phrases matching the label
        const rowMap = new Map<number, typeof pg.items>();
        for (const it of pg.items) {
          const yb = Math.round(it.y / 4) * 4;
          const arr = rowMap.get(yb) || [];
          arr.push(it);
          rowMap.set(yb, arr);
        }
        for (const [yb, rowItems] of rowMap.entries()) {
          const sortedRow = [...rowItems].sort((a, b) => a.x - b.x);
          const rowText = sortedRow.map((i) => i.text).join(" ");
          if (!labelRx.test(rowText)) continue;
          // Narrow down to the matching word/cluster in that row
          const anchor =
            sortedRow.find((it) => labelRx.test(it.text)) ||
            sortedRow.find((it) => {
              const firstWord = labelRx.source.split("\\s")[0].replace(/[^A-Z]/gi, "");
              return firstWord && new RegExp(firstWord, "i").test(it.text);
            }) ||
            sortedRow[0];
          const anchorCenter = anchor.x + Math.max(anchor.w, 40) / 2;
          const minX = anchorCenter - 55;
          const maxX = anchorCenter + 55;
          const boxItems = pg.items.filter((it) => {
            const itCenter = it.x + Math.max(it.w, 10) / 2;
            return itCenter >= minX && itCenter <= maxX && it.y <= yb + 8 && it.y >= yb - 110;
          });
          boxItems.sort((a, b) => (Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x));
          const boxText = boxItems.map((i) => i.text).join(" ");
          const found = extractDatesFromText(boxText);
          if (found.length > 0) return found;
        }
      }
      return [];
    };

    // Start & End Date: check spatial boxes first, then Policy Starts / Own Damage / Period of Insurance windows
    let startDate = "";
    let endDate = "";
    let tpEndDate = "";

    const spStart = extractSpatialBoxDates(/POLICY\s*STARTS?/i);
    if (spStart.length > 0) {
      startDate = spStart[0].formatted;
    }
    const spOd = extractSpatialBoxDates(/OWN\s*DAMAGE\s*EXPIRES?/i);
    if (spOd.length > 0) {
      spOd.sort((a, b) => a.ts - b.ts);
      endDate = spOd[spOd.length - 1].formatted;
    }
    if (!endDate) {
      const spPolicyExp = extractSpatialBoxDates(/POLICY\s*EXPIRES?/i);
      if (spPolicyExp.length > 0) {
        spPolicyExp.sort((a, b) => a.ts - b.ts);
        endDate = spPolicyExp[spPolicyExp.length - 1].formatted;
      }
    }
    const spTp = extractSpatialBoxDates(/THIRD\s*PARTY\s*EXPIRES?/i);
    if (spTp.length > 0) {
      spTp.sort((a, b) => a.ts - b.ts);
      tpEndDate = spTp[spTp.length - 1].formatted;
    }

    for (let i = 0; i < lines.length; i++) {
      if (!startDate && /^(?:POLICY\s*STARTS?|START\s*DATE)\b/i.test(lines[i])) {
        const win = [lines[i], lines[i + 1] || "", lines[i + 2] || "", lines[i + 3] || ""].join(" ");
        const d = extractDatesFromText(win)[0];
        if (d) startDate = d.formatted;
      }
      if (
        (!startDate || !endDate) &&
        /^(?:OWN\s*DAMAGE(?:\s*(?:EXPIRES?|VALIDITY|COVER|PERIOD))?|PERIOD\s*OF\s*INSURANCE\s*\(?\s*OWN(?:\s*DAMAGE)?|OWN\s*DAMAGE\s+FROM\b)/i.test(
          lines[i]
        )
      ) {
        const odLine = lines[i].split(
          /(?:PERIOD\s*OF\s*INSURANCE\s*\(?\s*LIABILITY|THIRD[\s-]*PARTY)/i
        )[0];
        const hasInlineTp = odLine.length < lines[i].length;
        const s1 =
          hasInlineTp || /(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i + 1] || "")
            ? ""
            : lines[i + 1] || "";
        const s2 =
          hasInlineTp || /(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i + 2] || "")
            ? ""
            : lines[i + 2] || "";
        const s3 =
          hasInlineTp || /(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i + 3] || "")
            ? ""
            : lines[i + 3] || "";
        const win = [odLine, s1, s2, s3].join(" ");
        const found = extractDatesFromText(win);
        if (found.length >= 2) {
          found.sort((a, b) => a.ts - b.ts);
          startDate = startDate || found[0].formatted;
          endDate = endDate || found[found.length - 1].formatted;
        } else if (found[0]) {
          endDate = endDate || found[0].formatted;
        }
      }
      if (
        !tpEndDate &&
        /(?:THIRD[\s-]*PARTY\s*(?:EXPIRES?|VALIDITY|COVER)|PERIOD\s*OF\s*INSURANCE\s*\(?\s*LIABILITY|TP\s*COVER\s*PERIOD|LIABILITY\s+FROM\b|LIABILITY\b.*?\bTO\b)/i.test(
          lines[i]
        )
      ) {
        const win = [lines[i], lines[i + 1] || "", lines[i + 2] || "", lines[i + 3] || ""].join(" ");
        const found = extractDatesFromText(win);
        if (found.length > 0) {
          found.sort((a, b) => a.ts - b.ts);
          tpEndDate = found[found.length - 1].formatted;
        }
      }
    }
    if (!startDate || !endDate) {
      for (let i = 0; i < lines.length; i++) {
        if (/(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i])) continue;
        if (
          /(?:PERIOD\s*OF\s*INSURANCE|POLICY\s*PERIOD|COVERAGE\s*PERIOD|RISK\s*START|VALID\s*FROM|FROM\s*\d|MIDNIGHT\s*OF)/i.test(
            lines[i]
          )
        ) {
          const lineDates = extractDatesFromText(lines[i]);
          let found = lineDates;
          if (found.length < 2) {
            const safeNext1 = /(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i + 1] || "") ? "" : lines[i + 1] || "";
            const safeNext2 = /(?:LIABILITY|THIRD[\s-]*PARTY)/i.test(lines[i + 2] || "") ? "" : lines[i + 2] || "";
            found = extractDatesFromText([lines[i], safeNext1, safeNext2].join(" "));
          }
          if (found.length >= 2) {
            found.sort((a, b) => a.ts - b.ts);
            startDate = startDate || found[0].formatted;
            // On bundled 1+3 / 1+5 policies, pick the earliest end date after startDate (OD expiry)
            const afterStart = found.filter((f) => f.ts > found[0].ts);
            endDate = endDate || (afterStart[0] || found[found.length - 1]).formatted;
            if (afterStart.length >= 2 && !tpEndDate) {
              tpEndDate = afterStart[afterStart.length - 1].formatted;
            }
            break;
          }
        }
      }
    }
    if (!endDate) {
      const explicitFrom = pickBestLineAfterKeyword(lines, /(?:START\s*DATE|FROM\s*DATE|EFFECTIVE\s*FROM)/i);
      const explicitTo = pickBestLineAfterKeyword(lines, /(?:END\s*DATE|EXPIR(?:Y|ES)|VALID\s*(?:UPTO|TILL)|TO\s*DATE)/i);
      startDate = startDate || extractDatesFromText(explicitFrom)[0]?.formatted || "";
      endDate = extractDatesFromText(explicitTo)[0]?.formatted || "";
    }
    if (!endDate) {
      const allDates = extractDatesFromText(fullText);
      if (allDates.length >= 2) {
        allDates.sort((a, b) => a.ts - b.ts);
        // Pick the latest future/recent pair
        endDate = allDates[allDates.length - 1].formatted;
        startDate = startDate || allDates[allDates.length - 2].formatted;
      } else if (allDates.length === 1) {
        endDate = allDates[0].formatted;
      }
    }

    // Vehicle registration number (supports "KA - 26 - EM - 3399", handles explicit "NA"/"NEW" on unregistered vehicles)
    const vehRegRx =
      /\b((?!(?:TO|IN|ON|AT|BY|OF|NO|ID)\b)[A-Z]{2}[\s-]*\d{1,2}[\s-]*(?!(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b)[A-Z]{1,3}[\s-]*\d{4}|\d{2}[\s-]*BH[\s-]*\d{4}[\s-]*[A-Z]{1,2})\b/i;
    const regLine = pickBestLineAfterKeyword(
      lines,
      /(?:REGISTRATION|REGN?\.?|VEHICLE|BIKE|CAR)\s*(?:NO|NUMBER)\b/i
    );
    const regExplicitlyUnassigned = /^(?:NA|N\/A|NEW|APPLIED\s*FOR|TEMP)$/i.test(regLine.trim());
    const regMatch =
      regLine.toUpperCase().match(vehRegRx) ||
      (!regExplicitlyUnassigned ? upper.match(vehRegRx) : null);
    const vehicleNumber = regMatch ? formatVehicleReg(regMatch[1]) : "";
    const dearMatch = fullText.match(/\bDear\s+([A-Z][A-Za-z.\s]{3,45}),/);
    const rawHolderCandidate = pickBestLineAfterKeyword(
      lines,
      /^(?:INSURED'?S?\s*NAME|NAME\s*OF\s*(?:THE\s*)?INSURED|PROPOSER\s*NAME|(?:BIKE|CAR|VEHICLE)\s*OWNER|NAME)\b/i
    )
      .replace(/\(GSTIN.*$/i, "")
      .replace(/\b(?:ISSUING\s*OFFICE|ADDRESS|MOBILE|EMAIL|PHONE|BIKE\s*OWNER\s*DETAILS|POLICY\s*DETAILS)\b.*$/i, "")
      .trim();
    const isNoiseHolder =
      !rawHolderCandidate ||
      !/[A-Za-z]{2,}/.test(rawHolderCandidate) ||
      /^(?:INSURED\s*VALUE|DETAILS|NA|N\/A|NONE|OWNER)$/i.test(rawHolderCandidate);
    const holderName = isManualBlank
      ? ""
      : (!isNoiseHolder ? rawHolderCandidate : "") ||
        dearMatch?.[1]?.trim() ||
        "Policy Holder";
    const defaultInsTitle = isManualBlank
      ? ""
      : /INSURANCE$/i.test(insurer)
        ? insurer
        : `${insurer} Insurance`;

    return {
      type: "insurance",
      category: "vehicle",
      title: vehicleNumber ? `${vehicleNumber} Insurance` : defaultInsTitle,
      issuer: insurer || "INSURANCE",
      holderName,
      primaryNumber: policyNo,
      maskedNumber: policyNo ? maskKeepLast4(policyNo, "•") : "Policy",
      expiryDate: endDate || undefined,
      badge: coverageType,
      statusLabel: endDate ? `Valid ${endDate}` : "Check Expiry",
      ocrSource: "ocr",
      fields: [
        {
          key: "policy_no",
          label: "Policy Number",
          value: policyNo,
          sensitive: true,
          confidence: policyNo ? "checksum_ok" : "review",
        },
        {
          key: "coverage_type",
          label: "Coverage Type",
          value: coverageType,
          confidence: "checksum_ok",
        },
        {
          key: "start_date",
          label: "Start Date",
          value: startDate,
          confidence: startDate ? "checksum_ok" : "review",
        },
        {
          key: "end_date",
          label: "End Date",
          value: endDate,
          confidence: endDate ? "checksum_ok" : "review",
        },
        {
          key: "vehicle_number",
          label: "Vehicle Number",
          value: vehicleNumber,
          confidence: vehicleNumber ? "checksum_ok" : "review",
        },
        {
          key: "insurer",
          label: "Insurer",
          value: insurer,
          confidence:
            !isManualBlank && insurer !== "Motor Insurance" ? "checksum_ok" : "review",
        },
        ...(tpEndDate && tpEndDate !== endDate
          ? [
              {
                key: "tp_end_date",
                label: "Third Party Valid Till",
                value: tpEndDate,
                confidence: "checksum_ok" as const,
              },
            ]
          : []),
      ],
    };
  }

  // 7f. Health Insurance Policy / TPA Card
  if (isHealthTpa) {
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
      category: "identity",
      title: "Health Insurance / TPA",
      issuer: "INSURANCE POLICY",
      holderName: pickBestLineAfterKeyword(lines, /INSURED|NAME|HOLDER/i) || "Policy Holder",
      primaryNumber: policyNo,
      maskedNumber: policyNo ? maskKeepLast4(policyNo, "•") : "Policy",
      expiryDate: validTill || undefined,
      badge: "Health",
      statusLabel: validTill ? `Valid ${validTill}` : "Check Policy",
      ocrSource: "ocr",
      fields: [
        { key: "policy_no", label: "Policy / Member ID", value: policyNo, sensitive: true, confidence: policyNo ? "checksum_ok" : "review" },
        { key: "valid_till", label: "Valid Till", value: validTill, confidence: validTill ? "checksum_ok" : "review" },
      ],
    };
  }

  // 8. Generic Document Fallback (mark unidentified when Auto mode couldn't match a known ID)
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
    unidentified: !preferredType,
    fields: [
      { key: "title", label: "Title / Line 1", value: lines[0] || "", confidence: "review" },
      { key: "number", label: "ID / Reference", value: lines[1] || "", confidence: "review" },
      { key: "notes", label: "Extracted Text", value: fullText.slice(0, 320), confidence: "review" },
    ],
  };
}

export const DL_COV_OPTIONS = ["MCWG", "MCWOG", "LMV", "TRANS", "3W-NT"] as const;
export const DL_BLOOD_GROUP_OPTIONS = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"] as const;
export const AADHAAR_GENDER_OPTIONS = ["Male", "Female", "Other"] as const;
export const INSURANCE_COVERAGE_OPTIONS = ["Comprehensive", "Third Party", "Own Damage"] as const;

/** Parse DL Vehicle Class strings (including OCR variants like "LMV-NT", "M/CYCL.WG", "MCWG LMV") into chip options. */
export function parseDlCovTokens(raw: string): string[] {
  const upper = raw.toUpperCase().replace(/\./g, "");
  if (!upper.trim()) return [];
  const tokens = upper.split(/[\s/,;&+]+/).filter(Boolean);
  const matched: string[] = [];
  const add = (opt: string) => {
    if (!matched.includes(opt)) matched.push(opt);
  };
  for (const tok of tokens) {
    if (tok === "MCWG" || tok === "MCYCLWG" || tok === "MCWGV") add("MCWG");
    else if (tok === "MCWOG" || tok === "MCYCLWOG") add("MCWOG");
    else if (tok === "LMV" || tok.startsWith("LMV-")) add("LMV");
    else if (tok === "TRANS" || tok === "TRANSPORT" || tok === "HTV" || tok === "HGV" || tok === "HMV") add("TRANS");
    else if (tok === "3W-NT" || tok === "3WNT" || tok === "3W") add("3W-NT");
  }
  return matched;
}

/** Normalize blood group variants like "O +ve" or "O Positive" to standard chip values ("O+"). */
export function normalizeBloodGroup(raw: string): string {
  const s = raw
    .toUpperCase()
    .replace(/\bPOSITIVE\b|\+?VE\b/g, "+")
    .replace(/\bNEGATIVE\b|-?VE\b/g, "-")
    .replace(/\s+/g, "");
  return (DL_BLOOD_GROUP_OPTIONS as readonly string[]).includes(s) ? s : raw.trim().toUpperCase();
}

/** Normalize gender variants like "M" / "F" / "Transgender" to chip values. */
export function normalizeGender(raw: string): string {
  const s = raw.trim().toUpperCase();
  if (s === "M" || s === "MALE") return "Male";
  if (s === "F" || s === "FEMALE") return "Female";
  if (s === "T" || s === "OTHER" || s === "TRANSGENDER") return "Other";
  return raw.trim();
}

/** Normalize motor insurance coverage strings (e.g. "Comprehensive + TP", "TP Only") to chip values. */
export function normalizeCoverageType(raw: string): string {
  const u = raw.trim().toUpperCase();
  if (!u) return "";
  if (/OWN\s*DAMAGE|\bOD\s*ONLY\b/.test(u) && !/TP|THIRD|COMPREHENSIVE|BUNDLED/.test(u)) {
    return "Own Damage";
  }
  if (/THIRD\s*PARTY|\bTP\b/.test(u) && !/COMPREHENSIVE|PACKAGE|BUNDLED|\bOD\b|1\s*\+\s*5/.test(u)) {
    return "Third Party";
  }
  if (/COMPREHENSIVE|PACKAGE|BUNDLED|OD\s*\+\s*TP|1\s*\+\s*5/.test(u)) {
    return "Comprehensive";
  }
  return raw.trim();
}
