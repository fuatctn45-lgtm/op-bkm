import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isCapacitor = process.env.VITE_CAPACITOR === 'true';
  const base = isCapacitor ? './' : process.env.VITE_BASE_PATH || '/';
  const buildId = new Date().toISOString();

  return {
    base,
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      target: ['es2020', 'chrome80', 'safari14'],
      cssTarget: ['chrome80', 'safari14'],
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/]firebase/,
              },
              {
                name: 'vendor-qr',
                test: /node_modules[\\/]html5-qrcode/,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)/,
              },
            ],
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: isCapacitor,
        registerType: 'autoUpdate',
        injectRegister: null,
        manifest: {
          id: base,
          name: 'Bakım Takip',
          short_name: 'Bakım Takip',
          description:
            'Android ve iOS uyumlu makine bakım müdahale, arıza takip, planlı bakım ve ekip mesajlaşma uygulaması.',
          theme_color: '#070A0D',
          background_color: '#070A0D',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          lang: 'tr',
          prefer_related_applications: false,
          icons: [
            {
              src: `${base}pwa-192x192.png?v=akg3`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png?v=akg3`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png?v=akg3`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['sw-notification-click.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: [
            '**/assets/aistudio/**',
            '**/firebase-messaging-sw.js',
            '**/sw-notification-click.js',
            '**/version.json',
          ],
          ignoreURLParametersMatching: [/^_v$/, /^_r$/, /^v$/, /^t$/, /^tab$/, /^faultId$/, /^utm_/],
          navigateFallbackDenylist: [/version\.json/],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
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
                  maxEntries: 10,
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
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Also strips unused chat screenshots from dist/
      // and writes version.json for reliable PWA update detection.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const unusedAistudioDir = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(unusedAistudioDir)) {
            fs.rmSync(unusedAistudioDir, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify({buildId}),
              'utf8',
            );
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      allowedHosts: true as const,
    },
  };
});
