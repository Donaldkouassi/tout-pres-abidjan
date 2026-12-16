import crypto from 'node:crypto';
import { CONFIG, MOBILE_MONEY_OPERATORS, SUBSCRIPTION_PLANS, formatXof } from '../config.js';
import { withTransaction } from '../db/database.js';
import { HttpError, formatWhatsAppUrl, isValidIvorianMobile, normalizeIvorianPhone } from '../lib/http.js';
import { getPaymentProvider } from '../payments/index.js';

export function addDays(baseDate, days) {
  return new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
}

export function syncSubscriptionStates(db) {
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE subscriptions
     SET status = 'past_due', updated_at = datetime('now')
     WHERE status IN ('trial', 'active') AND current_period_end < ?`
  ).run(nowIso);

  db.prepare(
    `UPDATE subscriptions
     SET status = 'suspended', updated_at = datetime('now')
     WHERE status = 'past_due' AND grace_period_end < ?`
  ).run(nowIso);
}

export function getMerchantSubscription(db, merchantId) {
  syncSubscriptionStates(db);
  const sub = db
    .prepare(
      `SELECT s.*, m.business_name, m.commune, m.whatsapp_phone
       FROM subscriptions s
       JOIN merchants m ON m.id = s.merchant_id
       WHERE s.merchant_id = ?`
    )
    .get(merchantId);

  if (!sub) return null;
  const plan = SUBSCRIPTION_PLANS[sub.plan_code] || SUBSCRIPTION_PLANS.trial;
  const now = Date.now();
  const endMs = new Date(sub.current_period_end).getTime();
  const graceMs = new Date(sub.grace_period_end).getTime();
  const daysRemaining = Math.ceil((endMs - now) / (24 * 60 * 60 * 1000));
  const graceDaysRemaining = Math.max(0, Math.ceil((graceMs - now) / (24 * 60 * 60 * 1000)));

  const renewalUrl = `${CONFIG.appUrl}/#/renouveler/${sub.renewal_token}`;
  const reminderMessage = buildRenewalMessage(sub, plan, renewalUrl, daysRemaining);

  return {
    ...sub,
    plan,
    days_remaining: daysRemaining,
    grace_days_remaining: graceDaysRemaining,
    renewal_url: renewalUrl,
    whatsapp_reminder_url: formatWhatsAppUrl(sub.whatsapp_phone, reminderMessage),
    whatsapp_reminder_text: reminderMessage,
  };
}

function buildRenewalMessage(sub, plan, renewalUrl, daysRemaining) {
  const basePlan = plan.priceXof > 0 ? plan : SUBSCRIPTION_PLANS.starter_monthly;
  if (sub.status === 'past_due' || sub.status === 'suspended') {
    return `Bonjour ${sub.business_name} 👋\n\nVotre abonnement Tout Près Abidjan (${basePlan.name} — ${formatXof(basePlan.priceXof)}) est arrivé à échéance.\n\nRenouvelez en 10 secondes via Wave, Orange Money, MTN MoMo ou Moov Money pour garder vos offres visibles :\n${renewalUrl}`;
  }
  return `Bonjour ${sub.business_name} 👋\n\nVotre abonnement Tout Près Abidjan expire dans ${Math.max(0, daysRemaining)} jour(s).\n\nRenouvelez sans coupure en Mobile Money (Wave, Orange, MTN, Moov) ici :\n${renewalUrl}`;
}

export function canMerchantPublish(db, merchantId, excludeListingId = null) {
  const sub = getMerchantSubscription(db, merchantId);
  if (!sub) {
    return { allowed: false, reason: 'Aucun abonnement trouvé pour ce commerce.' };
  }
  if (sub.status === 'suspended' || sub.status === 'canceled') {
    return {
      allowed: false,
      reason: 'Votre abonnement est suspendu. Renouvelez en Mobile Money (Wave, Orange, MTN, Moov) pour republier.',
      subscription: sub,
    };
  }
  const activeCountRow = excludeListingId
    ? db
        .prepare('SELECT COUNT(*) AS count FROM listings WHERE merchant_id = ? AND id != ?')
        .get(merchantId, excludeListingId)
    : db.prepare('SELECT COUNT(*) AS count FROM listings WHERE merchant_id = ?').get(merchantId);

  if (!excludeListingId && activeCountRow.count >= sub.plan.maxListings) {
    return {
      allowed: false,
      reason: `Limite atteinte pour le forfait ${sub.plan.name} (${sub.plan.maxListings} offres). Passez au forfait Pro en Mobile Money pour publier davantage.`,
      subscription: sub,
    };
  }
  return { allowed: true, subscription: sub };
}

export async function initiateMobileMoneyCheckout(db, merchant, { planCode, operator, phoneNumber }) {
  const plan = SUBSCRIPTION_PLANS[planCode];
  if (!plan || plan.priceXof <= 0) {
    throw new HttpError(400, 'Forfait invalide. Choisissez Starter, Pro Mensuel, Trimestriel ou Annuel.');
  }
  if (!MOBILE_MONEY_OPERATORS[operator]) {
    throw new HttpError(400, 'Opérateur Mobile Money non supporté. Choisissez Wave, Orange Money, MTN MoMo ou Moov Money.');
  }

  const normalizedPhone = normalizeIvorianPhone(phoneNumber);
  if (!isValidIvorianMobile(normalizedPhone)) {
    throw new HttpError(400, 'Numéro ivoirien invalide. Exemple : 07 08 11 22 33, 05 04 33 44 55 ou 01 41 55 66 77.');
  }

  const sub = getMerchantSubscription(db, merchant.id);
  if (!sub) {
    throw new HttpError(404, 'Abonnement introuvable.');
  }

  const externalRef = `TPCI-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const invoiceNumber = `FAC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const provider = getPaymentProvider(operator);

  const checkout = await provider.createCheckout({
    externalRef,
    amountXof: plan.priceXof,
    operator,
    phoneNumber: normalizedPhone,
    planName: plan.name,
    merchant,
  });

  const paymentId = db
    .prepare(
      `INSERT INTO payments (
         merchant_id, subscription_id, plan_code, amount_xof, currency, operator, provider,
         phone_number, external_ref, provider_tx_id, invoice_number, status, checkout_url, metadata_json
       ) VALUES (?, ?, ?, ?, 'XOF', ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(
      merchant.id,
      sub.id,
      plan.code,
      plan.priceXof,
      operator,
      checkout.provider,
      normalizedPhone,
      externalRef,
      checkout.providerTxId,
      invoiceNumber,
      checkout.checkoutUrl,
      JSON.stringify({ instructions: checkout.instructions, sandbox: Boolean(checkout.sandbox) })
    ).lastInsertRowid;

  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);

  return {
    payment,
    checkout,
    operator: MOBILE_MONEY_OPERATORS[operator],
    plan,
  };
}

export function processPaymentWebhook(db, { externalRef, status, providerTxId = null, webhookVerified = true, reason = '' }) {
  if (!externalRef) {
    throw new HttpError(400, 'Référence transaction manquante (externalRef).');
  }

  return withTransaction(db, () => {
    const payment = db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(externalRef);
    if (!payment) {
      throw new HttpError(404, `Transaction introuvable : ${externalRef}`);
    }

    // Idempotency guard: if already paid, do not double-extend subscription
    if (payment.status === 'paid') {
      const subscription = getMerchantSubscription(db, payment.merchant_id);
      return { payment, subscription, alreadyProcessed: true };
    }

    const normalizedStatus = ['paid', 'failed', 'canceled'].includes(status) ? status : 'failed';

    if (normalizedStatus !== 'paid') {
      const meta = safeParseJson(payment.metadata_json, {});
      meta.reason = reason || (normalizedStatus === 'canceled' ? 'Annulé par le client' : 'Paiement refusé / solde insuffisant');

      db.prepare(
        `UPDATE payments
         SET status = ?, provider_tx_id = COALESCE(?, provider_tx_id), webhook_verified = ?, metadata_json = ?
         WHERE id = ?`
      ).run(normalizedStatus, providerTxId, webhookVerified ? 1 : 0, JSON.stringify(meta), payment.id);

      const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
      const subscription = getMerchantSubscription(db, payment.merchant_id);
      return { payment: updatedPayment, subscription, alreadyProcessed: false };
    }

    // Activate / extend subscription atomically
    const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(payment.subscription_id);
    const plan = SUBSCRIPTION_PLANS[payment.plan_code] || SUBSCRIPTION_PLANS.starter_monthly;
    const now = new Date();
    const currentEnd = new Date(sub.current_period_end);
    // Preserve remaining days when renewing early (except when upgrading from free trial)
    const anchorDate =
      sub.status === 'active' && currentEnd.getTime() > now.getTime() ? currentEnd : now;

    const newEnd = addDays(anchorDate, plan.durationDays);
    const newGraceEnd = addDays(newEnd, CONFIG.gracePeriodDays);
    const nowIso = now.toISOString();

    db.prepare(
      `UPDATE payments
       SET status = 'paid',
           provider_tx_id = COALESCE(?, provider_tx_id),
           webhook_verified = ?,
           paid_at = ?
       WHERE id = ?`
    ).run(providerTxId, webhookVerified ? 1 : 0, nowIso, payment.id);

    db.prepare(
      `UPDATE subscriptions
       SET plan_code = ?,
           status = 'active',
           current_period_start = ?,
           current_period_end = ?,
           grace_period_end = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(plan.code, nowIso, newEnd.toISOString(), newGraceEnd.toISOString(), sub.id);

    const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    const updatedSub = getMerchantSubscription(db, payment.merchant_id);
    return { payment: updatedPayment, subscription: updatedSub, alreadyProcessed: false };
  });
}

export function getRenewalContextByToken(db, renewalToken) {
  syncSubscriptionStates(db);
  const row = db
    .prepare(
      `SELECT s.*, m.id AS m_id, m.business_name, m.commune, m.whatsapp_phone, m.vertical
       FROM subscriptions s
       JOIN merchants m ON m.id = s.merchant_id
       WHERE s.renewal_token = ?`
    )
    .get(renewalToken);

  if (!row) {
    throw new HttpError(404, 'Lien de renouvellement invalide ou expiré.');
  }

  return {
    merchant: {
      id: row.m_id,
      business_name: row.business_name,
      commune: row.commune,
      whatsapp_phone: row.whatsapp_phone,
      vertical: row.vertical,
    },
    subscription: getMerchantSubscription(db, row.m_id),
  };
}

export function safeParseJson(str, fallback = {}) {
  try {
    return JSON.parse(str || '{}');
  } catch {
    return fallback;
  }
}
