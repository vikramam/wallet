import test from "node:test";
import assert from "node:assert/strict";
import { classifyAndExtractDocument } from "../src/lib/doc-parsers";

const fieldVal = (doc: ReturnType<typeof classifyAndExtractDocument>, key: string) =>
  doc.fields.find((f) => f.key === key)?.value || "";

test("DigiLocker Driving Licence extracts Date of Expiry (not DOB)", () => {
  const doc = classifyAndExtractDocument(
    [
      "UNION OF INDIA DRIVING LICENSE",
      "Issuing Authority : RTO,GADAG",
      "Authorization to Drive : MCWG, LMV Date of Issue : 16/04/2015",
      "License No. : KA26 20150002291 Date of Expiry : 15/04/2035",
      "Name : PRAMOD MULGUND",
      "DOB : 14-11-1996",
    ],
    null
  );
  assert.equal(doc.type, "dl");
  assert.equal(doc.expiryDate, "15/04/2035");
});

test("mParivahan Virtual RC extracts Owner Name and Model Name cleanly", () => {
  const doc = classifyAndExtractDocument(
    [
      "Virtual",
      "KA02MN8157",
      "Owner Details",
      "Name ASHOK MULGUND",
      "Son / Daughter / Wife of SHIDRAMAPPA",
      "Chassis No. MA3EXGL1S00348379",
      "Engine No. K15BN1000807",
      "Model Name CIAZ SMART HYBRID DELTA",
      "Registration Date 11-Sep-2018",
      "Tax Valid UpTo 10-Sep-2033",
    ],
    null
  );
  assert.equal(doc.type, "rc");
  assert.equal(doc.title, "CIAZ SMART HYBRID DELTA RC");
  assert.equal(doc.holderName, "ASHOK MULGUND");
});

test("Tata AIG Motor Insurance PDF extracts spaced Policy No, Dates, and Vehicle No", () => {
  const doc = classifyAndExtractDocument(
    [
      "Auto Secure - Private Car Package Policy",
      "24*7 Customer Support No.: 022 6489 8282 tataaig.com IRDA of India Registration No: 108",
      "Name Mr ASHOK MULGUND",
      "Policy No. 6201942885 03 00",
      "Own Damage Cover 13/09/2026 (00:00 Hrs) 12/09/2027 (Midnight)",
      "Registration No. KA 02 MN 8157",
      "Agent/Intermediary Code POSP7069G",
    ],
    null
  );
  assert.equal(doc.type, "insurance");
  assert.equal(doc.issuer, "Tata AIG");
  assert.equal(doc.primaryNumber, "6201942885 03 00");
  assert.equal(fieldVal(doc, "start_date"), "13/09/2026");
  assert.equal(fieldVal(doc, "end_date"), "12/09/2027");
  assert.equal(fieldVal(doc, "vehicle_number"), "KA 02 MN 8157");
});

test("United India 1+5 Bundled Policy extracts OD expiry, TP expiry, and spaced-hyphen Reg No", () => {
  const doc = classifyAndExtractDocument(
    [
      "UNITED INDIA INSURANCE COMPANY LIMITED",
      "TWO WHEELER-1 YEAR OWN DAMAGE COVER BUNDLED WITH 5 YEARS LIABILITY COVER",
      "Policy Number 2230003126P109342643 Dept. Motor",
      "Period of Insurance(Own Damage) 17/09/2026 To 16/09/2027 Period of Insurance(Liability) 17/09/2026 To 16/09/2031",
      "Insured's Name MR PRAMOD A MULGUND Issuing Office DO 30 GURUGRAM",
      "Registration Number KA - 26 - EM - 3399",
    ],
    null
  );
  assert.equal(doc.type, "insurance");
  assert.equal(doc.issuer, "United India Insurance");
  assert.equal(doc.holderName, "MR PRAMOD A MULGUND");
  assert.equal(fieldVal(doc, "start_date"), "17/09/2026");
  assert.equal(fieldVal(doc, "end_date"), "16/09/2027");
  assert.equal(fieldVal(doc, "tp_end_date"), "16/09/2031");
  assert.equal(fieldVal(doc, "vehicle_number"), "KA 26 EM 3399");
});

test("ACKO Policy extracts stacked calendar dates, TP expiry, and Bike Owner", () => {
  const doc = classifyAndExtractDocument(
    [
      "Comprehensive Plan",
      "Policy Number: DBBR10500084159/02",
      "Bike Owner Ameet Shankargouda Munavalli",
      "Policy Starts",
      "2026",
      "17",
      "March",
      "Own Damage Expires",
      "2027",
      "16",
      "March",
      "Third Party Expires",
      "2031",
      "16",
      "March",
      "For Acko General Insurance Ltd.",
    ],
    null
  );
  assert.equal(doc.type, "insurance");
  assert.equal(doc.issuer, "ACKO General");
  assert.equal(doc.holderName, "Ameet Shankargouda Munavalli");
  assert.equal(fieldVal(doc, "start_date"), "17/03/2026");
  assert.equal(fieldVal(doc, "end_date"), "16/03/2027");
  assert.equal(fieldVal(doc, "tp_end_date"), "16/03/2031");
});

test("ICICI Lombard, HDFC ERGO, and Go Digit schedules extract cleanly", () => {
  const icici = classifyAndExtractDocument(
    [
      "ICICI Lombard General Insurance Company Limited",
      "Policy No: 3001/403320850/00/000",
      "Registration No: KA29N4568",
      "Period of Insurance: From Aug 09, 2025 00:00 To Midnight of Aug 08, 2026",
    ],
    null
  );
  assert.equal(icici.type, "insurance");
  assert.equal(fieldVal(icici, "start_date"), "09/08/2025");
  assert.equal(fieldVal(icici, "end_date"), "08/08/2026");
  assert.equal(fieldVal(icici, "vehicle_number"), "KA 29 N 4568");

  const hdfc = classifyAndExtractDocument(
    [
      "HDFC ERGO General Insurance Company Limited",
      "Policy Number: 2302206181296700000",
      "Period of Insurance",
      "Own Damage (OD): From 10-MAR-2024 (00:00) To 09-MAR-2025 (23:59)",
      "Registration Number: TN 10 BM 4217",
    ],
    null
  );
  assert.equal(hdfc.type, "insurance");
  assert.equal(fieldVal(hdfc, "vehicle_number"), "TN 10 BM 4217");

  const digit = classifyAndExtractDocument(
    [
      "Go Digit General Insurance",
      "Third Party Only Liability Policy",
      "Policy Number: D1294820194",
      "Policy Period: 01/06/2025 to 31/05/2026",
      "Registration No: MH 12 DE 4567",
    ],
    null
  );
  assert.equal(digit.type, "insurance");
  assert.equal(digit.primaryNumber, "D1294820194");
  assert.equal(digit.badge, "Third Party");
});

test("Unknown document returns unidentified=true instead of false Passport/PAN/Card", () => {
  const unk = classifyAndExtractDocument(
    [
      "BESCOM ELECTRICITY BILL",
      "Account ID: 1234567890",
      "Amount Due: Rs 1,240.00",
      "Due Date: 25/12/2026",
    ],
    null
  );
  assert.equal(unk.type, "other");
  assert.equal(unk.unidentified, true);
});
