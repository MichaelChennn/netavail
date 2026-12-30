import { defineConfig, type Plugin } from "vite";

// The dev server gives the front page for a folder in public/, where GitHub Pages gives its
// index.html.
const docs: Plugin = {
  name: "docs",
  configureServer(server) {
    server.middlewares.use((req: { url?: string }, _res, next) => {
      req.url = req.url?.replace(/^(\/netavail\/docs\/(?:[^?#]*\/)?)(?=$|\?)/, "$1index.html");
      next();
    });
  },
};

// Served from https://michaelchennn.github.io/netavail/
export default defineConfig({
  base: "/netavail/",
  worker: { format: "es" },
  plugins: [docs],
});
