import crypto from 'node:crypto';
import { CONFIG, MOBILE_MONEY_OPERATORS, SUBSCRIPTION_PLANS, formatXof } from '../config.js';
import { HttpError, formatWhatsAppUrl, isValidIvorianMobile, normalizeIvorianPhone } from '../lib/http.js';
import { getPaymentProvider } from '../payments/index.js';

export function addDays(baseDate, days) {
  return new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
}

export function safeParseJson(val, fallback = {}) {
  if (val && typeof val === 'object') return val;
  try {
    return JSON.parse(val || '{}');
  } catch {
    return fallback;
  }
}

export async function syncSubscriptionStates(store) {
  await store.syncSubscriptionStates();
}

export async function getMerchantSubscription(store, merchantId) {
  const sub = await store.getSubscriptionWithMerchantByMerchantId(merchantId);
  if (!sub) return null;
  return enrichSubscription(sub);
}

function enrichSubscription(sub) {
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
    return `Bonjour ${sub.business_name} 👋\n\nVotre abonnement Tout Près Côte d’Ivoire (${basePlan.name} — ${formatXof(basePlan.priceXof)}) est arrivé à échéance.\n\nRenouvelez en 10 secondes via Wave, Orange Money, MTN MoMo ou Moov Money pour garder vos offres visibles :\n${renewalUrl}`;
  }
  return `Bonjour ${sub.business_name} 👋\n\nVotre abonnement Tout Près Côte d’Ivoire expire dans ${Math.max(0, daysRemaining)} jour(s).\n\nRenouvelez sans coupure en Mobile Money (Wave, Orange, MTN, Moov) ici :\n${renewalUrl}`;
}

export async function canMerchantPublish(store, merchantId, excludeListingId = null) {
  const sub = await getMerchantSubscription(store, merchantId);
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
  const activeCount = await store.countMerchantListings(merchantId, excludeListingId);
  if (!excludeListingId && activeCount >= sub.plan.maxListings) {
    return {
      allowed: false,
      reason: `Limite atteinte pour le forfait ${sub.plan.name} (${sub.plan.maxListings} offres). Passez au forfait Pro en Mobile Money pour publier davantage.`,
      subscription: sub,
    };
  }
  return { allowed: true, subscription: sub };
}

export async function initiateMobileMoneyCheckout(store, merchant, { planCode, operator, phoneNumber }) {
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

  const sub = await getMerchantSubscription(store, merchant.id);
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

  const payment = await store.createPayment({
    merchant_id: merchant.id,
    subscription_id: sub.id,
    plan_code: plan.code,
    amount_xof: plan.priceXof,
    operator,
    provider: checkout.provider,
    phone_number: normalizedPhone,
    external_ref: externalRef,
    provider_tx_id: checkout.providerTxId,
    invoice_number: invoiceNumber,
    status: 'pending',
    checkout_url: checkout.checkoutUrl,
    webhook_verified: false,
    metadata_json: {
      instructions: checkout.instructions,
      sandbox: Boolean(checkout.sandbox),
      direct: Boolean(checkout.direct),
    },
  });

  return {
    payment,
    checkout,
    operator: MOBILE_MONEY_OPERATORS[operator],
    plan,
  };
}

export async function processPaymentWebhook(
  store,
  { externalRef, status, providerTxId = null, webhookVerified = true, reason = '' }
) {
  if (!externalRef) {
    throw new HttpError(400, 'Référence transaction manquante (externalRef).');
  }

  const existing = await store.getPaymentByExternalRef(externalRef);
  if (!existing) {
    throw new HttpError(404, `Transaction introuvable : ${externalRef}`);
  }
  const plan = SUBSCRIPTION_PLANS[existing.plan_code] || SUBSCRIPTION_PLANS.starter_monthly;

  const result = await store.processPaymentWebhookAtomic({
    externalRef,
    status,
    providerTxId,
    webhookVerified,
    reason,
    durationDays: plan.durationDays,
    graceDays: CONFIG.gracePeriodDays,
  });

  const subscription = await getMerchantSubscription(store, result.merchantId);
  return {
    payment: result.payment,
    subscription,
    alreadyProcessed: result.alreadyProcessed,
  };
}

export async function getRenewalContextByToken(store, renewalToken) {
  const row = await store.getSubscriptionWithMerchantByToken(renewalToken);
  if (!row) {
    throw new HttpError(404, 'Lien de renouvellement invalide ou expiré.');
  }

  return {
    merchant: {
      id: row.merchant_id,
      business_name: row.business_name,
      commune: row.commune,
      whatsapp_phone: row.whatsapp_phone,
      vertical: row.vertical,
    },
    subscription: enrichSubscription(row),
  };
}
