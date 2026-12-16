import crypto from 'node:crypto';
import { ABIDJAN_COMMUNES, CONFIG, MOBILE_MONEY_OPERATORS, SUBSCRIPTION_PLANS } from '../config.js';
import { withTransaction } from '../db/database.js';
import {
  clearSessionCookie,
  getAuthUser,
  hashPassword,
  setSessionCookie,
  signToken,
  verifyPassword,
  verifyWebhookSignature,
} from '../lib/auth.js';
import { HttpError, isValidIvorianMobile, normalizeIvorianPhone, readJsonBody, sendJson } from '../lib/http.js';
import { saveBase64Image } from '../lib/uploads.js';
import { cinetpayProvider, sandboxProvider, waveProvider } from '../payments/index.js';
import {
  createListing,
  deleteMerchantListing,
  getMerchantListings,
  searchListings,
  updateMerchantListing,
} from '../services/listings.js';
import {
  createReservation,
  getMerchantReservations,
  updateReservationStatus,
} from '../services/reservations.js';
import {
  addDays,
  getMerchantSubscription,
  getRenewalContextByToken,
  initiateMobileMoneyCheckout,
  processPaymentWebhook,
  syncSubscriptionStates,
} from '../services/subscriptions.js';

function requireAuth(req, db) {
  const user = getAuthUser(req, db);
  if (!user) throw new HttpError(401, 'Connexion requise.');
  return user;
}

function requireMerchant(req, db) {
  const user = requireAuth(req, db);
  if (user.role !== 'merchant' || !user.merchant_id) {
    throw new HttpError(403, 'Accès réservé aux comptes commerçants.');
  }
  return user;
}

function requireAdmin(req, db) {
  const user = requireAuth(req, db);
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Accès réservé à l’administrateur.');
  }
  return user;
}

export async function handleApiRequest(req, res, url, db) {
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    // --- PUBLIC METADATA ---
    if (method === 'GET' && pathname === '/api/meta') {
      syncSubscriptionStates(db);
      const stats = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM listings l JOIN subscriptions s ON s.merchant_id = l.merchant_id
              WHERE l.category = 'repas' AND l.is_available = 1 AND l.stock_total > 0 AND s.status IN ('trial','active','past_due')) AS repas_count,
             (SELECT COUNT(*) FROM listings l JOIN subscriptions s ON s.merchant_id = l.merchant_id
              WHERE l.category = 'chaussures' AND l.is_available = 1 AND l.stock_total > 0 AND s.status IN ('trial','active','past_due')) AS chaussures_count,
             (SELECT COUNT(*) FROM merchants m JOIN subscriptions s ON s.merchant_id = m.id
              WHERE s.status IN ('trial','active','past_due')) AS active_merchants,
             (SELECT COUNT(*) FROM reservations WHERE status != 'canceled') AS total_reservations`
        )
        .get();

      return sendJson(res, 200, {
        communes: ABIDJAN_COMMUNES,
        plans: Object.values(SUBSCRIPTION_PLANS),
        operators: Object.values(MOBILE_MONEY_OPERATORS),
        paymentMode: CONFIG.paymentMode,
        directPayment: CONFIG.directPayment,
        stats,
      });
    }

    // --- PUBLIC CATALOG ---
    if (method === 'GET' && pathname === '/api/listings') {
      const filters = {
        category: url.searchParams.get('category') || '',
        q: url.searchParams.get('q') || '',
        commune: url.searchParams.get('commune') || '',
        maxPrice: url.searchParams.get('maxPrice') || '',
        size: url.searchParams.get('size') || '',
        sort: url.searchParams.get('sort') || '',
        onlyAvailable: url.searchParams.get('onlyAvailable') || 'true',
      };
      const listings = searchListings(db, filters);
      return sendJson(res, 200, { listings, count: listings.length });
    }

    // --- PUBLIC RESERVATIONS ---
    if (method === 'POST' && pathname === '/api/reservations') {
      const { data } = await readJsonBody(req);
      const result = createReservation(db, data);
      return sendJson(res, 201, result);
    }

    if (method === 'GET' && pathname === '/api/reservations/lookup') {
      const code = (url.searchParams.get('code') || '').trim().toUpperCase();
      if (!code) throw new HttpError(400, 'Code de retrait requis (ex. TP-4821).');
      const row = db
        .prepare(
          `SELECT r.*, l.title AS listing_title, l.category, l.commune, l.landmark, m.business_name, m.whatsapp_phone
           FROM reservations r
           JOIN listings l ON l.id = r.listing_id
           JOIN merchants m ON m.id = r.merchant_id
           WHERE UPPER(r.pickup_code) = ?`
        )
        .get(code);
      if (!row) throw new HttpError(404, `Aucune réservation trouvée pour le code ${code}.`);
      return sendJson(res, 200, { reservation: row });
    }

    // --- AUTH ---
    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = getAuthUser(req, db);
      if (!user) return sendJson(res, 200, { user: null });
      const subscription = user.merchant_id ? getMerchantSubscription(db, user.merchant_id) : null;
      return sendJson(res, 200, { user, subscription });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const { data } = await readJsonBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const password = String(data.password || '');
      const fullName = String(data.full_name || '').trim();
      const businessName = String(data.business_name || '').trim();
      const vertical = ['repas', 'chaussures', 'mixte'].includes(data.vertical) ? data.vertical : 'repas';
      const commune = ABIDJAN_COMMUNES.includes(data.commune) ? data.commune : 'Deux-Plateaux';
      const landmark = String(data.landmark || '').trim();
      const phone = normalizeIvorianPhone(data.phone || data.whatsapp_phone);

      if (!email || !email.includes('@')) throw new HttpError(400, 'Adresse email valide requise.');
      if (password.length < 6) throw new HttpError(400, 'Le mot de passe doit contenir au moins 6 caractères.');
      if (fullName.length < 2) throw new HttpError(400, 'Indiquez votre nom complet.');
      if (businessName.length < 2) throw new HttpError(400, 'Indiquez le nom de votre maquis ou boutique.');
      if (!isValidIvorianMobile(phone)) {
        throw new HttpError(400, 'Numéro WhatsApp / Mobile Money ivoirien valide requis (ex. 07 08 11 22 33).');
      }

      const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
      if (existing) throw new HttpError(409, 'Un compte existe déjà avec cette adresse email.');

      const created = withTransaction(db, () => {
        const userId = db
          .prepare(
            `INSERT INTO users (email, phone, password_hash, full_name, role)
             VALUES (?, ?, ?, ?, 'merchant')`
          )
          .run(email, phone, hashPassword(password), fullName).lastInsertRowid;

        const merchantId = db
          .prepare(
            `INSERT INTO merchants (user_id, business_name, vertical, commune, landmark, whatsapp_phone, description, verified)
             VALUES (?, ?, ?, ?, ?, ?, '', 1)`
          )
          .run(userId, businessName, vertical, commune, landmark, phone).lastInsertRowid;

        const now = new Date();
        const trialEnd = addDays(now, CONFIG.trialDays);
        const graceEnd = addDays(trialEnd, CONFIG.gracePeriodDays);
        const renewalToken = `ren-${merchantId}-${crypto.randomBytes(8).toString('hex')}`;

        db.prepare(
          `INSERT INTO subscriptions (merchant_id, plan_code, status, current_period_start, current_period_end, grace_period_end, renewal_token)
           VALUES (?, 'trial', 'trial', ?, ?, ?, ?)`
        ).run(merchantId, now.toISOString(), trialEnd.toISOString(), graceEnd.toISOString(), renewalToken);

        return { userId: Number(userId), merchantId: Number(merchantId) };
      });

      const token = signToken({ userId: created.userId, role: 'merchant' });
      setSessionCookie(res, token);

      const user = getAuthUser({ headers: { authorization: `Bearer ${token}` } }, db);
      const subscription = getMerchantSubscription(db, created.merchantId);
      return sendJson(res, 201, { user, subscription, token });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const { data } = await readJsonBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const password = String(data.password || '');

      const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email);
      if (!row || !verifyPassword(password, row.password_hash)) {
        throw new HttpError(401, 'Email ou mot de passe incorrect.');
      }

      const token = signToken({ userId: row.id, role: row.role });
      setSessionCookie(res, token);

      const user = getAuthUser({ headers: { authorization: `Bearer ${token}` } }, db);
      const subscription = user.merchant_id ? getMerchantSubscription(db, user.merchant_id) : null;
      return sendJson(res, 200, { user, subscription, token });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      clearSessionCookie(res);
      return sendJson(res, 200, { ok: true });
    }

    // --- MERCHANT PORTAL ---
    if (method === 'GET' && pathname === '/api/merchant/dashboard') {
      const user = requireMerchant(req, db);
      const subscription = getMerchantSubscription(db, user.merchant_id);
      const listings = getMerchantListings(db, user.merchant_id);
      const reservations = getMerchantReservations(db, user.merchant_id);
      const payments = db
        .prepare('SELECT * FROM payments WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 25')
        .all(user.merchant_id);

      const stats = {
        active_listings: listings.filter((l) => l.is_available).length,
        total_listings: listings.length,
        pending_reservations: reservations.filter((r) => r.status === 'reserved').length,
        picked_up_count: reservations.filter((r) => r.status === 'picked_up').length,
        confirmed_sales_xof: reservations
          .filter((r) => r.status === 'picked_up')
          .reduce((acc, r) => acc + r.total_xof, 0),
        pending_sales_xof: reservations
          .filter((r) => r.status === 'reserved')
          .reduce((acc, r) => acc + r.total_xof, 0),
      };

      return sendJson(res, 200, {
        merchant: user,
        subscription,
        listings,
        reservations,
        payments,
        stats,
      });
    }

    if (method === 'POST' && pathname === '/api/merchant/confirm-all-fresh') {
      const user = requireMerchant(req, db);
      const nowIso = new Date().toISOString();
      const result = db
        .prepare(
          `UPDATE listings
           SET confirmed_at = ?, updated_at = datetime('now')
           WHERE merchant_id = ? AND stock_total > 0`
        )
        .run(nowIso, user.merchant_id);
      return sendJson(res, 200, { updated: result.changes, confirmed_at: nowIso });
    }

    if (method === 'POST' && pathname === '/api/merchant/listings') {
      const user = requireMerchant(req, db);
      const { data } = await readJsonBody(req);
      if (data.image_data_url) {
        data.image_url = saveBase64Image(data.image_data_url);
      }
      const merchant = db.prepare('SELECT * FROM merchants WHERE id = ?').get(user.merchant_id);
      const listing = createListing(db, merchant, data);
      return sendJson(res, 201, { listing });
    }

    const listingMatch = pathname.match(/^\/api\/merchant\/listings\/(\d+)$/);
    if (listingMatch) {
      const user = requireMerchant(req, db);
      const listingId = Number(listingMatch[1]);
      if (method === 'PATCH') {
        const { data } = await readJsonBody(req);
        const listing = updateMerchantListing(db, user.merchant_id, listingId, data);
        return sendJson(res, 200, { listing });
      }
      if (method === 'DELETE') {
        deleteMerchantListing(db, user.merchant_id, listingId);
        return sendJson(res, 200, { deleted: true });
      }
    }

    const resvMatch = pathname.match(/^\/api\/merchant\/reservations\/(\d+)$/);
    if (resvMatch && method === 'PATCH') {
      const user = requireMerchant(req, db);
      const reservationId = Number(resvMatch[1]);
      const { data } = await readJsonBody(req);
      const reservation = updateReservationStatus(db, user.merchant_id, reservationId, data.status);
      return sendJson(res, 200, { reservation });
    }

    // --- MOBILE MONEY BILLING ---
    if (method === 'POST' && pathname === '/api/billing/checkout') {
      const user = requireMerchant(req, db);
      const { data } = await readJsonBody(req);
      const merchant = db.prepare('SELECT * FROM merchants WHERE id = ?').get(user.merchant_id);
      const result = await initiateMobileMoneyCheckout(db, merchant, {
        planCode: data.plan_code,
        operator: data.operator,
        phoneNumber: data.phone_number || merchant.whatsapp_phone,
      });
      return sendJson(res, 201, result);
    }

    // Public 1-click renewal link (for WhatsApp reminders!)
    const renewalGetMatch = pathname.match(/^\/api\/billing\/renewal\/([a-zA-Z0-9_-]+)$/);
    if (renewalGetMatch && method === 'GET') {
      const context = getRenewalContextByToken(db, renewalGetMatch[1]);
      return sendJson(res, 200, {
        ...context,
        plans: Object.values(SUBSCRIPTION_PLANS).filter((p) => p.priceXof > 0),
        operators: Object.values(MOBILE_MONEY_OPERATORS),
        paymentMode: CONFIG.paymentMode,
      });
    }

    const renewalCheckoutMatch = pathname.match(/^\/api\/billing\/renewal\/([a-zA-Z0-9_-]+)\/checkout$/);
    if (renewalCheckoutMatch && method === 'POST') {
      const context = getRenewalContextByToken(db, renewalCheckoutMatch[1]);
      const { data } = await readJsonBody(req);
      const result = await initiateMobileMoneyCheckout(db, context.merchant, {
        planCode: data.plan_code,
        operator: data.operator,
        phoneNumber: data.phone_number || context.merchant.whatsapp_phone,
      });
      return sendJson(res, 201, result);
    }

    // Direct Mobile Money transfer proof submission (Wave / Orange Money -> 07 78 63 98 67)
    if (method === 'POST' && pathname === '/api/billing/direct/submit-proof') {
      const { data } = await readJsonBody(req);
      const externalRef = String(data.external_ref || '').trim();
      const transferRef = String(data.transfer_ref || '').trim();
      const senderNote = String(data.note || '').trim().slice(0, 200);

      if (!externalRef) throw new HttpError(400, 'Référence de commande manquante.');
      if (transferRef.length < 3) {
        throw new HttpError(400, 'Indiquez la référence de transfert Wave ou l’ID SMS Orange Money (min. 3 caractères).');
      }

      const payment = db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(externalRef);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');
      if (payment.status === 'paid') {
        return sendJson(res, 200, { payment, alreadyPaid: true });
      }

      const meta = JSON.parse(payment.metadata_json || '{}');
      meta.transfer_ref = transferRef;
      meta.sender_note = senderNote;
      meta.proof_submitted_at = new Date().toISOString();

      db.prepare(
        `UPDATE payments SET provider_tx_id = ?, metadata_json = ? WHERE id = ?`
      ).run(transferRef, JSON.stringify(meta), payment.id);

      const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
      return sendJson(res, 200, { payment: updated });
    }

    // Sandbox Mobile Money simulator (triggers real signed HMAC webhook verification!)
    if (method === 'POST' && pathname === '/api/billing/sandbox/simulate') {
      if (CONFIG.paymentMode !== 'sandbox') {
        throw new HttpError(403, 'Le simulateur est désactivé en mode production.');
      }
      const { data } = await readJsonBody(req);
      const externalRef = String(data.external_ref || '').trim();
      const outcome = ['paid', 'failed', 'canceled'].includes(data.outcome) ? data.outcome : 'paid';
      const reason = String(data.reason || '');

      const payment = db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(externalRef);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');

      // Build and verify real HMAC-SHA256 webhook signature (same path as production)
      const { payload, signature } = sandboxProvider.buildSignedWebhookPayload({
        externalRef,
        status: outcome,
        providerTxId: payment.provider_tx_id,
        reason,
      });

      if (!verifyWebhookSignature(payload, signature, CONFIG.webhookSecret)) {
        throw new HttpError(401, 'Signature webhook invalide.');
      }

      const parsed = JSON.parse(payload);
      const result = processPaymentWebhook(db, {
        externalRef: parsed.externalRef,
        status: parsed.status,
        providerTxId: parsed.providerTxId,
        webhookVerified: true,
        reason: parsed.reason,
      });

      return sendJson(res, 200, {
        ...result,
        webhook_signature: signature.slice(0, 16) + '…',
      });
    }

    // --- VERIFIED WEBHOOK ENDPOINTS ---
    if (method === 'POST' && pathname === '/api/webhooks/mobile-money') {
      const { raw, data } = await readJsonBody(req);
      const signature = req.headers['x-webhook-signature'];
      if (!verifyWebhookSignature(raw, signature, CONFIG.webhookSecret)) {
        throw new HttpError(401, 'Signature HMAC webhook invalide.');
      }
      const result = processPaymentWebhook(db, {
        externalRef: data.externalRef || data.external_ref,
        status: data.status,
        providerTxId: data.providerTxId || data.provider_tx_id,
        webhookVerified: true,
        reason: data.reason || '',
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === 'POST' && pathname === '/api/webhooks/cinetpay') {
      const { data } = await readJsonBody(req);
      const xToken = req.headers['x-token'];
      if (CONFIG.cinetpay.secretKey && !cinetpayProvider.verifyWebhookToken(data, xToken)) {
        throw new HttpError(401, 'Jeton x-token CinetPay invalide.');
      }
      const txRef = data.cpm_trans_id || data.transaction_id;
      const verified = await cinetpayProvider.verifyTransaction(txRef);
      const result = processPaymentWebhook(db, {
        externalRef: txRef,
        status: verified.status,
        providerTxId: verified.providerTxId,
        webhookVerified: true,
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === 'POST' && pathname === '/api/webhooks/wave') {
      const { raw, data } = await readJsonBody(req);
      const sig = req.headers['wave-signature'];
      if (!waveProvider.verifyWebhookSignature(raw, sig)) {
        throw new HttpError(401, 'Signature Wave Business invalide.');
      }
      const eventType = data.type;
      const session = data.data || {};
      const status =
        eventType === 'checkout.session.completed'
          ? 'paid'
          : eventType === 'checkout.session.expired'
          ? 'canceled'
          : 'failed';
      const result = processPaymentWebhook(db, {
        externalRef: session.client_reference,
        status,
        providerTxId: session.id,
        webhookVerified: true,
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    // --- ADMIN / FOUNDER SAAS DASHBOARD ---
    if (method === 'GET' && pathname === '/api/admin/overview') {
      requireAdmin(req, db);
      syncSubscriptionStates(db);

      const merchantRows = db
        .prepare(
          `SELECT m.*, u.email, u.full_name,
                  (SELECT COUNT(*) FROM listings l WHERE l.merchant_id = m.id AND l.is_available = 1) AS active_listings,
                  (SELECT COUNT(*) FROM reservations r WHERE r.merchant_id = m.id AND r.status = 'picked_up') AS confirmed_pickups
           FROM merchants m
           JOIN users u ON u.id = m.user_id
           ORDER BY m.created_at DESC`
        )
        .all();

      const merchants = merchantRows.map((m) => ({
        ...m,
        subscription: getMerchantSubscription(db, m.id),
      }));

      const payments = db
        .prepare(
          `SELECT p.*, m.business_name, m.commune
           FROM payments p
           JOIN merchants m ON m.id = p.merchant_id
           ORDER BY p.created_at DESC LIMIT 40`
        )
        .all();

      const operatorBreakdown = db
        .prepare(
          `SELECT operator, COUNT(*) AS count, COALESCE(SUM(amount_xof), 0) AS total_xof
           FROM payments
           WHERE status = 'paid'
           GROUP BY operator`
        )
        .all();

      // Compute normalized Monthly Recurring Revenue (MRR) in XOF
      let mrrXof = 0;
      const statusCounts = { active: 0, trial: 0, past_due: 0, suspended: 0 };
      for (const m of merchants) {
        const sub = m.subscription;
        if (!sub) continue;
        if (sub.status in statusCounts) statusCounts[sub.status] += 1;
        if (sub.status === 'active' && sub.plan.priceXof > 0) {
          mrrXof += Math.round((sub.plan.priceXof / sub.plan.durationDays) * 30);
        }
      }

      const totalCollectedXof = payments
        .filter((p) => p.status === 'paid')
        .reduce((acc, p) => acc + p.amount_xof, 0);

      const reservationsStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN status = 'picked_up' THEN 1 ELSE 0 END) AS picked_up,
             COALESCE(SUM(CASE WHEN status = 'picked_up' THEN total_xof ELSE 0 END), 0) AS gmv_xof
           FROM reservations`
        )
        .get();

      const renewalQueue = merchants
        .filter((m) => {
          const s = m.subscription;
          return s && (s.status === 'past_due' || s.status === 'suspended' || s.days_remaining <= 5);
        })
        .sort((a, b) => a.subscription.days_remaining - b.subscription.days_remaining);

      return sendJson(res, 200, {
        kpis: {
          mrr_xof: mrrXof,
          total_collected_xof: totalCollectedXof,
          merchants_total: merchants.length,
          ...statusCounts,
          reservations_total: reservationsStats.total || 0,
          reservations_picked_up: reservationsStats.picked_up || 0,
          gmv_xof: reservationsStats.gmv_xof || 0,
        },
        operator_breakdown: operatorBreakdown,
        renewal_queue: renewalQueue,
        merchants,
        payments,
      });
    }

    const adminPayMatch = pathname.match(/^\/api\/admin\/payments\/(\d+)\/verify$/);
    if (adminPayMatch && method === 'POST') {
      requireAdmin(req, db);
      const paymentId = Number(adminPayMatch[1]);
      const { data } = await readJsonBody(req);
      const decision = data.decision === 'reject' ? 'failed' : 'paid';

      const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');

      const result = processPaymentWebhook(db, {
        externalRef: payment.external_ref,
        status: decision,
        providerTxId: payment.provider_tx_id || `DIRECT-OK-${payment.id}`,
        webhookVerified: true,
        reason: decision === 'failed' ? String(data.reason || 'Transfert non reçu sur le 07 78 63 98 67') : '',
      });
      return sendJson(res, 200, result);
    }

    const adminSubMatch = pathname.match(/^\/api\/admin\/merchants\/(\d+)\/subscription$/);
    if (adminSubMatch && method === 'POST') {
      requireAdmin(req, db);
      const merchantId = Number(adminSubMatch[1]);
      const { data } = await readJsonBody(req);
      const action = data.action;

      const merchant = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId);
      if (!merchant) throw new HttpError(404, 'Commerçant introuvable.');
      const sub = db.prepare('SELECT * FROM subscriptions WHERE merchant_id = ?').get(merchantId);
      if (!sub) throw new HttpError(404, 'Abonnement introuvable.');

      if (action === 'simulate_past_due') {
        const yesterday = addDays(new Date(), -1).toISOString();
        const graceEnd = addDays(new Date(), 3).toISOString();
        db.prepare(
          `UPDATE subscriptions SET status = 'past_due', current_period_end = ?, grace_period_end = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(yesterday, graceEnd, sub.id);
      } else if (action === 'suspend') {
        db.prepare(`UPDATE subscriptions SET status = 'suspended', updated_at = datetime('now') WHERE id = ?`).run(sub.id);
      } else if (action === 'manual_payment') {
        const plan = SUBSCRIPTION_PLANS[data.plan_code] || SUBSCRIPTION_PLANS.starter_monthly;
        const operator = MOBILE_MONEY_OPERATORS[data.operator] ? data.operator : 'wave';
        const externalRef = `MAN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const invoiceNumber = `FAC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        db.prepare(
          `INSERT INTO payments (
             merchant_id, subscription_id, plan_code, amount_xof, currency, operator, provider,
             phone_number, external_ref, provider_tx_id, invoice_number, status, webhook_verified, metadata_json
           ) VALUES (?, ?, ?, ?, 'XOF', ?, 'manual', ?, ?, ?, ?, 'pending', 1, ?)`
        ).run(
          merchant.id,
          sub.id,
          plan.code,
          plan.priceXof,
          operator,
          merchant.whatsapp_phone,
          externalRef,
          `MANUAL-${operator.toUpperCase()}`,
          invoiceNumber,
          JSON.stringify({ recordedBy: 'admin' })
        );

        processPaymentWebhook(db, {
          externalRef,
          status: 'paid',
          providerTxId: `MANUAL-${operator.toUpperCase()}`,
          webhookVerified: true,
        });
      } else {
        throw new HttpError(400, 'Action admin non reconnue.');
      }

      return sendJson(res, 200, {
        subscription: getMerchantSubscription(db, merchantId),
      });
    }

    throw new HttpError(404, `Route API introuvable : ${method} ${pathname}`);
  } catch (err) {
    if (err instanceof HttpError) {
      return sendJson(res, err.status, { error: err.message, details: err.details });
    }
    console.error('[API ERROR]', err);
    return sendJson(res, 500, { error: 'Erreur interne du serveur.' });
  }
}
