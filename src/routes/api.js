import crypto from 'node:crypto';
import { ABIDJAN_COMMUNES, ALL_CI_LOCATIONS, CONFIG, INTERIOR_CITIES, MOBILE_MONEY_OPERATORS, SUBSCRIPTION_PLANS } from '../config.js';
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
  safeParseJson,
} from '../services/subscriptions.js';

async function requireAuth(req, store) {
  const user = await getAuthUser(req, store);
  if (!user) throw new HttpError(401, 'Connexion requise.');
  return user;
}

async function requireMerchant(req, store) {
  const user = await requireAuth(req, store);
  if (user.role !== 'merchant' || !user.merchant_id) {
    throw new HttpError(403, 'Accès réservé aux comptes commerçants.');
  }
  return user;
}

async function requireAdmin(req, store) {
  const user = await requireAuth(req, store);
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Accès réservé à l’administrateur.');
  }
  return user;
}

export async function handleApiRequest(req, res, url, store) {
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    // --- PUBLIC METADATA ---
    if (method === 'GET' && pathname === '/api/meta') {
      const stats = await store.getPublicMetaStats();
      return sendJson(res, 200, {
        communes: ALL_CI_LOCATIONS,
        abidjanCommunes: ABIDJAN_COMMUNES,
        interiorCities: INTERIOR_CITIES,
        plans: Object.values(SUBSCRIPTION_PLANS),
        operators: Object.values(MOBILE_MONEY_OPERATORS),
        paymentMode: CONFIG.paymentMode,
        directPayment: CONFIG.directPayment,
        dbEngine: store.engine,
        stats,
      });
    }

    // --- PUBLIC CATALOG ---
    if (method === 'GET' && pathname === '/api/listings') {
      const filters = {
        category: url.searchParams.get('category') || '',
        subcategory: url.searchParams.get('subcategory') || '',
        q: url.searchParams.get('q') || '',
        commune: url.searchParams.get('commune') || '',
        maxPrice: url.searchParams.get('maxPrice') || '',
        size: url.searchParams.get('size') || '',
        sort: url.searchParams.get('sort') || '',
        onlyAvailable: url.searchParams.get('onlyAvailable') || 'true',
      };
      const listings = await searchListings(store, filters);
      return sendJson(res, 200, { listings, count: listings.length });
    }

    // --- PUBLIC RESERVATIONS ---
    if (method === 'POST' && pathname === '/api/reservations') {
      const { data } = await readJsonBody(req);
      const result = await createReservation(store, data);
      return sendJson(res, 201, result);
    }

    if (method === 'GET' && pathname === '/api/reservations/lookup') {
      const code = (url.searchParams.get('code') || '').trim().toUpperCase();
      if (!code) throw new HttpError(400, 'Code de retrait requis (ex. TP-4821).');
      const row = await store.lookupReservationByCode(code);
      if (!row) throw new HttpError(404, `Aucune réservation trouvée pour le code ${code}.`);
      return sendJson(res, 200, { reservation: row });
    }

    // --- AUTH ---
    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = await getAuthUser(req, store);
      if (!user) return sendJson(res, 200, { user: null });
      const subscription = user.merchant_id ? await getMerchantSubscription(store, user.merchant_id) : null;
      return sendJson(res, 200, { user, subscription });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const { data } = await readJsonBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const password = String(data.password || '');
      const fullName = String(data.full_name || '').trim();
      const businessName = String(data.business_name || '').trim();
      const vertical = ['repas', 'chaussures', 'mixte'].includes(data.vertical) ? data.vertical : 'repas';
      const commune = String(data.commune || '').trim().slice(0, 60) || 'Deux-Plateaux';
      const landmark = String(data.landmark || '').trim();
      const phone = normalizeIvorianPhone(data.phone || data.whatsapp_phone);

      if (!email || !email.includes('@')) throw new HttpError(400, 'Adresse email valide requise.');
      if (password.length < 6) throw new HttpError(400, 'Le mot de passe doit contenir au moins 6 caractères.');
      if (fullName.length < 2) throw new HttpError(400, 'Indiquez votre nom complet.');
      if (businessName.length < 2) throw new HttpError(400, 'Indiquez le nom de votre maquis ou boutique.');
      if (!isValidIvorianMobile(phone)) {
        throw new HttpError(400, 'Numéro WhatsApp / Mobile Money ivoirien valide requis (ex. 07 08 11 22 33).');
      }

      const existing = await store.findUserByEmail(email);
      if (existing) throw new HttpError(409, 'Un compte existe déjà avec cette adresse email.');

      const now = new Date();
      const trialEnd = addDays(now, CONFIG.trialDays);
      const graceEnd = addDays(trialEnd, CONFIG.gracePeriodDays);
      const renewalToken = `ren-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

      const created = await store.registerMerchant({
        email,
        phone,
        passwordHash: hashPassword(password),
        fullName,
        businessName,
        vertical,
        commune,
        landmark,
        trialStart: now.toISOString(),
        trialEnd: trialEnd.toISOString(),
        graceEnd: graceEnd.toISOString(),
        renewalToken,
      });

      const token = signToken({ userId: created.userId, role: 'merchant' });
      setSessionCookie(res, token);

      const user = await store.findUserWithMerchantById(created.userId);
      const subscription = await getMerchantSubscription(store, created.merchantId);
      return sendJson(res, 201, { user, subscription, token });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const { data } = await readJsonBody(req);
      const email = String(data.email || '').trim().toLowerCase();
      const password = String(data.password || '');

      const row = await store.findUserByEmail(email);
      if (!row || !verifyPassword(password, row.password_hash)) {
        throw new HttpError(401, 'Email ou mot de passe incorrect.');
      }

      const token = signToken({ userId: row.id, role: row.role });
      setSessionCookie(res, token);

      const user = await store.findUserWithMerchantById(row.id);
      const subscription = user.merchant_id ? await getMerchantSubscription(store, user.merchant_id) : null;
      return sendJson(res, 200, { user, subscription, token });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      clearSessionCookie(res);
      return sendJson(res, 200, { ok: true });
    }

    // --- MERCHANT PORTAL ---
    if (method === 'GET' && pathname === '/api/merchant/dashboard') {
      const user = await requireMerchant(req, store);
      const [subscription, listings, reservations, payments] = await Promise.all([
        getMerchantSubscription(store, user.merchant_id),
        getMerchantListings(store, user.merchant_id),
        getMerchantReservations(store, user.merchant_id),
        store.getMerchantPayments(user.merchant_id, 25),
      ]);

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
      const user = await requireMerchant(req, store);
      const result = await store.confirmAllMerchantListingsFresh(user.merchant_id);
      return sendJson(res, 200, result);
    }

    if (method === 'POST' && pathname === '/api/merchant/listings') {
      const user = await requireMerchant(req, store);
      const { data } = await readJsonBody(req);
      if (data.image_data_url) {
        data.image_url = await saveBase64Image(data.image_data_url);
      }
      const merchant = await store.getMerchantById(user.merchant_id);
      const listing = await createListing(store, merchant, data);
      return sendJson(res, 201, { listing });
    }

    const listingMatch = pathname.match(/^\/api\/merchant\/listings\/(\d+)$/);
    if (listingMatch) {
      const user = await requireMerchant(req, store);
      const listingId = Number(listingMatch[1]);
      if (method === 'PATCH') {
        const { data } = await readJsonBody(req);
        const listing = await updateMerchantListing(store, user.merchant_id, listingId, data);
        return sendJson(res, 200, { listing });
      }
      if (method === 'DELETE') {
        await deleteMerchantListing(store, user.merchant_id, listingId);
        return sendJson(res, 200, { deleted: true });
      }
    }

    const resvMatch = pathname.match(/^\/api\/merchant\/reservations\/(\d+)$/);
    if (resvMatch && method === 'PATCH') {
      const user = await requireMerchant(req, store);
      const reservationId = Number(resvMatch[1]);
      const { data } = await readJsonBody(req);
      const reservation = await updateReservationStatus(store, user.merchant_id, reservationId, data.status);
      return sendJson(res, 200, { reservation });
    }

    // --- MOBILE MONEY BILLING ---
    if (method === 'POST' && pathname === '/api/billing/checkout') {
      const user = await requireMerchant(req, store);
      const { data } = await readJsonBody(req);
      const merchant = await store.getMerchantById(user.merchant_id);
      const result = await initiateMobileMoneyCheckout(store, merchant, {
        planCode: data.plan_code,
        operator: data.operator,
        phoneNumber: data.phone_number || merchant.whatsapp_phone,
      });
      return sendJson(res, 201, result);
    }

    const renewalGetMatch = pathname.match(/^\/api\/billing\/renewal\/([a-zA-Z0-9_-]+)$/);
    if (renewalGetMatch && method === 'GET') {
      const context = await getRenewalContextByToken(store, renewalGetMatch[1]);
      return sendJson(res, 200, {
        ...context,
        plans: Object.values(SUBSCRIPTION_PLANS).filter((p) => p.priceXof > 0),
        operators: Object.values(MOBILE_MONEY_OPERATORS),
        paymentMode: CONFIG.paymentMode,
      });
    }

    const renewalCheckoutMatch = pathname.match(/^\/api\/billing\/renewal\/([a-zA-Z0-9_-]+)\/checkout$/);
    if (renewalCheckoutMatch && method === 'POST') {
      const context = await getRenewalContextByToken(store, renewalCheckoutMatch[1]);
      const { data } = await readJsonBody(req);
      const result = await initiateMobileMoneyCheckout(store, context.merchant, {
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

      const payment = await store.getPaymentByExternalRef(externalRef);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');
      if (payment.status === 'paid') {
        return sendJson(res, 200, { payment, alreadyPaid: true });
      }

      const meta = {
        ...safeParseJson(payment.metadata_json, {}),
        transfer_ref: transferRef,
        sender_note: senderNote,
        proof_submitted_at: new Date().toISOString(),
      };

      const updated = await store.updatePaymentProof(payment.id, { providerTxId: transferRef, metadata: meta });
      return sendJson(res, 200, { payment: updated });
    }

    // Sandbox Mobile Money simulator
    if (method === 'POST' && pathname === '/api/billing/sandbox/simulate') {
      if (CONFIG.paymentMode !== 'sandbox') {
        throw new HttpError(403, 'Le simulateur est désactivé hors mode sandbox.');
      }
      const { data } = await readJsonBody(req);
      const externalRef = String(data.external_ref || '').trim();
      const outcome = ['paid', 'failed', 'canceled'].includes(data.outcome) ? data.outcome : 'paid';
      const reason = String(data.reason || '');

      const payment = await store.getPaymentByExternalRef(externalRef);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');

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
      const result = await processPaymentWebhook(store, {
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
      const result = await processPaymentWebhook(store, {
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
      const result = await processPaymentWebhook(store, {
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
      const result = await processPaymentWebhook(store, {
        externalRef: session.client_reference,
        status,
        providerTxId: session.id,
        webhookVerified: true,
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    // --- ADMIN / FOUNDER SAAS DASHBOARD ---
    if (method === 'GET' && pathname === '/api/admin/overview') {
      await requireAdmin(req, store);
      const { merchants: merchantRows, payments, reservationsStats } = await store.getAdminOverviewData();

      const merchants = await Promise.all(
        merchantRows.map(async (m) => ({
          ...m,
          subscription: await getMerchantSubscription(store, m.id),
        }))
      );

      // Operator breakdown computed consistently across both engines
      const opMap = {};
      for (const p of payments) {
        if (p.status !== 'paid') continue;
        if (!opMap[p.operator]) opMap[p.operator] = { operator: p.operator, count: 0, total_xof: 0 };
        opMap[p.operator].count += 1;
        opMap[p.operator].total_xof += Number(p.amount_xof || 0);
      }
      const operatorBreakdown = Object.values(opMap);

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
        .reduce((acc, p) => acc + Number(p.amount_xof || 0), 0);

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

    if (method === 'DELETE' && pathname === '/api/admin/demo-listings') {
      await requireAdmin(req, store);
      const deleted = await store.purgeDemoListings();
      return sendJson(res, 200, { deleted });
    }

    const adminPayMatch = pathname.match(/^\/api\/admin\/payments\/(\d+)\/verify$/);
    if (adminPayMatch && method === 'POST') {
      await requireAdmin(req, store);
      const paymentId = Number(adminPayMatch[1]);
      const { data } = await readJsonBody(req);
      const decision = data.decision === 'reject' ? 'failed' : 'paid';

      const payment = await store.getPaymentById(paymentId);
      if (!payment) throw new HttpError(404, 'Paiement introuvable.');

      const result = await processPaymentWebhook(store, {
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
      await requireAdmin(req, store);
      const merchantId = Number(adminSubMatch[1]);
      const { data } = await readJsonBody(req);
      const action = data.action;

      const merchant = await store.getMerchantById(merchantId);
      if (!merchant) throw new HttpError(404, 'Commerçant introuvable.');
      const sub = await getMerchantSubscription(store, merchantId);
      if (!sub) throw new HttpError(404, 'Abonnement introuvable.');

      if (action === 'simulate_past_due') {
        await store.updateSubscriptionAdmin(merchantId, {
          status: 'past_due',
          current_period_end: addDays(new Date(), -1).toISOString(),
          grace_period_end: addDays(new Date(), 3).toISOString(),
        });
      } else if (action === 'suspend') {
        await store.updateSubscriptionAdmin(merchantId, { status: 'suspended' });
      } else if (action === 'manual_payment') {
        const plan = SUBSCRIPTION_PLANS[data.plan_code] || SUBSCRIPTION_PLANS.starter_monthly;
        const operator = MOBILE_MONEY_OPERATORS[data.operator] ? data.operator : 'wave';
        const externalRef = `MAN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const invoiceNumber = `FAC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        await store.createPayment({
          merchant_id: merchant.id,
          subscription_id: sub.id,
          plan_code: plan.code,
          amount_xof: plan.priceXof,
          operator,
          provider: 'manual',
          phone_number: merchant.whatsapp_phone,
          external_ref: externalRef,
          provider_tx_id: `MANUAL-${operator.toUpperCase()}`,
          invoice_number: invoiceNumber,
          status: 'pending',
          webhook_verified: true,
          metadata_json: { recordedBy: 'admin' },
        });

        await processPaymentWebhook(store, {
          externalRef,
          status: 'paid',
          providerTxId: `MANUAL-${operator.toUpperCase()}`,
          webhookVerified: true,
        });
      } else {
        throw new HttpError(400, 'Action admin non reconnue.');
      }

      return sendJson(res, 200, {
        subscription: await getMerchantSubscription(store, merchantId),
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
