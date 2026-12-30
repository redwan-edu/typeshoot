import { defineConfig } from 'vitest/config';

/**
 * The game asks its own address for everything under /api. While developing, that goes on to the server: `npm run server`.
 * The server has to see the address that you see, or it takes the question for one from another website.
 */
const proxy = { '/api': { target: process.env.TYPESHOOT_API ?? 'http://localhost:8787', changeOrigin: false } };

export default defineConfig({
  server: { proxy, watch: { ignored: ['**/assets-source/**'] } },
  preview: { proxy },
  // Apart from the models and sounds, because only these files get a new name with every change. See public/_headers.
  build: { assetsDir: 'program' },
  // The tests play thousands of simulated minutes, and other programs may keep the computer busy.
  test: { testTimeout: 30_000 },
});
