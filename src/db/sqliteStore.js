import { createDatabase, withTransaction } from './database.js';
import { seedDatabase } from './seed.js';
import { HttpError } from '../lib/http.js';

function parseJson(val, fallback = {}) {
  if (val && typeof val === 'object') return val;
  try {
    return JSON.parse(val || '{}');
  } catch {
    return fallback;
  }
}

function normalizeListingRow(row) {
  if (!row) return null;
  return {
    ...row,
    details_json: parseJson(row.details_json, {}),
    sizes_json: parseJson(row.sizes_json, {}),
    is_available: Boolean(row.is_available),
    verified: Boolean(row.verified),
  };
}

function normalizePaymentRow(row) {
  if (!row) return null;
  return {
    ...row,
    webhook_verified: Boolean(row.webhook_verified),
    metadata_json: parseJson(row.metadata_json, {}),
  };
}

export function createSqliteStore({ dbPath, autoSeed = true } = {}) {
  const db = createDatabase(dbPath);
  if (autoSeed) {
    seedDatabase(db);
  }

  return {
    engine: 'sqlite',
    rawDb: db,

    close() {
      db.close();
    },

    async syncSubscriptionStates() {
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
    },

    async getPublicMetaStats() {
      await this.syncSubscriptionStates();
      return db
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
    },

    async findUserWithMerchantById(userId) {
      return (
        db
          .prepare(
            `SELECT u.id, u.email, u.phone, u.full_name, u.role,
                    m.id AS merchant_id, m.business_name, m.vertical, m.commune, m.whatsapp_phone, m.address, m.landmark, m.description, m.verified
             FROM users u
             LEFT JOIN merchants m ON m.user_id = u.id
             WHERE u.id = ?`
          )
          .get(userId) || null
      );
    },

    async findUserByEmail(email) {
      return db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email.toLowerCase()) || null;
    },

    async registerMerchant({
      email,
      phone,
      passwordHash,
      fullName,
      businessName,
      vertical,
      commune,
      landmark,
      trialStart,
      trialEnd,
      graceEnd,
      renewalToken,
    }) {
      return withTransaction(db, () => {
        const userId = db
          .prepare(
            `INSERT INTO users (email, phone, password_hash, full_name, role)
             VALUES (?, ?, ?, ?, 'merchant')`
          )
          .run(email, phone, passwordHash, fullName).lastInsertRowid;

        const merchantId = db
          .prepare(
            `INSERT INTO merchants (user_id, business_name, vertical, commune, landmark, whatsapp_phone, description, verified)
             VALUES (?, ?, ?, ?, ?, ?, '', 1)`
          )
          .run(userId, businessName, vertical, commune, landmark, phone).lastInsertRowid;

        db.prepare(
          `INSERT INTO subscriptions (merchant_id, plan_code, status, current_period_start, current_period_end, grace_period_end, renewal_token)
           VALUES (?, 'trial', 'trial', ?, ?, ?, ?)`
        ).run(merchantId, trialStart, trialEnd, graceEnd, renewalToken);

        return { userId: Number(userId), merchantId: Number(merchantId) };
      });
    },

    async getMerchantById(merchantId) {
      return db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId) || null;
    },

    async getSubscriptionWithMerchantByMerchantId(merchantId) {
      await this.syncSubscriptionStates();
      return (
        db
          .prepare(
            `SELECT s.*, m.business_name, m.commune, m.whatsapp_phone, m.vertical
             FROM subscriptions s
             JOIN merchants m ON m.id = s.merchant_id
             WHERE s.merchant_id = ?`
          )
          .get(merchantId) || null
      );
    },

    async getSubscriptionWithMerchantByToken(renewalToken) {
      await this.syncSubscriptionStates();
      return (
        db
          .prepare(
            `SELECT s.*, m.business_name, m.commune, m.whatsapp_phone, m.vertical
             FROM subscriptions s
             JOIN merchants m ON m.id = s.merchant_id
             WHERE s.renewal_token = ?`
          )
          .get(renewalToken) || null
      );
    },

    async searchListings(filters = {}) {
      await this.syncSubscriptionStates();
      const conditions = [`s.status IN ('trial', 'active', 'past_due')`];
      const params = [];

      if (filters.category && ['repas', 'chaussures'].includes(filters.category)) {
        conditions.push('l.category = ?');
        params.push(filters.category);
      }
      if (filters.commune && filters.commune !== 'all') {
        conditions.push('LOWER(l.commune) = LOWER(?)');
        params.push(filters.commune.trim());
      }
      if (filters.maxPrice && Number(filters.maxPrice) > 0) {
        conditions.push('l.price_xof <= ?');
        params.push(Number(filters.maxPrice));
      }
      if (filters.onlyAvailable !== 'false') {
        conditions.push('l.is_available = 1 AND l.stock_total > 0');
      }
      if (filters.q && filters.q.trim()) {
        const like = `%${filters.q.trim().toLowerCase()}%`;
        conditions.push(
          '(LOWER(l.title) LIKE ? OR LOWER(l.description) LIKE ? OR LOWER(l.commune) LIKE ? OR LOWER(m.business_name) LIKE ? OR LOWER(l.details_json) LIKE ?)'
        );
        params.push(like, like, like, like, like);
      }

      let orderBy = `CASE WHEN s.plan_code LIKE 'pro_%' THEN 0 ELSE 1 END ASC, l.confirmed_at DESC`;
      if (filters.sort === 'price_asc') orderBy = 'l.price_xof ASC, l.confirmed_at DESC';
      else if (filters.sort === 'price_desc') orderBy = 'l.price_xof DESC, l.confirmed_at DESC';
      else if (filters.sort === 'recent') orderBy = 'l.confirmed_at DESC';

      const rows = db
        .prepare(
          `SELECT l.*, m.business_name, m.commune AS merchant_commune, m.landmark AS merchant_landmark,
                  m.whatsapp_phone, m.verified, s.plan_code
           FROM listings l
           JOIN merchants m ON m.id = l.merchant_id
           JOIN subscriptions s ON s.merchant_id = m.id
           WHERE ${conditions.join(' AND ')}
           ORDER BY ${orderBy}`
        )
        .all(...params);

      return rows.map(normalizeListingRow);
    },

    async getMerchantListings(merchantId) {
      const rows = db
        .prepare(
          `SELECT l.*, m.business_name, m.commune AS merchant_commune, m.landmark AS merchant_landmark,
                  m.whatsapp_phone, m.verified, s.plan_code
           FROM listings l
           JOIN merchants m ON m.id = l.merchant_id
           JOIN subscriptions s ON s.merchant_id = m.id
           WHERE l.merchant_id = ?
           ORDER BY l.updated_at DESC, l.id DESC`
        )
        .all(merchantId);
      return rows.map(normalizeListingRow);
    },

    async countMerchantListings(merchantId, excludeListingId = null) {
      const row = excludeListingId
        ? db.prepare('SELECT COUNT(*) AS count FROM listings WHERE merchant_id = ? AND id != ?').get(merchantId, excludeListingId)
        : db.prepare('SELECT COUNT(*) AS count FROM listings WHERE merchant_id = ?').get(merchantId);
      return row.count;
    },

    async getListingById(listingId) {
      const row = db
        .prepare(
          `SELECT l.*, m.business_name, m.commune AS merchant_commune, m.landmark AS merchant_landmark,
                  m.whatsapp_phone, m.verified, s.plan_code
           FROM listings l
           JOIN merchants m ON m.id = l.merchant_id
           JOIN subscriptions s ON s.merchant_id = m.id
           WHERE l.id = ?`
        )
        .get(listingId);
      return normalizeListingRow(row);
    },

    async createListing(data) {
      const id = db
        .prepare(
          `INSERT INTO listings (
             merchant_id, category, title, description, price_xof, commune, landmark,
             image_url, details_json, stock_total, sizes_json, pickup_until, is_available, confirmed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          data.merchant_id,
          data.category,
          data.title,
          data.description,
          data.price_xof,
          data.commune,
          data.landmark,
          data.image_url,
          JSON.stringify(data.details_json || {}),
          data.stock_total,
          JSON.stringify(data.sizes_json || {}),
          data.pickup_until,
          new Date().toISOString()
        ).lastInsertRowid;

      return this.getListingById(Number(id));
    },

    async getRawMerchantListing(merchantId, listingId) {
      const row = db
        .prepare('SELECT * FROM listings WHERE id = ? AND merchant_id = ?')
        .get(listingId, merchantId);
      return row ? { ...row, sizes_json: parseJson(row.sizes_json, {}), details_json: parseJson(row.details_json, {}) } : null;
    },

    async updateListingFields(listingId, fields) {
      const sets = [];
      const vals = [];
      for (const [k, v] of Object.entries(fields)) {
        sets.push(`${k} = ?`);
        if (k === 'sizes_json' || k === 'details_json') {
          vals.push(typeof v === 'string' ? v : JSON.stringify(v));
        } else if (typeof v === 'boolean') {
          vals.push(v ? 1 : 0);
        } else {
          vals.push(v);
        }
      }
      sets.push(`updated_at = datetime('now')`);
      vals.push(listingId);
      db.prepare(`UPDATE listings SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      return this.getListingById(listingId);
    },

    async confirmAllMerchantListingsFresh(merchantId) {
      const nowIso = new Date().toISOString();
      const result = db
        .prepare(
          `UPDATE listings
           SET confirmed_at = ?, updated_at = datetime('now')
           WHERE merchant_id = ? AND stock_total > 0`
        )
        .run(nowIso, merchantId);
      return { updated: result.changes, confirmed_at: nowIso };
    },

    async deleteListing(merchantId, listingId) {
      const result = db.prepare('DELETE FROM listings WHERE id = ? AND merchant_id = ?').run(listingId, merchantId);
      return result.changes > 0;
    },

    async createReservationAtomic({
      listingId,
      pickupCode,
      customerName,
      customerPhone,
      quantity,
      selectedSize,
      pickupTime,
      note,
    }) {
      await this.syncSubscriptionStates();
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

        if (!listing) throw new HttpError(404, 'Cette offre n’existe plus.');
        if (listing.sub_status === 'suspended' || listing.sub_status === 'canceled') {
          throw new HttpError(409, 'Ce commerçant ne prend pas de réservations pour le moment.');
        }
        if (!listing.is_available || listing.stock_total <= 0) {
          throw new HttpError(409, 'Désolé, cette offre vient d’être épuisée.');
        }

        let nextStock = listing.stock_total;
        let nextSizesJson = listing.sizes_json;
        const parsedSizes = parseJson(listing.sizes_json, {});
        const hasSizes = Object.keys(parsedSizes).length > 0;

        if (hasSizes) {
          if (!selectedSize) throw new HttpError(400, 'Veuillez choisir une taille ou une pointure.');
          const availableForSize = Number(parsedSizes[selectedSize] || 0);
          if (availableForSize < quantity) {
            throw new HttpError(
              409,
              availableForSize === 0
                ? `La taille/pointure ${selectedSize} vient d’être réservée par un autre client.`
                : `Il ne reste que ${availableForSize} article(s) en taille/pointure ${selectedSize}.`
            );
          }
          parsedSizes[selectedSize] = availableForSize - quantity;
          if (parsedSizes[selectedSize] <= 0) delete parsedSizes[selectedSize];
          nextSizesJson = JSON.stringify(parsedSizes);
          nextStock = Object.values(parsedSizes).reduce((acc, q) => acc + Number(q || 0), 0);
        } else {
          if (listing.stock_total < quantity) {
            throw new HttpError(409, `Il ne reste que ${listing.stock_total} unité(s) disponible(s) pour cette offre.`);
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
        return {
          reservation: created,
          listing_title: listing.title,
          category: listing.category,
          merchant_name: listing.business_name,
          merchant_whatsapp: listing.whatsapp_phone,
          commune: listing.commune,
          landmark: listing.landmark || listing.merchant_landmark,
          remaining_stock: nextStock,
        };
      });
    },

    async lookupReservationByCode(code) {
      return (
        db
          .prepare(
            `SELECT r.*, l.title AS listing_title, l.category, l.commune, l.landmark, m.business_name, m.whatsapp_phone
             FROM reservations r
             JOIN listings l ON l.id = r.listing_id
             JOIN merchants m ON m.id = r.merchant_id
             WHERE UPPER(r.pickup_code) = ?`
          )
          .get(code.toUpperCase()) || null
      );
    },

    async getMerchantReservations(merchantId) {
      return db
        .prepare(
          `SELECT r.*, l.title AS listing_title, l.category, l.price_xof, l.image_url
           FROM reservations r
           JOIN listings l ON l.id = r.listing_id
           WHERE r.merchant_id = ?
           ORDER BY CASE r.status WHEN 'reserved' THEN 0 WHEN 'picked_up' THEN 1 ELSE 2 END, r.created_at DESC`
        )
        .all(merchantId);
    },

    async updateReservationStatusAtomic(merchantId, reservationId, newStatus) {
      if (!['picked_up', 'canceled'].includes(newStatus)) {
        throw new HttpError(400, 'Statut invalide (picked_up ou canceled).');
      }
      return withTransaction(db, () => {
        const reservation = db
          .prepare('SELECT * FROM reservations WHERE id = ? AND merchant_id = ?')
          .get(reservationId, merchantId);

        if (!reservation) throw new HttpError(404, 'Réservation introuvable.');
        if (reservation.status !== 'reserved') {
          throw new HttpError(409, `Cette réservation est déjà marquée "${reservation.status}".`);
        }

        db.prepare(`UPDATE reservations SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, reservation.id);

        if (newStatus === 'canceled') {
          const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(reservation.listing_id);
          if (listing) {
            if (reservation.selected_size) {
              const sizes = parseJson(listing.sizes_json, {});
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
    },

    async createPayment(data) {
      const id = db
        .prepare(
          `INSERT INTO payments (
             merchant_id, subscription_id, plan_code, amount_xof, currency, operator, provider,
             phone_number, external_ref, provider_tx_id, invoice_number, status, checkout_url, webhook_verified, metadata_json
           ) VALUES (?, ?, ?, ?, 'XOF', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.merchant_id,
          data.subscription_id,
          data.plan_code,
          data.amount_xof,
          data.operator,
          data.provider,
          data.phone_number,
          data.external_ref,
          data.provider_tx_id || null,
          data.invoice_number,
          data.status || 'pending',
          data.checkout_url || null,
          data.webhook_verified ? 1 : 0,
          JSON.stringify(data.metadata_json || {})
        ).lastInsertRowid;

      return normalizePaymentRow(db.prepare('SELECT * FROM payments WHERE id = ?').get(id));
    },

    async getPaymentByExternalRef(externalRef) {
      return normalizePaymentRow(db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(externalRef));
    },

    async getPaymentById(paymentId) {
      return normalizePaymentRow(db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId));
    },

    async updatePaymentProof(paymentId, { providerTxId, metadata }) {
      db.prepare(`UPDATE payments SET provider_tx_id = ?, metadata_json = ? WHERE id = ?`).run(
        providerTxId,
        JSON.stringify(metadata),
        paymentId
      );
      return this.getPaymentById(paymentId);
    },

    async getMerchantPayments(merchantId, limit = 25) {
      return db
        .prepare('SELECT * FROM payments WHERE merchant_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(merchantId, limit)
        .map(normalizePaymentRow);
    },

    async processPaymentWebhookAtomic({
      externalRef,
      status,
      providerTxId = null,
      webhookVerified = true,
      reason = '',
      durationDays = 30,
      graceDays = 4,
    }) {
      return withTransaction(db, () => {
        const payment = db.prepare('SELECT * FROM payments WHERE external_ref = ?').get(externalRef);
        if (!payment) throw new HttpError(404, `Transaction introuvable : ${externalRef}`);

        if (payment.status === 'paid') {
          return { payment: normalizePaymentRow(payment), merchantId: payment.merchant_id, alreadyProcessed: true };
        }

        const normalizedStatus = ['paid', 'failed', 'canceled'].includes(status) ? status : 'failed';

        if (normalizedStatus !== 'paid') {
          const meta = parseJson(payment.metadata_json, {});
          meta.reason = reason || (normalizedStatus === 'canceled' ? 'Annulé par le client' : 'Paiement refusé / solde insuffisant');
          db.prepare(
            `UPDATE payments
             SET status = ?, provider_tx_id = COALESCE(?, provider_tx_id), webhook_verified = ?, metadata_json = ?
             WHERE id = ?`
          ).run(normalizedStatus, providerTxId, webhookVerified ? 1 : 0, JSON.stringify(meta), payment.id);

          return {
            payment: normalizePaymentRow(db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id)),
            merchantId: payment.merchant_id,
            alreadyProcessed: false,
          };
        }

        const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(payment.subscription_id);
        const now = new Date();
        const currentEnd = new Date(sub.current_period_end);
        const anchor = sub.status === 'active' && currentEnd.getTime() > now.getTime() ? currentEnd : now;
        const newEnd = new Date(anchor.getTime() + durationDays * 24 * 60 * 60 * 1000);
        const newGrace = new Date(newEnd.getTime() + graceDays * 24 * 60 * 60 * 1000);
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
        ).run(payment.plan_code, nowIso, newEnd.toISOString(), newGrace.toISOString(), sub.id);

        return {
          payment: normalizePaymentRow(db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id)),
          merchantId: payment.merchant_id,
          alreadyProcessed: false,
        };
      });
    },

    async getAdminOverviewData() {
      await this.syncSubscriptionStates();
      const merchants = db
        .prepare(
          `SELECT m.*, u.email, u.full_name,
                  (SELECT COUNT(*) FROM listings l WHERE l.merchant_id = m.id AND l.is_available = 1) AS active_listings,
                  (SELECT COUNT(*) FROM reservations r WHERE r.merchant_id = m.id AND r.status = 'picked_up') AS confirmed_pickups
           FROM merchants m
           JOIN users u ON u.id = m.user_id
           ORDER BY m.created_at DESC`
        )
        .all();

      const payments = db
        .prepare(
          `SELECT p.*, m.business_name, m.commune
           FROM payments p
           JOIN merchants m ON m.id = p.merchant_id
           ORDER BY p.created_at DESC LIMIT 40`
        )
        .all()
        .map(normalizePaymentRow);

      const reservationsStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN status = 'picked_up' THEN 1 ELSE 0 END) AS picked_up,
             COALESCE(SUM(CASE WHEN status = 'picked_up' THEN total_xof ELSE 0 END), 0) AS gmv_xof
           FROM reservations`
        )
        .get();

      return { merchants, payments, reservationsStats };
    },

    async updateSubscriptionAdmin(merchantId, patch) {
      const sets = [];
      const vals = [];
      for (const [k, v] of Object.entries(patch)) {
        sets.push(`${k} = ?`);
        vals.push(v);
      }
      sets.push(`updated_at = datetime('now')`);
      vals.push(merchantId);
      db.prepare(`UPDATE subscriptions SET ${sets.join(', ')} WHERE merchant_id = ?`).run(...vals);
    },

    async purgeDemoListings() {
      const result = db.prepare(`DELETE FROM listings WHERE details_json LIKE '%"isDemo":true%'`).run();
      return result.changes;
    },
  };
}
