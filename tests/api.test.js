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

describe('Tout Près Abidjan — API & SaaS Mobile Money E2E', () => {
  it('retourne les métadonnées Abidjan et le catalogue filtré (plats et pointures)', async () => {
    const meta = await reqJson('/api/meta');
    assert.equal(meta.status, 200);
    assert.ok(meta.data.communes.includes('Deux-Plateaux'));
    assert.equal(meta.data.operators.length, 4);

    // Search foutou <= 2000 F at Deux-Plateaux
    const meals = await reqJson('/api/listings?category=repas&q=foutou&commune=Deux-Plateaux&maxPrice=2000');
    assert.equal(meals.status, 200);
    assert.ok(meals.data.listings.length >= 1);
    assert.ok(meals.data.listings.every((l) => l.price_xof <= 2000 && l.commune === 'Deux-Plateaux'));

    // Search shoes with exact size 44 <= 25000 F
    const shoes = await reqJson('/api/listings?category=chaussures&size=44&maxPrice=25000');
    assert.equal(shoes.status, 200);
    assert.ok(shoes.data.listings.length >= 1);
    assert.ok(shoes.data.listings.every((l) => Number(l.sizes['44']) > 0 && l.price_xof <= 25000));
  });

  it('gère l’inscription commerçant, la publication et la concurrence sur la dernière unité', async () => {
    const reg = await reqJson('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'nouveau.maquis@abidjan.ci',
        password: 'Password2026!',
        full_name: 'Koffi Laurent',
        business_name: 'Maquis Cocody Midi',
        vertical: 'mixte',
        commune: 'Cocody',
        landmark: 'Carrefour Saint-Jean',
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
        title: 'Placali sauce gombo fraîche',
        price_xof: 1500,
        commune: 'Cocody',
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

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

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

  it('gère la réservation atomique d’une pointure de chaussure et la restauration', async () => {
    const login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'cocody@boutique.ci', password: 'Demo2026!' },
    });
    assert.equal(login.status, 200);
    const token = login.data.token;

    // Create shoe listing with strictly 1 pair in size 43
    const shoeRes = await reqJson('/api/merchant/listings', {
      method: 'POST',
      token,
      body: {
        category: 'chaussures',
        title: 'Derby Cuir Marron Test',
        price_xof: 24000,
        commune: 'Angré',
        sizes: { '43': 1, '44': 2 },
      },
    });
    assert.equal(shoeRes.status, 201);
    const shoeId = shoeRes.data.listing.id;

    // Two concurrent bookings for the last size 43 pair
    const [b1, b2] = await Promise.all([
      reqJson('/api/reservations', {
        method: 'POST',
        body: { listing_id: shoeId, customer_name: 'Marc', customer_phone: '0703334455', selected_size: '43', quantity: 1 },
      }),
      reqJson('/api/reservations', {
        method: 'POST',
        body: { listing_id: shoeId, customer_name: 'Paul', customer_phone: '0704445566', selected_size: '43', quantity: 1 },
      }),
    ]);
    assert.deepEqual([b1.status, b2.status].sort(), [201, 409]);

    // Cancel winner -> size 43 restored to 1
    const winner = b1.status === 201 ? b1.data : b2.data;
    await reqJson(`/api/merchant/reservations/${winner.reservation.id}`, {
      method: 'PATCH',
      token,
      body: { status: 'canceled' },
    });
    const dash = await reqJson('/api/merchant/dashboard', { token });
    const shoe = dash.data.listings.find((l) => l.id === shoeId);
    assert.equal(shoe.sizes['43'], 1);
  });

  it('exécute le cycle complet d’abonnement Mobile Money (checkout, webhook HMAC, idempotence, lien 1-clic)', async () => {
    // Login as past_due merchant (Adjamé Style & Pointures)
    const login = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'adjame@boutique.ci', password: 'Demo2026!' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.subscription.status, 'past_due');
    const renewalToken = login.data.subscription.renewal_token;

    // Public 1-click renewal page (without auth header!)
    const renewalCtx = await reqJson(`/api/billing/renewal/${renewalToken}`);
    assert.equal(renewalCtx.status, 200);
    assert.equal(renewalCtx.data.merchant.business_name, 'Adjamé Style & Pointures');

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

  it('gère les parfums sans taille à Toumodi et l’habillement par taille S/M/L/XL', async () => {
    const reg = await reqJson('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'amina.parfums@toumodi.ci',
        password: 'Password2026!',
        full_name: 'Amina Koné',
        business_name: 'Amina Parfums & Mode Toumodi',
        vertical: 'chaussures',
        commune: 'Toumodi',
        landmark: 'Près du grand marché',
        phone: '0708998877',
      },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.token;

    // Publish perfume (no sizes, direct stock)
    const perfume = await reqJson('/api/merchant/listings', {
      method: 'POST',
      token,
      body: {
        category: 'chaussures',
        subcategory: 'parfums_beaute',
        title: 'Eau de Parfum Oud 100ml',
        price_xof: 8500,
        commune: 'Toumodi',
        stock_total: 2,
        included: '100 ml longue tenue',
      },
    });
    assert.equal(perfume.status, 201);
    assert.equal(perfume.data.listing.subcategory, 'parfums_beaute');

    // Filter by Toumodi + parfums_beaute
    const found = await reqJson('/api/listings?category=chaussures&subcategory=parfums_beaute&commune=Toumodi');
    assert.equal(found.status, 200);
    assert.equal(found.data.listings.length, 1);

    // Reserve perfume without size
    const resPerfume = await reqJson('/api/reservations', {
      method: 'POST',
      body: {
        listing_id: perfume.data.listing.id,
        customer_name: 'Kouamé',
        customer_phone: '0507112233',
        quantity: 1,
      },
    });
    assert.equal(resPerfume.status, 201);
    assert.equal(resPerfume.data.remaining_stock, 1);

    // Publish clothing with S/M/L sizes
    const dress = await reqJson('/api/merchant/listings', {
      method: 'POST',
      token,
      body: {
        category: 'chaussures',
        subcategory: 'habillement',
        title: 'Robe Wax Moderne',
        price_xof: 12000,
        commune: 'Toumodi',
        sizes: { S: 1, M: 2, L: 1 },
      },
    });
    assert.equal(dress.status, 201);

    const foundM = await reqJson('/api/listings?category=chaussures&subcategory=habillement&size=M');
    assert.equal(foundM.status, 200);
    assert.equal(foundM.data.listings.length, 1);
  });
});
