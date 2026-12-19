/**
 * Parses expiry dates stored as MM/YY, MM/YYYY, DD/MM/YYYY, or ISO strings.
 * Avoids JS `new Date("08/28")` defaulting to year 2001.
 */
export function parseExpiryDate(raw?: string): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // MM/YY or MM-YY (credit/debit card expiry -> valid through end of month)
  const my2 = s.match(/^(\d{1,2})[\/-](\d{2})$/);
  if (my2) {
    const month = Number(my2[1]);
    const year = 2000 + Number(my2[2]);
    if (month >= 1 && month <= 12) {
      return new Date(year, month, 0, 23, 59, 59, 999);
    }
  }

  // MM/YYYY or MM-YYYY
  const my4 = s.match(/^(\d{1,2})[\/-](\d{4})$/);
  if (my4) {
    const month = Number(my4[1]);
    const year = Number(my4[2]);
    if (month >= 1 && month <= 12) {
      return new Date(year, month, 0, 23, 59, 59, 999);
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(year, month - 1, day, 23, 59, 59, 999);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(23, 59, 59, 999);
  return parsed;
}
