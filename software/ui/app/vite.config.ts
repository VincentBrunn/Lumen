import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// PORT is fixed (5200 by default); strictPort so the address never silently changes.
export default defineConfig({
  plugins: [react()],
  server: { port: Number(process.env.PORT ?? 5200), strictPort: true },
  preview: { port: Number(process.env.PORT ?? 5200), strictPort: true },
  resolve: { dedupe: ["react", "react-dom", "three", "@react-three/fiber", "zustand"] },
});
