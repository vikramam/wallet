import type { Metadata } from "next";
import Link from "next/link";
import { Shield, Lock, Camera, Cloud, Trash2, Ban, Mail, ArrowLeft, Scale } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy — DocVault",
  description:
    "Privacy Policy for DocVault — Private ID & Document Wallet. 100% on-device AES-256-GCM encryption, zero developer servers, no ads or tracking.",
};

const EFFECTIVE_DATE = "December 31, 2026";
const CONTACT_EMAIL = "vikramam.1993@gmail.com";

export default function PrivacyPolicyPage() {
  return (
    <main
      className="min-h-screen px-4 py-8 sm:py-12"
      style={{ backgroundColor: "var(--bg-page)", color: "var(--text-primary)" }}
    >
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-full transition-opacity hover:opacity-80"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <ArrowLeft className="w-4 h-4" />
            Back to DocVault
          </Link>
          <span
            className="text-xs font-medium"
            style={{ color: "var(--text-secondary)" }}
          >
            Effective: {EFFECTIVE_DATE}
          </span>
        </div>

        <header
          className="rounded-[28px] p-6 space-y-3 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#2563EB]/15 text-[#3B82F6] flex items-center justify-center">
            <Shield className="w-6 h-6" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Privacy Policy
          </h1>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            DocVault — Private ID &amp; Document Wallet (package{" "}
            <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
              com.docvault.wallet
            </code>
            ) is built on a simple principle: your identity documents belong
            strictly on your device, never on our servers.
          </p>
        </header>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-[#10B981] shrink-0" />
            <h2 className="text-base font-bold">
              1. 100% On-Device Encrypted Storage
            </h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            All documents, scanned images, PDFs, family member labels, and
            extracted fields (such as Aadhaar, PAN, Passport, Driving Licence,
            Vehicle RC, Insurance, PUC, Bank details, Education records, and
            Certificates) are encrypted locally on your device using{" "}
            <strong>AES-256-GCM</strong> before being saved in local storage.
          </p>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            DocVault operates <strong>no developer backend servers</strong>. We
            cannot view, access, collect, sell, or recover your PIN or stored
            documents. Android OS cloud auto-backup is explicitly disabled so
            unencrypted copies of your vault are not automatically uploaded by
            the operating system.
          </p>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Camera className="w-4 h-4 text-[#3B82F6] shrink-0" />
            <h2 className="text-base font-bold">
              2. Camera, Photos, Files &amp; On-Device OCR
            </h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            Camera, gallery, and document picker access are requested only when
            you choose to scan or import a document. Text recognition (OCR), QR
            code reading, MRZ parsing, and PDF rendering run{" "}
            <strong>locally on your device</strong> (including via on-device
            Google ML Kit on Android). Your photos and PDFs are never sent to
            external AI or OCR APIs.
          </p>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            On Android, DocVault may also request the optional{" "}
            <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
              POST_NOTIFICATIONS
            </code>{" "}
            permission solely to display local document expiry reminders
            (e.g., Insurance, PUC, Passport, or Driving Licence). These
            reminders are scheduled entirely on your device.
          </p>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Cloud className="w-4 h-4 text-[#8B5CF6] shrink-0" />
            <h2 className="text-base font-bold">
              3. Optional Google Drive Backup
            </h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            Cloud backup is completely optional and initiated only by you. If
            you choose to connect your Google account, DocVault requests the
            narrow{" "}
            <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
              drive.appdata
            </code>{" "}
            scope to create and restore encrypted{" "}
            <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
              .docvault
            </code>{" "}
            backup files inside a hidden app-data folder in your own personal
            Google Drive. DocVault cannot read your other Drive files and never
            copies your backup to any developer server.
          </p>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Ban className="w-4 h-4 text-[#EF4444] shrink-0" />
            <h2 className="text-base font-bold">
              4. Zero Ads, Analytics, or Data Sharing
            </h2>
          </div>
          <ul
            className="text-sm leading-relaxed list-disc pl-5 space-y-1"
            style={{ color: "var(--text-secondary)" }}
          >
            <li>No advertising SDKs or ad networks.</li>
            <li>No behavioral analytics, telemetry, or crash-tracking SDKs.</li>
            <li>No sale, rental, or sharing of user data with third parties.</li>
            <li>No mandatory account creation or sign-up required.</li>
          </ul>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Trash2 className="w-4 h-4 text-[#F59E0B] shrink-0" />
            <h2 className="text-base font-bold">5. Data Retention &amp; Deletion</h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            You have complete control over your data at all times. You can:
          </p>
          <ul
            className="text-sm leading-relaxed list-disc pl-5 space-y-1"
            style={{ color: "var(--text-secondary)" }}
          >
            <li>
              Delete any individual document or family member inside the app.
            </li>
            <li>
              Erase your entire local vault immediately by clearing app storage
              or uninstalling DocVault.
            </li>
            <li>
              Delete any optional encrypted backup files directly from your
              Google Drive at any time, or revoke DocVault&apos;s access from
              your Google Account security settings.
            </li>
          </ul>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2.5 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Scale className="w-4 h-4 text-[#0EA5E9] shrink-0" />
            <h2 className="text-base font-bold">
              6. Non-Government Disclaimer &amp; Children&apos;s Privacy
            </h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            DocVault is an independent personal document wallet and is{" "}
            <strong>not</strong> affiliated with, endorsed by, or connected to
            UIDAI, the Income Tax Department, Passport Seva, Parivahan, the
            Election Commission of India, or any government authority. Always
            carry official physical or DigiLocker-verified originals where
            legally required.
          </p>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            DocVault does not knowingly collect personal information from
            children under 13, as it does not collect personal information from
            any user.
          </p>
        </section>

        <section
          className="rounded-[24px] p-5 space-y-2 shadow-sm"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4 text-[#10B981] shrink-0" />
            <h2 className="text-base font-bold">7. Changes &amp; Contact</h2>
          </div>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            If this policy is updated, the revised version and effective date
            will be posted on this page. For privacy questions, contact{" "}
            <strong>Vikram Mulgund</strong> at{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="underline font-medium"
              style={{ color: "var(--text-primary)" }}
            >
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>

        <footer
          className="text-center text-xs pt-2 pb-6 space-y-1"
          style={{ color: "var(--text-secondary)" }}
        >
          <p>DocVault • AES-256-GCM • 100% On-Device</p>
          <p>© 2026 DocVault (Vikram Mulgund). All rights reserved.</p>
        </footer>
      </div>
    </main>
  );
}
