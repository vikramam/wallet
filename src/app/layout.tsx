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
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FB" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0D12" },
  ],
};

const themeInitScript = `(function(){try{var t=localStorage.getItem('docvault-theme');if(t!=='dark'&&t!=='light'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}var c=t==='dark'?'#0B0D12':'#F8F9FB';document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;document.documentElement.style.backgroundColor=c;var sc=Number(localStorage.getItem('docvault-scale'));if(sc>=80&&sc<=130&&sc!==100){document.documentElement.style.fontSize=sc+'%';}var metas=document.querySelectorAll('meta[name="theme-color"]');metas.forEach(function(m,i){if(i===0){m.setAttribute('content',c);m.removeAttribute('media');}else{m.remove();}});}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="light" className={jakarta.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-sans antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
