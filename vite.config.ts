import { defineConfig } from "vite";
export default defineConfig({
  server: {
    port: 1420,
    host: "127.0.0.1",
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
