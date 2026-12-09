import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const configDir = path.dirname(fileURLToPath(import.meta.url));

function detectBuildGithubRepo(): string {
  const fromEnv = [
    process.env.DESKTOP_GITHUB_REPO || '',
    process.env.VITE_DESKTOP_GITHUB_REPO || '',
    process.env.GITHUB_REPOSITORY || '',
    process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
      ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
      : '',
  ];
  for (const cand of fromEnv) {
    const clean = cand.trim();
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) return clean;
  }
  try {
    const remote = execSync('git config --get remote.origin.url', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    })
      .toString('utf8')
      .trim();
    const match = /github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(remote);
    if (match?.[1]) return match[1];
  } catch {
    // Ignore when .git or remote.origin.url is absent
  }
  return 'danendrapradana42-star/paijo-clipper';
}

function detectBuildWebOrigin(): string {
  const candidates = [
    process.env.PAIJO_WEB_ORIGIN || '',
    process.env.VITE_APP_WEB_ORIGIN || '',
    process.env.APP_URL || '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '',
  ];
  for (const raw of candidates) {
    const clean = raw.trim();
    if (!clean || clean === 'MY_APP_URL') continue;
    try {
      const u = new URL(clean);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return u.origin;
      }
    } catch {
      // Ignore malformed env URL
    }
  }
  return '';
}

export default defineConfig(() => {
  const autoGithubRepo = detectBuildGithubRepo();
  const autoWebOrigin = detectBuildWebOrigin();

  return {
    define: {
      'import.meta.env.VITE_AUTO_GITHUB_REPO': JSON.stringify(autoGithubRepo),
      'import.meta.env.VITE_APP_WEB_ORIGIN': JSON.stringify(autoWebOrigin),
    },
    build: {
      chunkSizeWarningLimit: 1800,
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'Paijo Clip Studio',
          short_name: 'Paijo Clip',
          description: 'Studio editor klip multi-rasio lokal, batch processing, subtitle karaoke, dan pembuat video AI.',
          theme_color: '#070e20',
          background_color: '#070e20',
          display: 'standalone',
          orientation: 'any',
          prefer_related_applications: false,
          categories: ['video', 'multimedia', 'productivity'],
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(configDir, 'dist');
          const srcAssets = path.resolve(configDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'emit-ota-manifest',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(configDir, 'dist');
          if (!fs.existsSync(distDir)) return;

          let pkgVersion = '1.7.0';
          try {
            const pkg = JSON.parse(
              fs.readFileSync(path.resolve(configDir, 'package.json'), 'utf8')
            ) as { version?: string };
            if (pkg.version) pkgVersion = pkg.version;
          } catch {}

          const files: Array<{ path: string; sha256: string; size: number }> = [];
          const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                walk(full);
                continue;
              }
              const rel = path.relative(distDir, full).replace(/\\/g, '/');
              if (
                rel === 'ota-manifest.json' ||
                rel === 'assets/ota-manifest.json' ||
                rel.endsWith('.map')
              ) {
                continue;
              }
              const buf = fs.readFileSync(full);
              const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
              files.push({ path: rel, sha256, size: buf.length });
            }
          };
          walk(distDir);
          files.sort((a, b) => a.path.localeCompare(b.path));

          const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
          const manifestJson = JSON.stringify(
            {
              version: pkgVersion,
              builtAt: new Date().toISOString(),
              fileCount: files.length,
              totalBytes,
              files,
            },
            null,
            2
          );
          fs.writeFileSync(path.join(distDir, 'ota-manifest.json'), manifestJson, 'utf8');
          const assetsDir = path.join(distDir, 'assets');
          if (fs.existsSync(assetsDir)) {
            fs.writeFileSync(path.join(assetsDir, 'ota-manifest.json'), manifestJson, 'utf8');
          }
        },
      },
      {
        name: 'disable-hmr-client-ws',
        apply: 'serve',
        enforce: 'post',
        transform(code, id) {
          if (
            process.env.DISABLE_HMR === 'true' &&
            (id.includes('vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) &&
            code.includes('transport.connect(createHMRHandler(handleMessage))')
          ) {
            const patched = code
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR disabled via DISABLE_HMR=true: skip WebSocket connection */'
              )
              .replace(
                'throw new SendBeforeConnectError("send was called before connect");',
                'return;'
              )
              .replace(
                'throw new SendBeforeConnectError("invoke was called before connect");',
                'return;'
              );
            return {
              code: patched,
              map: null,
            };
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(configDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? false : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
