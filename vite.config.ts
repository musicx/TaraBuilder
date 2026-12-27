import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs, so the build works at a domain root or under any sub-path.
  base: './',
  // Three.js plus the physics engine (WASM inlined as base64) is about 5 MB (1.8 MB compressed).
  build: { chunkSizeWarningLimit: 6000 },
});
