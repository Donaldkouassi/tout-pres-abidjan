import crypto from 'node:crypto';
import { CONFIG } from '../config.js';
import { HttpError } from '../lib/http.js';

/**
 * Adaptateur CinetPay v2 pour la Côte d'Ivoire (XOF)
 * Couvre Wave, Orange Money CI, MTN MoMo CI et Moov Money CI dans une seule API.
 */
export const cinetpayProvider = {
  name: 'cinetpay',

  async createCheckout({ externalRef, amountXof, phoneNumber, planName, merchant }) {
    if (!CONFIG.cinetpay.apiKey || !CONFIG.cinetpay.siteId) {
      throw new HttpError(
        503,
        'Clés CinetPay manquantes. Configurez CINETPAY_API_KEY et CINETPAY_SITE_ID dans .env ou utilisez PAYMENT_MODE=sandbox.'
      );
    }

    const body = {
      apikey: CONFIG.cinetpay.apiKey,
      site_id: CONFIG.cinetpay.siteId,
      transaction_id: externalRef,
      amount: Math.round(amountXof),
      currency: 'XOF',
      description: `Tout Près Abidjan - ${planName}`,
      notify_url: `${CONFIG.appUrl}/api/webhooks/cinetpay`,
      return_url: `${CONFIG.appUrl}/#/abonnement?ref=${encodeURIComponent(externalRef)}`,
      channels: 'MOBILE_MONEY',
      lang: 'FR',
      customer_name: merchant.business_name,
      customer_surname: merchant.commune,
      customer_phone_number: phoneNumber,
      customer_country: 'CI',
      customer_city: 'Abidjan',
    };

    const response = await fetch(CONFIG.cinetpay.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const json = await response.json();
    if (!response.ok || json.code !== '201' || !json.data?.payment_url) {
      throw new HttpError(502, `Erreur CinetPay : ${json.message || 'Impossible de créer le paiement.'}`);
    }

    return {
      provider: 'cinetpay',
      providerTxId: json.data.payment_token || externalRef,
      checkoutUrl: json.data.payment_url,
      instructions: 'Finalisez le paiement Mobile Money sur la page sécurisée CinetPay.',
      sandbox: false,
    };
  },

  async verifyTransaction(externalRef) {
    if (!CONFIG.cinetpay.apiKey || !CONFIG.cinetpay.siteId) {
      throw new HttpError(503, 'Clés CinetPay non configurées.');
    }

    const response = await fetch(CONFIG.cinetpay.verifyEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey: CONFIG.cinetpay.apiKey,
        site_id: CONFIG.cinetpay.siteId,
        transaction_id: externalRef,
      }),
    });

    const json = await response.json();
    const status = json?.data?.status === 'ACCEPTED' ? 'paid' : json?.data?.status === 'REFUSED' ? 'failed' : 'pending';
    return {
      status,
      providerTxId: json?.data?.operator_id || externalRef,
      raw: json,
    };
  },

  verifyWebhookToken(payload, xTokenHeader) {
    if (!CONFIG.cinetpay.secretKey || !xTokenHeader) return false;
    const fields = [
      payload.cpm_site_id,
      payload.cpm_trans_id,
      payload.cpm_trans_date,
      payload.cpm_amount,
      payload.cpm_currency,
      payload.signature,
      payload.payment_method,
      payload.cel_phone_num,
      payload.cpm_phone_prefixe,
      payload.cpm_language,
      payload.cpm_version,
      payload.cpm_payment_config,
      payload.cpm_page_action,
      payload.cpm_custom,
      payload.cpm_designation,
      payload.cpm_error_message,
    ]
      .map((v) => (v == null ? '' : String(v)))
      .join('');

    const expected = crypto
      .createHmac('sha256', CONFIG.cinetpay.secretKey)
      .update(fields)
      .digest('hex');

    const a = Buffer.from(String(xTokenHeader), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
};
