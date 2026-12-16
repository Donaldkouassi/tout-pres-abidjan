import crypto from 'node:crypto';
import { CONFIG } from '../config.js';
import { HttpError } from '../lib/http.js';

/**
 * Adaptateur Wave Business Checkout API (Côte d'Ivoire - XOF)
 * Idéal pour réduire les frais (~1 %) sur les abonnements Wave à Abidjan.
 */
export const waveProvider = {
  name: 'wave',

  async createCheckout({ externalRef, amountXof }) {
    if (!CONFIG.wave.apiKey) {
      throw new HttpError(
        503,
        'Clé Wave Business manquante. Configurez WAVE_API_KEY dans .env ou utilisez PAYMENT_MODE=sandbox.'
      );
    }

    const response = await fetch(CONFIG.wave.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${CONFIG.wave.apiKey}`,
      },
      body: JSON.stringify({
        amount: String(Math.round(amountXof)),
        currency: 'XOF',
        client_reference: externalRef,
        success_url: `${CONFIG.appUrl}/#/abonnement?ref=${encodeURIComponent(externalRef)}&status=success`,
        error_url: `${CONFIG.appUrl}/#/abonnement?ref=${encodeURIComponent(externalRef)}&status=error`,
      }),
    });

    const json = await response.json();
    if (!response.ok || !json.wave_launch_url) {
      throw new HttpError(502, `Erreur Wave Business : ${json.message || 'Impossible de créer la session.'}`);
    }

    return {
      provider: 'wave',
      providerTxId: json.id,
      checkoutUrl: json.wave_launch_url,
      instructions: 'Ouvrez Wave sur votre téléphone et confirmez le paiement.',
      sandbox: false,
    };
  },

  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!CONFIG.wave.webhookSecret || !signatureHeader) return false;
    const parts = Object.fromEntries(
      String(signatureHeader)
        .split(',')
        .map((pair) => pair.split('=').map((s) => s.trim()))
    );
    if (!parts.t || !parts.v1) return false;
    const signedPayload = `${parts.t}${rawBody}`;
    const expected = crypto
      .createHmac('sha256', CONFIG.wave.webhookSecret)
      .update(signedPayload)
      .digest('hex');

    const a = Buffer.from(parts.v1, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  },
};
