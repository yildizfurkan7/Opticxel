const { getDefaultConfig } = require('expo/metro-config');
const http = require('http');

const config = getDefaultConfig(__dirname);

// Metro forwards /api and /health to the FastAPI backend so the app also works
// in web and tunnel mode without CORS or extra ports.
const BACKEND_HOST = process.env.BACKEND_HOST || '127.0.0.1';
const BACKEND_PORT = Number(process.env.BACKEND_PORT || 8000);

config.server = {
  ...config.server,
  enhanceMiddleware: (metroMiddleware, metroServer) => {
    return (req, res, next) => {
      if (
        req.url &&
        (req.url.startsWith('/api/') ||
          req.url === '/health' ||
          req.url.startsWith('/health?'))
      ) {
        const options = {
          hostname: BACKEND_HOST,
          port: BACKEND_PORT,
          path: req.url,
          method: req.method,
          headers: {
            ...req.headers,
            host: `${BACKEND_HOST}:${BACKEND_PORT}`,
          },
        };

        const proxyReq = http.request(options, (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
          proxyRes.pipe(res, { end: true });
        });

        proxyReq.on('error', (err) => {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              detail: `Opticxel backend (${BACKEND_HOST}:${BACKEND_PORT}) erişilemedi: ${err.message}`,
            })
          );
        });

        req.pipe(proxyReq, { end: true });
        return;
      }

      return metroMiddleware(req, res, next);
    };
  },
};

module.exports = config;
