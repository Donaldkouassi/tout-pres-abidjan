import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config.js';
import { createStore } from './db/store.js';
import { handleApiRequest } from './routes/api.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(baseDir, safePath);
  if (!fullPath.startsWith(baseDir)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return true;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  const isCode = ['.html', '.js', '.css', '.json'].includes(ext);
  res.setHeader('Cache-Control', isCode ? 'no-cache, must-revalidate' : 'public, max-age=86400');
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

export function createAppServer({ dbPath = CONFIG.dbPath, autoSeed = true, forceSqlite = false } = {}) {
  const store = createStore({ dbPath, autoSeed, forceSqlite });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (url.pathname === '/health') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          service: 'tout-pres-abidjan',
          dbEngine: store.engine,
          paymentMode: CONFIG.paymentMode,
        })
      );
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, url, store);
      return;
    }

    if (url.pathname.startsWith('/uploads/')) {
      const filename = url.pathname.slice('/uploads/'.length);
      if (serveStaticFile(res, CONFIG.uploadsDir, filename)) return;
      res.statusCode = 404;
      res.end('Image introuvable');
      return;
    }

    const staticPath = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (serveStaticFile(res, CONFIG.publicDir, staticPath)) return;

    serveStaticFile(res, CONFIG.publicDir, 'index.html');
  });

  return { server, store };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, store } = createAppServer();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`\n🚀 Tout Près Abidjan démarré sur http://${CONFIG.host}:${CONFIG.port}`);
    console.log(`🗄️  Base de données : ${store.engine.toUpperCase()}${store.engine === 'supabase' ? ` (${CONFIG.supabase.url})` : ''}`);
    console.log(`💳 Mode Mobile Money : ${CONFIG.paymentMode.toUpperCase()} (${CONFIG.directPayment.waveNumber})`);
    console.log(`👤 Admin démo : admin@toutpres.ci / AdminAbidjan2026!\n`);
  });
}
