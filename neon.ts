import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  auth: true,
  buckets: {
    // "private" is the default; use "public_read" for anonymous reads
    uploads: { access: "private" },
  },
  // `dev` is where the game runs on your own computer. It has its own players, so nothing you try there shows up online.
  branch: (branch) => (branch.isDefault || branch.exists || branch.name === "dev" ? {} : { ttl: "7d" }),
});
