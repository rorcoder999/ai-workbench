import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Tauri expects a fixed, predictable dev server. Do not change the port
// without also updating `build.devUrl` in src-tauri/tauri.conf.json.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],

  // Prevent Vite from obscuring Rust compiler errors.
  clearScreen: false,

  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: {
      // src-tauri is watched by `cargo`, not Vite. Watching it here causes
      // a rebuild storm on every Rust recompile.
      ignored: ["**/src-tauri/**"],
    },
  },

  build: {
    // Native OS WebViews are evergreen; targeting modern syntax keeps the
    // bundle small, which directly reduces parse time and heap on startup.
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome110" : "safari15",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: {
      output: {
        // Split the icon set out of the main chunk so first paint does not
        // wait on it.
        manualChunks: { icons: ["lucide-react"] },
      },
    },
  },
});
