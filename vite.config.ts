import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

const VERSION_FILE_PATH = path.resolve(__dirname, 'version.json');

function readSingleSourceVersion(): Record<string, unknown> {
  const raw = fs.readFileSync(VERSION_FILE_PATH, 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}

function buildVersionSwScript(meta: Record<string, unknown>): string {
  return `self.__TUT_RELEASE__ = ${JSON.stringify(meta)};\n`;
}

function tutVersionReleasePlugin(): Plugin {
  return {
    name: 'tut-version-release-plugin',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '';
        const queryIndex = rawUrl.indexOf('?');
        const cleanUrl = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
        const searchParams = new URLSearchParams(queryIndex >= 0 ? rawUrl.slice(queryIndex + 1) : '');
        const isViteModuleQuery =
          searchParams.has('import') ||
          searchParams.has('raw') ||
          searchParams.has('url') ||
          searchParams.has('inline') ||
          searchParams.has('direct');
        if (isViteModuleQuery) {
          next();
          return;
        }
        if (cleanUrl === '/version.json') {
          try {
            const meta = readSingleSourceVersion();
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.end(JSON.stringify(meta, null, 2));
            return;
          } catch {
            // fall through
          }
        }
        if (cleanUrl === '/version-sw.js') {
          try {
            const meta = readSingleSourceVersion();
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.end(buildVersionSwScript(meta));
            return;
          } catch {
            // fall through
          }
        }
        next();
      });
    },
    generateBundle() {
      const meta = readSingleSourceVersion();
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(meta, null, 2) + '\n',
      });
      this.emitFile({
        type: 'asset',
        fileName: 'version-sw.js',
        source: buildVersionSwScript(meta),
      });
    },
  };
}

export default defineConfig(() => {
  const versionMeta = readSingleSourceVersion();
  return {
    plugins: [react(), tailwindcss(), tutVersionReleasePlugin()],
    define: {
      __APP_VERSION__: JSON.stringify(String(versionMeta.version || '1.0.0')),
      __APP_BUILD__: Number(versionMeta.build || 1),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      allowedHosts: true as const,
    },
  };
});
