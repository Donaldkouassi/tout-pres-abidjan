import { CONFIG } from '../src/config.js';
import { createSupabaseStore } from '../src/db/supabaseStore.js';
import { handleApiRequest } from '../src/routes/api.js';

let cachedStore = null;

function getStore() {
  if (!CONFIG.supabase.url || !CONFIG.supabase.secretKey) {
    return null;
  }
  if (!cachedStore) {
    cachedStore = createSupabaseStore({
      url: CONFIG.supabase.url,
      secretKey: CONFIG.supabase.secretKey,
    });
  }
  return cachedStore;
}

export default async function handler(req, res) {
  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const url = new URL(req.url || '/', `${proto}://${host}`);

    const rewrittenPath = url.searchParams.get('__path');
    if (rewrittenPath) {
      url.pathname = rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`;
      url.searchParams.delete('__path');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    const store = getStore();

    if (url.pathname === '/health') {
      res.statusCode = store ? 200 : 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: Boolean(store),
          service: 'tout-pres-ci',
          platform: 'vercel',
          dbEngine: store ? store.engine : 'unconfigured',
          paymentMode: CONFIG.paymentMode,
          ...(store ? {} : { error: 'SUPABASE_URL et SUPABASE_SECRET_KEY requis.' }),
        })
      );
      return;
    }

    if (!store) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'Configuration Supabase manquante sur Vercel (SUPABASE_URL / SUPABASE_SECRET_KEY).',
        })
      );
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, url, store);
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Route API introuvable.' }));
  } catch (err) {
    console.error('[ToutPres Vercel API Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Erreur interne du serveur.' }));
    }
  }
}
