import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import cesium from 'vite-plugin-cesium';
import { apiNotFoundPlugin } from './server/api-not-found.js';
import { overpassProxy } from './server/providers/overpass.js';

const root = fileURLToPath(new URL('./', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, root, ''), ...process.env };
  const host = env.HOST || 'localhost';
  return {
    plugins: [cesium(), overpassProxy(), apiNotFoundPlugin()],
    server: {
      host,
      port: parseInt(env.PORT, 10) || 4173,
      allowedHosts:
        host === '0.0.0.0' || host === '::'
          ? true
          : ['localhost', '127.0.0.1', '.local'],
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**'] },
      headers: {
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "frame-ancestors 'none'",
      },
    },
    build: { chunkSizeWarningLimit: 1500 },
  };
});
