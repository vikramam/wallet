import pako from "pako";

export interface AadhaarQrData {
  name: string;
  dob: string;
  gender: string;
  address: string;
  lastFourDigits: string;
  uid?: string;
  sourceType: "secure_qr" | "xml_qr";
}

function bigIntDecimalToBytes(decimalStr: string): Uint8Array {
  let num = BigInt(decimalStr);
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  return new Uint8Array(bytes);
}

function splitByDelimiter(data: Uint8Array, delimiter = 255): string[] {
  const decoder = new TextDecoder("iso-8859-1");
  const fields: string[] = [];
  let start = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] === delimiter) {
      fields.push(decoder.decode(data.subarray(start, i)).trim());
      start = i + 1;
      if (fields.length >= 18) break;
    }
  }
  return fields;
}

export function parseAadhaarQr(qrText: string): AadhaarQrData | null {
  const trimmed = qrText.trim();

  // Case 1: Legacy XML Aadhaar QR
  if (trimmed.startsWith("<?xml") || trimmed.includes("<PrintLetterBarcodeData")) {
    const attr = (name: string) => {
      const m = trimmed.match(new RegExp(`${name}=["']([^"']*)["']`, "i"));
      return m?.[1]?.trim() || "";
    };
    const uid = attr("uid");
    const name = attr("name");
    if (!uid && !name) return null;
    const addressParts = [
      attr("co"),
      attr("house"),
      attr("street"),
      attr("lm"),
      attr("loc"),
      attr("vtc"),
      attr("dist"),
      attr("state"),
      attr("pc"),
    ].filter(Boolean);

    return {
      name,
      dob: attr("dob") || attr("yob"),
      gender: attr("gender") === "M" ? "Male" : attr("gender") === "F" ? "Female" : attr("gender"),
      address: addressParts.join(", "),
      lastFourDigits: uid.slice(-4),
      uid,
      sourceType: "xml_qr",
    };
  }

  // Case 2: UIDAI Secure QR (large base-10 integer representing zlib-compressed bytes)
  if (/^\d{100,}$/.test(trimmed)) {
    try {
      const compressed = bigIntDecimalToBytes(trimmed);
      const decompressed = pako.inflate(compressed);
      const fields = splitByDelimiter(decompressed, 255);

      // UIDAI Secure QR v2 layout starts with "V2" or email/mobile indicator byte
      const offset = fields[0]?.startsWith("V") ? 1 : 0;
      const refId = fields[offset + 1] || "";
      const name = fields[offset + 2] || "";
      const dob = fields[offset + 3] || "";
      const gender = fields[offset + 4] || "";

      const addrParts = [
        fields[offset + 5], // careOf
        fields[offset + 8], // house
        fields[offset + 13], // street
        fields[offset + 7], // landmark
        fields[offset + 9], // location
        fields[offset + 15], // vtc
        fields[offset + 6], // district
        fields[offset + 12], // state
        fields[offset + 10], // pincode
      ].filter(Boolean);

      if (!name && !refId) return null;

      return {
        name,
        dob,
        gender: gender === "M" ? "Male" : gender === "F" ? "Female" : gender,
        address: addrParts.join(", "),
        lastFourDigits: refId.slice(0, 4),
        sourceType: "secure_qr",
      };
    } catch {
      return null;
    }
  }

  return null;
}
