import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En GitHub Pages el sitio vive en /lumen-rocket/. En local (dev) se sirve en /.
export default defineConfig(({ command }) => ({
  base: command === "build" ? (process.env.BASE_PATH ?? "/lumen-rocket/") : "/",
  plugins: [react()],
}));
