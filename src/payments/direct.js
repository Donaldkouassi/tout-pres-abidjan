import { CONFIG, MOBILE_MONEY_OPERATORS, formatXof } from '../config.js';
import { formatWhatsAppUrl } from '../lib/http.js';

/**
 * Paiement Direct Mobile Money (0 F CFA de frais d'abonnement PSP, zéro KYC préalable).
 * Le commerçant envoie directement sur le numéro Wave ou Orange Money du fondateur (07 78 63 98 67),
 * soumet sa référence de transfert / capture WhatsApp, et l'admin valide en 1 clic.
 */
export const directProvider = {
  name: 'direct',

  async createCheckout({ externalRef, amountXof, operator, phoneNumber, planName, merchant }) {
    const op = MOBILE_MONEY_OPERATORS[operator] || MOBILE_MONEY_OPERATORS.wave;
    const recipientNumber =
      operator === 'orange_money' ? CONFIG.directPayment.orangeNumber : CONFIG.directPayment.waveNumber;

    const waMessage =
      `Bonjour Donald 👋\n` +
      `Je viens de payer mon abonnement Tout Près Côte d’Ivoire :\n` +
      `• Commerce : ${merchant.business_name} (${merchant.commune})\n` +
      `• Forfait : ${planName}\n` +
      `• Montant : ${formatXof(amountXof)}\n` +
      `• Moyen : ${op.name}\n` +
      `• Mon numéro : ${phoneNumber}\n` +
      `• Réf : ${externalRef}\n` +
      `Voici ma capture d’écran / référence de transfert :`;

    return {
      provider: 'direct',
      providerTxId: `DIR-${externalRef.slice(-6)}`,
      checkoutUrl: `${CONFIG.appUrl}/#/abonnement?ref=${encodeURIComponent(externalRef)}`,
      direct: true,
      sandbox: false,
      recipientNumber,
      recipientName: CONFIG.directPayment.ownerName,
      whatsappProofUrl: formatWhatsAppUrl(CONFIG.directPayment.whatsappNumber, waMessage),
      instructions:
        operator === 'orange_money'
          ? `Envoyez ${formatXof(amountXof)} par Orange Money (#144# ou Max it) au ${recipientNumber}, puis indiquez l’ID de transaction reçu par SMS.`
          : `Ouvrez Wave et envoyez ${formatXof(amountXof)} au ${recipientNumber} (${CONFIG.directPayment.ownerName}), puis indiquez la référence de transfert ou envoyez la capture sur WhatsApp.`,
    };
  },
};
