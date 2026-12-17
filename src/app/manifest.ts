import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DocVault — Private ID & Document Wallet",
    short_name: "DocVault",
    description:
      "100% on-device encrypted document scanner and ID wallet with local QR/OCR and encrypted Google Drive backup.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F8F9FB",
    theme_color: "#F8F9FB",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
