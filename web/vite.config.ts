import { defineConfig } from "vite";

// Served from https://michaelchennn.github.io/netavail/
export default defineConfig({
  base: "/netavail/",
  worker: { format: "es" },
});
