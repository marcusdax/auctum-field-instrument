import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "coffee.auctum.field",
  appName: "AUCTUM Field",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#F1F2EA",
  },
};

export default config;
