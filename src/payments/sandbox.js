import crypto from 'node:crypto';
import { CONFIG, MOBILE_MONEY_OPERATORS } from '../config.js';
import { signWebhookPayload } from '../lib/auth.js';

export const sandboxProvider = {
  name: 'sandbox',

  async createCheckout({ externalRef, amountXof, operator, phoneNumber, planName }) {
    const op = MOBILE_MONEY_OPERATORS[operator] || MOBILE_MONEY_OPERATORS.wave;
    const providerTxId = `SBX-${operator.toUpperCase().slice(0, 3)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    return {
      provider: 'sandbox',
      providerTxId,
      checkoutUrl: `${CONFIG.appUrl}/#/paiement-test/${externalRef}`,
      instructions: op.ussdHint,
      sandbox: true,
      summary: `${planName} • ${amountXof.toLocaleString('fr-FR')} F CFA via ${op.name} (${phoneNumber})`,
    };
  },

  buildSignedWebhookPayload({ externalRef, status, providerTxId, reason = '' }) {
    const payload = JSON.stringify({
      externalRef,
      status,
      providerTxId: providerTxId || `SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      reason,
      timestamp: new Date().toISOString(),
    });
    const signature = signWebhookPayload(payload, CONFIG.webhookSecret);
    return { payload, signature };
  },
};
