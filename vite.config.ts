import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // Servers that start together can pick the same inspector port, and static assets need no inspector.
  plugins: [cloudflare({ inspectorPort: false })],
});
