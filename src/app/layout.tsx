import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  title: "DocVault — Private ID & Document Wallet",
  description:
    "Scan, extract, and store Passports, Aadhaar, PAN, Driving Licence, Vehicle RC, and Cards 100% on-device with AES-256 encryption.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "DocVault",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#F8F9FB",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="font-sans antialiased bg-[#F8F9FB] text-[#0F1115] min-h-screen">
        {children}
      </body>
    </html>
  );
}
