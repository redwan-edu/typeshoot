import { defineConfig } from 'vitest/config';

/** The game asks its own address for everything under /api. While developing, that goes on to the server: `npm run server`. */
const proxy = { '/api': { target: process.env.TYPESHOOT_API ?? 'http://localhost:8787', changeOrigin: true } };

export default defineConfig({
  server: { proxy, watch: { ignored: ['**/server/.data/**', '**/assets-source/**'] } },
  preview: { proxy },
  // The tests play thousands of simulated minutes, and other programs may keep the computer busy.
  test: { testTimeout: 30_000 },
});
