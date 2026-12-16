import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { CONFIG } from '../src/config.js';
import { createSqliteStore } from '../src/db/sqliteStore.js';
import { signWebhookPayload } from '../src/lib/auth.js';
import { handleApiRequest } from '../src/routes/api.js';

let store;
let tempDbPath;

async function reqJson(pathname, { method = 'GET', body, token, headers = {} } = {}) {
  let rawBody = '';
  const reqHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    reqHeaders[k.toLowerCase()] = v;
  }
  if (token) reqHeaders.authorization = `Bearer ${token}`;
  if (body !== undefined) {
    reqHeaders['content-type'] = 'application/json';
    rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  }

  const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
  req.method = method;
  req.url = pathname;
  req.headers = reqHeaders;

  let status = 200;
  const resHeaders = {};
  let responseBody = '';

  const res = {
    get statusCode() {
      return status;
    },
    set statusCode(code) {
      status = code;
    },
    setHeader(name, value) {
      resHeaders[name.toLowerCase()] = value;
    },
    end(chunk = '') {
      responseBody += chunk ? chunk.toString('utf8') : '';
    },
  };

  const url = new URL(pathname, 'http://127.0.0.1:3000');
  await handleApiRequest(req, res, url, store);

  const data = responseBody ? JSON.parse(responseBody) : {};
  return { status, headers: resHeaders, data };
}

before(() => {
  tempDbPath = path.join(os.tmpdir(), `toutpres-test-${Date.now()}.db`);
  store = createSqliteStore({ dbPath: tempDbPath, autoSeed: true });
});

after(() => {
  if (store) store.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tempDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

describe('Tout Près Côte d’Ivoire - API 100 % Restaurants & Maquis + Mobile Money E2E', () => {
  it('retourne les villes de Côte d’Ivoire et filtre les plats par ville, budget et type', async () => {
    const meta = await reqJson('/api/meta');
    assert.equal(meta.status, 200);
    assert.ok(meta.data.communes.includes('Deux-Plateaux'));
    assert.ok(meta.data.communes.includes('Toumodi'));
    assert.ok(meta.data.communes.includes('Yamoussoukro'));
    assert.equal(meta.data.operators.length, 4);

    // Search foutou <= 2000 F at Deux-Plateaux
    const meals = await reqJson('/api/listings?category=repas&q=foutou&commune=Deux-Plateaux&maxPrice=2000');
    assert.equal(meals.status, 200);
    assert.ok(meals.data.listings.length >= 1);
    assert.ok(meals.data.listings.every((l) => l.price_xof <= 2000 && l.commune === 'Deux-Plateaux'));

    // Search interior city dish in Toumodi
    const toumodi = await reqJson('/api/listings?category=repas&commune=Toumodi');
    assert.equal(toumodi.status, 200);
    assert.equal(toumodi.data.listings.length, 1);
    assert.equal(toumodi.data.listings[0].subcategory, 'restaurant');
  });

  it('gère l’inscription restaurateur, la publication et la concurrence atomique sur la dernière portion', async () => {
    const reg = await reqJson('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'nouveau.maquis@bouake.ci',
        password: 'Password2026!',
        full_name: 'Koffi Laurent',
        business_name: 'Maquis Le Savane Bouaké',
        vertical: 'repas',
        commune: 'Bouaké',
        landmark: 'Quartier Commerce',
        phone: '0709123456',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.subscription.status, 'trial');
    const token = reg.data.token;

    // Publish a dish with only 1 portion left
    const mealRes = await reqJson('/api/merchant/listings', {
      method: 'POST',
      token,
      body: {
        category: 'repas',
        subcategory: 'maquis',
        title: 'Placali sauce gombo fraîche',
        price_xof: 1500,
        commune: 'Bouaké',
        stock_total: 1,
        pickup_until: '14h30',
        included: 'Crabe + poisson fumé',
      },
    });
    assert.equal(mealRes.status, 201);
    const mealId = mealRes.data.listing.id;

    // Two clients try to reserve the exact last portion simultaneously
    const [r1, r2] = await Promise.all([
      reqJson('/api/reservations', {
        method: 'POST',
        body: {
          listing_id: mealId,
          customer_name: 'Client A',
          customer_phone: '0701112233',
          quantity: 1,
          pickup_time: '12h30',
        },
      }),
      reqJson('/api/reservations', {
        method: 'POST',
        body: {
          listing_id: mealId,
          customer_name: 'Client B',
          customer_phone: '0502223344',
          quantity: 1,
          pickup_time: '12h35',
        },
      }),
    ]);

    assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);

    const winner = r1.status === 201 ? r1.data : r2.data;
    assert.match(winner.reservation.pickup_code, /^TP-\d{4}$/);
    assert.ok(winner.whatsapp_url.includes('wa.me/2250709123456'));

    // Lookup by pickup code
    const lookup = await reqJson(`/api/reservations/lookup?code=${winner.reservation.pickup_code}`);
    assert.equal(lookup.status, 200);
    assert.equal(lookup.data.reservation.customer_name, winner.reservation.customer_name);

    // Cancel reservation -> stock must be restored to 1
    const cancel = await reqJson(`/api/merchant/reservations/${winner.reservation.id}`, {
      method: 'PATCH',
      token,
      body: { status: 'canceled' },
    });
    assert.equal(cancel.status, 200);

    const dash = await reqJson('/api/merchant/dashboard', { token });
    const restoredMeal = dash.data.listings.find((l) => l.id === mealId);
    assert.equal(restoredMeal.stock_total, 1);
    assert.equal(restoredMeal.is_available, true);
  });

  it('exécute le cycle complet d’abonnement Mobile Money (checkout, webhook HMAC, idempotence, lien 1-clic)', async () => {
    // Login as past_due merchant (Grillades & Braise Yamoussoukro)
    const login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'yakro@maquis.ci', password: 'Demo2026!' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.subscription.status, 'past_due');
    const renewalToken = login.data.subscription.renewal_token;

    // Public 1-click renewal page (without auth header!)
    const renewalCtx = await reqJson(`/api/billing/renewal/${renewalToken}`);
    assert.equal(renewalCtx.status, 200);
    assert.equal(renewalCtx.data.merchant.business_name, 'Grillades & Braise Yamoussoukro');

    // Start Wave checkout via public renewal link
    const checkout = await reqJson(`/api/billing/renewal/${renewalToken}/checkout`, {
      method: 'POST',
      body: {
        plan_code: 'pro_quarterly',
        operator: 'wave',
        phone_number: '0141556677',
      },
    });
    assert.equal(checkout.status, 201);
    const externalRef = checkout.data.payment.external_ref;
    assert.equal(checkout.data.payment.status, 'pending');
    assert.equal(checkout.data.payment.amount_xof, 25000);

    // Reject forged webhook signature
    const rawWebhook = JSON.stringify({
      externalRef,
      status: 'paid',
      providerTxId: 'WV-LIVE-9999',
    });
    const forged = await reqJson('/api/webhooks/mobile-money', {
      method: 'POST',
      body: rawWebhook,
      headers: { 'X-Webhook-Signature': 'bad-signature' },
    });
    assert.equal(forged.status, 401);

    // Accept valid HMAC-SHA256 webhook
    const validSig = signWebhookPayload(rawWebhook, CONFIG.webhookSecret);
    const paid1 = await reqJson('/api/webhooks/mobile-money', {
      method: 'POST',
      body: rawWebhook,
      headers: { 'X-Webhook-Signature': validSig },
    });
    assert.equal(paid1.status, 200);
    assert.equal(paid1.data.alreadyProcessed, false);
    assert.equal(paid1.data.subscription.status, 'active');
    assert.equal(paid1.data.subscription.plan_code, 'pro_quarterly');
    const firstPeriodEnd = paid1.data.subscription.current_period_end;

    // Replay same webhook -> must be strictly idempotent
    const paid2 = await reqJson('/api/webhooks/mobile-money', {
      method: 'POST',
      body: rawWebhook,
      headers: { 'X-Webhook-Signature': validSig },
    });
    assert.equal(paid2.status, 200);
    assert.equal(paid2.data.alreadyProcessed, true);
    assert.equal(paid2.data.subscription.current_period_end, firstPeriodEnd);

    // Verify Admin dashboard sees the new MRR & payment
    const adminLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@toutpres.ci', password: 'AdminAbidjan2026!' },
    });
    assert.equal(adminLogin.status, 200);
    const overview = await reqJson('/api/admin/overview', { token: adminLogin.data.token });
    assert.equal(overview.status, 200);
    assert.ok(overview.data.kpis.mrr_xof > 0);
    assert.ok(overview.data.payments.some((p) => p.external_ref === externalRef && p.status === 'paid'));
  });

  it('gère le paiement direct Wave / Orange Money vers 07 78 63 98 67 + validation Admin 1-clic', async () => {
    const login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'marcory@maquis.ci', password: 'Demo2026!' },
    });
    assert.equal(login.status, 200);
    const merchantToken = login.data.token;

    const checkout = await reqJson('/api/billing/checkout', {
      method: 'POST',
      token: merchantToken,
      body: { plan_code: 'starter_monthly', operator: 'orange_money', phone_number: '0778667788' },
    });
    assert.equal(checkout.status, 201);
    assert.equal(checkout.data.checkout.direct, true);
    assert.equal(checkout.data.checkout.recipientNumber, '07 78 63 98 67');
    assert.ok(checkout.data.checkout.whatsappProofUrl.includes('wa.me/2250778639867'));

    const proof = await reqJson('/api/billing/direct/submit-proof', {
      method: 'POST',
      body: { external_ref: checkout.data.payment.external_ref, transfer_ref: 'OM261216.9988' },
    });
    assert.equal(proof.status, 200);
    assert.equal(proof.data.payment.provider_tx_id, 'OM261216.9988');

    const adminLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@toutpres.ci', password: 'AdminAbidjan2026!' },
    });
    const approved = await reqJson(`/api/admin/payments/${checkout.data.payment.id}/verify`, {
      method: 'POST',
      token: adminLogin.data.token,
      body: { decision: 'approve' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.payment.status, 'paid');
    assert.equal(approved.data.subscription.status, 'active');
  });

  it('refuse strictement /api/billing/sandbox/simulate (HTTP 403) en mode direct et nettoie l’API publique', async () => {
    const simAttempt = await reqJson('/api/billing/sandbox/simulate', {
      method: 'POST',
      body: { external_ref: 'TPCI-FAKE-123', outcome: 'paid' },
    });
    assert.equal(simAttempt.status, 403);

    const meta = await reqJson('/api/meta');
    assert.equal('chaussures_count' in meta.data.stats, false);

    const listings = await reqJson('/api/listings?category=repas');
    assert.equal('sizes' in listings.data.listings[0], false);
    assert.equal('available_sizes' in listings.data.listings[0], false);
  });
});
