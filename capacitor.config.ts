import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.docvault.wallet",
  appName: "DocVault",
  webDir: "out",
  android: {
    allowMixedContent: false,
    backgroundColor: "#0B0D12",
  },
  plugins: {
    SocialLogin: {
      providers: {
        google: true,
        apple: false,
        facebook: false,
        twitter: false,
      },
    },
  },
};

export default config;
