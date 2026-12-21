import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const srcDir = decodeURIComponent(new URL('./src', import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  '$1',
);

const PRIVATE_IP_PATTERNS = [
  /^10\./,
  /^127\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/i,
  /^\[?fe80:/i,
  /^\[?fc/i,
  /^\[?fd/i,
];

function isAllowedProxyTarget(targetRaw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(targetRaw);
  } catch {
    return { ok: false, reason: 'Invalid X-Target-URL' };
  }

  const host = parsed.hostname.toLowerCase();

  // Allow local HTTP strictly for Ollama / LM Studio on loopback
  if (parsed.protocol === 'http:') {
    if (host === '127.0.0.1' || host === 'localhost') {
      return { ok: true, url: parsed };
    }
    return { ok: false, reason: 'HTTP proxy target is restricted to localhost / 127.0.0.1' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTPS (or local loopback HTTP) targets are allowed' };
  }

  // Block SSRF into private/link-local/metadata IP ranges
  if (host === 'localhost' || PRIVATE_IP_PATTERNS.some((re) => re.test(host))) {
    return { ok: false, reason: 'Private or loopback HTTPS targets are blocked' };
  }

  return { ok: true, url: parsed };
}

function isSameLocalOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin || !hostHeader) return false;
  try {
    const o = new URL(origin);
    if (o.protocol !== 'http:' && o.protocol !== 'https:') return false;
    const isLocalHost = o.hostname === '127.0.0.1' || o.hostname === 'localhost';
    if (!isLocalHost) return false;
    // Match the exact port of the serving dev/preview server
    const serverPort = hostHeader.includes(':') ? hostHeader.split(':')[1] : '80';
    const originPort = o.port || (o.protocol === 'https:' ? '443' : '80');
    return originPort === serverPort;
  } catch {
    return false;
  }
}

function createLexiCraftProxyMiddleware() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: any, res: any, next: () => void) => {
    if (!req.url || !req.url.startsWith('/__llm_proxy')) {
      next();
      return;
    }

    // 1. Strict same-origin check (prevents arbitrary websites from abusing local proxy)
    const origin = req.headers['origin'] as string | undefined;
    const hostHeader = req.headers['host'] as string | undefined;
    if (!isSameLocalOrigin(origin, hostHeader)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Proxy blocked: Origin mismatch' }));
      return;
    }

    // 2. Custom CSRF header check
    if (req.headers['x-lexicraft-proxy'] !== '1') {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Proxy blocked: Missing X-LexiCraft-Proxy header' }));
      return;
    }

    // 3. Target URL validation & SSRF defense
    const targetRaw = req.headers['x-target-url'] as string | undefined;
    if (!targetRaw) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Missing X-Target-URL header' }));
      return;
    }

    const check = isAllowedProxyTarget(targetRaw);
    if (!check.ok) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Proxy blocked: ${check.reason}` }));
      return;
    }

    try {
      // Read incoming request body
      const chunks: Uint8Array[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
      }
      const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
      const bodyBytes = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        bodyBytes.set(c, offset);
        offset += c.byteLength;
      }

      // Forward strictly whitelisted headers
      const forwardHeaders: Record<string, string> = {};
      const allowedForward = [
        'content-type',
        'authorization',
        'x-goog-api-key',
        'x-api-key',
        'anthropic-version',
        'anthropic-dangerous-direct-browser-access',
        'http-referer',
        'x-title',
        'accept',
      ];
      for (const key of allowedForward) {
        const val = req.headers[key];
        if (typeof val === 'string' && val.length > 0) {
          forwardHeaders[key] = val;
        }
      }

      const upstream = await fetch(check.url.toString(), {
        method: req.method || 'POST',
        headers: forwardHeaders,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : bodyBytes,
      });

      const respText = await upstream.text();
      res.statusCode = upstream.status;
      const contentType = upstream.headers.get('content-type') || 'application/json';
      res.setHeader('Content-Type', contentType);
      res.end(respText);
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: `Local proxy upstream error: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
    }
  };
}

function lexiCraftLocalProxyPlugin(): Plugin {
  return {
    name: 'lexicraft-local-llm-proxy',
    configureServer(server) {
      server.middlewares.use(createLexiCraftProxyMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createLexiCraftProxyMiddleware());
    },
  };
}

const isCapacitorBuild = process.env.CAPACITOR_BUILD === '1';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    lexiCraftLocalProxyPlugin(),
    ...(!isCapacitorBuild
      ? [
          VitePWA({
            registerType: 'autoUpdate',
            injectRegister: 'auto',
            includeAssets: ['favicon.svg', 'icons/apple-touch-icon-180.png'],
            manifest: {
              name: 'LexiCraft · 阅读词汇训练室',
              short_name: 'LexiCraft',
              description: '面向中文母语者的本地优先高阶英文阅读词汇训练工具',
              lang: 'zh-CN',
              start_url: './',
              scope: './',
              display: 'standalone',
              orientation: 'portrait-primary',
              background_color: '#FAF8F4',
              theme_color: '#FAF8F4',
              icons: [
                {
                  src: './icons/icon-192.png',
                  sizes: '192x192',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: './icons/icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: './icons/icon-maskable-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
              maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
              navigateFallbackDenylist: [/^\/__llm_proxy/],
              cleanupOutdatedCaches: true,
              clientsClaim: true,
              skipWaiting: true,
            },
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': srcDir,
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
