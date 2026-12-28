import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import cesium from 'vite-plugin-cesium';
import { apiNotFoundPlugin } from './server/api-not-found.js';
import { overpassProxy } from './server/providers/overpass.js';

const root = fileURLToPath(new URL('./', import.meta.url));

/** Load the 3D map library on the map page only, so the landing page stays light. */
function cesiumForMap() {
  const plugin = cesium();
  const addTags = plugin.transformIndexHtml;
  return {
    ...plugin,
    transformIndexHtml: (html, page) =>
      page.path.endsWith('/map.html') ? addTags(html, page) : undefined,
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, root, ''), ...process.env };
  const host = env.HOST || 'localhost';
  return {
    plugins: [cesiumForMap(), overpassProxy(), apiNotFoundPlugin()],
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
    build: {
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        input: { landing: `${root}index.html`, map: `${root}map.html` },
      },
    },
  };
});
