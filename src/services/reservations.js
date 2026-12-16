import crypto from 'node:crypto';
import { formatXof } from '../config.js';
import { HttpError, formatWhatsAppUrl, isValidIvorianMobile, normalizeIvorianPhone } from '../lib/http.js';

export async function createReservation(store, payload) {
  const listingId = Number(payload.listing_id);
  const customerName = String(payload.customer_name || '').trim();
  const customerPhone = normalizeIvorianPhone(payload.customer_phone);
  const quantity = Math.max(1, Math.round(Number(payload.quantity || 1)));
  const selectedSize = String(payload.selected_size || '').trim();
  const pickupTime = String(payload.pickup_time || '').trim();
  const note = String(payload.note || '').trim().slice(0, 200);

  if (!listingId) throw new HttpError(400, 'Offre non spécifiée.');
  if (customerName.length < 2) throw new HttpError(400, 'Indiquez votre prénom ou nom.');
  if (!isValidIvorianMobile(customerPhone)) {
    throw new HttpError(400, 'Indiquez un numéro WhatsApp ivoirien valide (ex. 07 08 11 22 33).');
  }

  const pickupCode = `TP-${crypto.randomInt(1000, 9999)}`;
  const result = await store.createReservationAtomic({
    listingId,
    pickupCode,
    customerName,
    customerPhone,
    quantity,
    selectedSize,
    pickupTime,
    note,
  });

  const detailLine = selectedSize
    ? `${result.listing_title} - Taille/Pointure ${selectedSize} (x${quantity})`
    : result.category === 'repas'
    ? `${result.listing_title} (x${quantity} portion${quantity > 1 ? 's' : ''})`
    : `${result.listing_title} (x${quantity})`;

  const waText = `Bonjour ${result.merchant_name} 👋\nJ’ai réservé sur Tout Près Côte d’Ivoire :\n• ${detailLine}\n• Total : ${formatXof(result.reservation.total_xof)}\n• Code retrait : ${result.reservation.pickup_code}\n• Passage prévu : ${result.reservation.pickup_time}\n• Nom : ${customerName}${note ? `\n• Note : ${note}` : ''}`;

  return {
    reservation: result.reservation,
    listing_title: result.listing_title,
    category: result.category,
    merchant_name: result.merchant_name,
    commune: result.commune,
    landmark: result.landmark,
    remaining_stock: result.remaining_stock,
    whatsapp_url: formatWhatsAppUrl(result.merchant_whatsapp, waText),
  };
}

export async function getMerchantReservations(store, merchantId) {
  const rows = await store.getMerchantReservations(merchantId);
  return rows.map((r) => ({
    ...r,
    customer_whatsapp_url: formatWhatsAppUrl(
      r.customer_phone,
      `Bonjour ${r.customer_name}, ici ${r.pickup_code} sur Tout Près Côte d’Ivoire : votre réservation "${r.listing_title}" (${formatXof(r.total_xof)}) est bien prête !`
    ),
  }));
}

export async function updateReservationStatus(store, merchantId, reservationId, newStatus) {
  return store.updateReservationStatusAtomic(merchantId, reservationId, newStatus);
}
