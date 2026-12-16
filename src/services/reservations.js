import crypto from 'node:crypto';
import { formatXof } from '../config.js';
import { withTransaction } from '../db/database.js';
import { HttpError, formatWhatsAppUrl, isValidIvorianMobile, normalizeIvorianPhone } from '../lib/http.js';
import { safeParseJson, syncSubscriptionStates } from './subscriptions.js';

export function createReservation(db, payload) {
  syncSubscriptionStates(db);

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

  return withTransaction(db, () => {
    const listing = db
      .prepare(
        `SELECT l.*, m.business_name, m.whatsapp_phone, m.commune AS merchant_commune, m.landmark AS merchant_landmark,
                s.status AS sub_status
         FROM listings l
         JOIN merchants m ON m.id = l.merchant_id
         JOIN subscriptions s ON s.merchant_id = m.id
         WHERE l.id = ?`
      )
      .get(listingId);

    if (!listing) {
      throw new HttpError(404, 'Cette offre n’existe plus.');
    }
    if (listing.sub_status === 'suspended' || listing.sub_status === 'canceled') {
      throw new HttpError(409, 'Ce commerçant ne prend pas de réservations pour le moment.');
    }
    if (!listing.is_available || listing.stock_total <= 0) {
      throw new HttpError(409, 'Désolé, cette offre vient d’être épuisée.');
    }

    let nextStock = listing.stock_total;
    let nextSizesJson = listing.sizes_json;

    if (listing.category === 'chaussures') {
      if (!selectedSize) {
        throw new HttpError(400, 'Veuillez choisir votre pointure.');
      }
      const sizes = safeParseJson(listing.sizes_json, {});
      const availableForSize = Number(sizes[selectedSize] || 0);
      if (availableForSize < quantity) {
        throw new HttpError(
          409,
          availableForSize === 0
            ? `La pointure ${selectedSize} vient d’être réservée par un autre client.`
            : `Il ne reste que ${availableForSize} paire(s) en pointure ${selectedSize}.`
        );
      }
      sizes[selectedSize] = availableForSize - quantity;
      if (sizes[selectedSize] <= 0) delete sizes[selectedSize];
      nextSizesJson = JSON.stringify(sizes);
      nextStock = Object.values(sizes).reduce((acc, q) => acc + Number(q || 0), 0);
    } else {
      if (listing.stock_total < quantity) {
        throw new HttpError(
          409,
          `Il ne reste que ${listing.stock_total} portion(s) disponible(s) pour ce plat.`
        );
      }
      nextStock = listing.stock_total - quantity;
    }

    db.prepare(
      `UPDATE listings
       SET stock_total = ?,
           sizes_json = ?,
           is_available = CASE WHEN ? > 0 THEN is_available ELSE 0 END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextStock, nextSizesJson, nextStock, listing.id);

    const pickupCode = `TP-${crypto.randomInt(1000, 9999)}`;
    const totalXof = listing.price_xof * quantity;

    const id = db
      .prepare(
        `INSERT INTO reservations (
           listing_id, merchant_id, pickup_code, customer_name, customer_phone,
           quantity, selected_size, total_xof, pickup_time, note, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved')`
      )
      .run(
        listing.id,
        listing.merchant_id,
        pickupCode,
        customerName,
        customerPhone,
        quantity,
        selectedSize,
        totalXof,
        pickupTime || listing.pickup_until,
        note
      ).lastInsertRowid;

    const created = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);

    const detailLine =
      listing.category === 'chaussures'
        ? `${listing.title} — Pointure ${selectedSize} (x${quantity})`
        : `${listing.title} (x${quantity} portion${quantity > 1 ? 's' : ''})`;

    const waText = `Bonjour ${listing.business_name} 👋\nJ’ai réservé sur Tout Près Abidjan :\n• ${detailLine}\n• Total : ${formatXof(totalXof)}\n• Code retrait : ${pickupCode}\n• Passage prévu : ${created.pickup_time}\n• Nom : ${customerName}${note ? `\n• Note : ${note}` : ''}`;

    return {
      reservation: created,
      listing_title: listing.title,
      category: listing.category,
      merchant_name: listing.business_name,
      commune: listing.commune,
      landmark: listing.landmark || listing.merchant_landmark,
      remaining_stock: nextStock,
      whatsapp_url: formatWhatsAppUrl(listing.whatsapp_phone, waText),
    };
  });
}

export function getMerchantReservations(db, merchantId) {
  return db
    .prepare(
      `SELECT r.*, l.title AS listing_title, l.category, l.price_xof, l.image_url
       FROM reservations r
       JOIN listings l ON l.id = r.listing_id
       WHERE r.merchant_id = ?
       ORDER BY CASE r.status WHEN 'reserved' THEN 0 WHEN 'picked_up' THEN 1 ELSE 2 END, r.created_at DESC`
    )
    .all(merchantId)
    .map((r) => ({
      ...r,
      customer_whatsapp_url: formatWhatsAppUrl(
        r.customer_phone,
        `Bonjour ${r.customer_name}, ici ${r.pickup_code} sur Tout Près Abidjan : votre réservation "${r.listing_title}" (${formatXof(r.total_xof)}) est bien prête !`
      ),
    }));
}

export function updateReservationStatus(db, merchantId, reservationId, newStatus) {
  if (!['picked_up', 'canceled'].includes(newStatus)) {
    throw new HttpError(400, 'Statut invalide (picked_up ou canceled).');
  }

  return withTransaction(db, () => {
    const reservation = db
      .prepare('SELECT * FROM reservations WHERE id = ? AND merchant_id = ?')
      .get(reservationId, merchantId);

    if (!reservation) {
      throw new HttpError(404, 'Réservation introuvable.');
    }
    if (reservation.status !== 'reserved') {
      throw new HttpError(409, `Cette réservation est déjà marquée "${reservation.status}".`);
    }

    db.prepare(
      `UPDATE reservations SET status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(newStatus, reservation.id);

    // Restore stock atomically on cancellation
    if (newStatus === 'canceled') {
      const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(reservation.listing_id);
      if (listing) {
        if (listing.category === 'chaussures' && reservation.selected_size) {
          const sizes = safeParseJson(listing.sizes_json, {});
          sizes[reservation.selected_size] = Number(sizes[reservation.selected_size] || 0) + reservation.quantity;
          const total = Object.values(sizes).reduce((acc, q) => acc + Number(q || 0), 0);
          db.prepare(
            `UPDATE listings SET sizes_json = ?, stock_total = ?, is_available = 1, updated_at = datetime('now') WHERE id = ?`
          ).run(JSON.stringify(sizes), total, listing.id);
        } else {
          db.prepare(
            `UPDATE listings SET stock_total = stock_total + ?, is_available = 1, updated_at = datetime('now') WHERE id = ?`
          ).run(reservation.quantity, listing.id);
        }
      }
    }

    return db.prepare('SELECT * FROM reservations WHERE id = ?').get(reservation.id);
  });
}
