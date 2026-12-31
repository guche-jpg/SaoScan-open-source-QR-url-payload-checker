import dns from 'node:dns';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'saoscan-local-net',
      configureServer(server) {
        server.middlewares.use('/api/local-net', (_req, res) => {
          const proxy =
            process.env.HTTPS_PROXY ||
            process.env.https_proxy ||
            process.env.HTTP_PROXY ||
            process.env.http_proxy ||
            'direct (no env proxy)';
          const dnsServers = dns.getServers();

          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              proxy,
              dns: dnsServers.length > 0 ? dnsServers.join(', ') : 'unknown',
            })
          );
        });

        server.middlewares.use('/api/resolve-host', async (req, res) => {
          const url = new URL(req.url ?? '/', 'http://localhost');
          const rawHost = (url.searchParams.get('host') ?? '').trim().toLowerCase();

          res.setHeader('Content-Type', 'application/json');
          if (!rawHost || !/^[a-z0-9.-]+$/i.test(rawHost)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ addresses: [], error: 'invalid hostname' }));
            return;
          }

          try {
            const records = await dns.promises.lookup(rawHost, { all: true, verbatim: true });
            res.end(
              JSON.stringify({
                host: rawHost,
                addresses: records.map((r) => `${r.address} (IPv${r.family})`),
              })
            );
          } catch (err) {
            res.end(
              JSON.stringify({
                host: rawHost,
                addresses: [],
                error: err instanceof Error ? err.message : 'lookup failed',
              })
            );
          }
        });
      },
    },
  ],
});