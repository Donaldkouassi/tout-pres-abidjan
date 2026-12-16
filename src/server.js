import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config.js';
import { createDatabase } from './db/database.js';
import { seedDatabase } from './db/seed.js';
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
  res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

export function createAppServer({ dbPath = CONFIG.dbPath, autoSeed = true } = {}) {
  const db = createDatabase(dbPath);
  if (autoSeed) {
    seedDatabase(db);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    // Basic security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (url.pathname === '/health') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, service: 'tout-pres-abidjan', paymentMode: CONFIG.paymentMode }));
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, url, db);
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

    // Fallback SPA index.html
    serveStaticFile(res, CONFIG.publicDir, 'index.html');
  });

  return { server, db };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createAppServer();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`\n🚀 Tout Près Abidjan démarré sur http://${CONFIG.host}:${CONFIG.port}`);
    console.log(`💳 Mode Mobile Money : ${CONFIG.paymentMode.toUpperCase()} (Wave, Orange Money, MTN MoMo, Moov Money)`);
    console.log(`👤 Admin démo : admin@toutpres.ci / AdminAbidjan2026!`);
    console.log(`🍽️  Maquis démo : awa@maquis.ci / Demo2026!`);
    console.log(`👟 Boutique démo : cocody@boutique.ci / Demo2026!\n`);
  });
}
