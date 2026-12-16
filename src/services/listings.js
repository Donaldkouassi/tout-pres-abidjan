import { ABIDJAN_COMMUNES } from '../config.js';
import { HttpError } from '../lib/http.js';
import { canMerchantPublish, safeParseJson, syncSubscriptionStates } from './subscriptions.js';

function formatListingRow(row) {
  const details = safeParseJson(row.details_json, {});
  const sizes = safeParseJson(row.sizes_json, {});
  const availableSizes = Object.entries(sizes)
    .filter(([, qty]) => Number(qty) > 0)
    .map(([size, qty]) => ({ size, qty: Number(qty) }))
    .sort((a, b) => Number(a.size) - Number(b.size));

  return {
    id: row.id,
    merchant_id: row.merchant_id,
    category: row.category,
    title: row.title,
    description: row.description,
    price_xof: row.price_xof,
    commune: row.commune,
    landmark: row.landmark || row.merchant_landmark || '',
    image_url: row.image_url,
    details,
    stock_total: row.stock_total,
    sizes,
    available_sizes: availableSizes,
    pickup_until: row.pickup_until,
    is_available: Boolean(row.is_available) && row.stock_total > 0,
    confirmed_at: row.confirmed_at,
    created_at: row.created_at,
    merchant: {
      id: row.merchant_id,
      business_name: row.business_name,
      commune: row.merchant_commune || row.commune,
      whatsapp_phone: row.whatsapp_phone,
      verified: Boolean(row.verified),
      plan_code: row.plan_code,
      featured: row.plan_code?.startsWith('pro_'),
    },
  };
}

export function searchListings(db, filters = {}) {
  syncSubscriptionStates(db);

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
  if (filters.sort === 'price_asc') {
    orderBy = 'l.price_xof ASC, l.confirmed_at DESC';
  } else if (filters.sort === 'price_desc') {
    orderBy = 'l.price_xof DESC, l.confirmed_at DESC';
  } else if (filters.sort === 'recent') {
    orderBy = 'l.confirmed_at DESC';
  }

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

  let results = rows.map(formatListingRow);

  // Exact shoe size filter
  if (filters.size && String(filters.size).trim()) {
    const targetSize = String(filters.size).trim();
    results = results.filter((item) => {
      if (item.category !== 'chaussures') return false;
      return Number(item.sizes?.[targetSize] || 0) > 0;
    });
  }

  return results;
}

export function getMerchantListings(db, merchantId) {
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

  return rows.map(formatListingRow);
}

export function createListing(db, merchant, payload) {
  const gate = canMerchantPublish(db, merchant.id);
  if (!gate.allowed) {
    throw new HttpError(402, gate.reason);
  }

  const category = payload.category;
  if (!['repas', 'chaussures'].includes(category)) {
    throw new HttpError(400, 'Catégorie invalide (repas ou chaussures).');
  }

  const title = String(payload.title || '').trim();
  if (title.length < 3) {
    throw new HttpError(400, 'Donnez un titre clair (ex. Foutou banane sauce graine ou Mocassins noirs).');
  }

  const priceXof = Math.round(Number(payload.price_xof));
  if (!Number.isFinite(priceXof) || priceXof < 200) {
    throw new HttpError(400, 'Le prix en F CFA doit être d’au moins 200 F CFA.');
  }

  const commune = ABIDJAN_COMMUNES.includes(payload.commune) ? payload.commune : merchant.commune;
  const description = String(payload.description || '').trim();
  const landmark = String(payload.landmark || merchant.landmark || '').trim();
  const pickupUntil = String(payload.pickup_until || (category === 'repas' ? '15h00' : '19h00')).trim();

  let stockTotal = 0;
  let sizesObj = {};

  if (category === 'chaussures') {
    sizesObj = normalizeSizesMap(payload.sizes);
    stockTotal = Object.values(sizesObj).reduce((acc, qty) => acc + qty, 0);
    if (stockTotal <= 0) {
      throw new HttpError(400, 'Indiquez au moins une pointure disponible avec une quantité > 0.');
    }
  } else {
    stockTotal = Math.max(0, Math.round(Number(payload.stock_total || 0)));
    if (stockTotal <= 0) {
      throw new HttpError(400, 'Indiquez le nombre de portions disponibles (au moins 1).');
    }
  }

  const details = {};
  if (payload.included) details.included = String(payload.included).trim();
  if (payload.color) details.color = String(payload.color).trim();
  if (payload.condition) details.condition = String(payload.condition).trim();
  if (payload.holdDuration) details.holdDuration = String(payload.holdDuration).trim();

  const defaultImage = category === 'repas' ? '/uploads/seed-foutou.jpg' : '/uploads/seed-sneakers.jpg';
  const imageUrl = payload.image_url ? String(payload.image_url).trim() : defaultImage;

  const id = db
    .prepare(
      `INSERT INTO listings (
         merchant_id, category, title, description, price_xof, commune, landmark,
         image_url, details_json, stock_total, sizes_json, pickup_until, is_available, confirmed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      merchant.id,
      category,
      title,
      description,
      priceXof,
      commune,
      landmark,
      imageUrl,
      JSON.stringify(details),
      stockTotal,
      JSON.stringify(sizesObj),
      pickupUntil,
      new Date().toISOString()
    ).lastInsertRowid;

  return getListingById(db, id);
}

export function getListingById(db, listingId) {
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

  return row ? formatListingRow(row) : null;
}

export function updateMerchantListing(db, merchantId, listingId, patch) {
  const existing = db
    .prepare('SELECT * FROM listings WHERE id = ? AND merchant_id = ?')
    .get(listingId, merchantId);

  if (!existing) {
    throw new HttpError(404, 'Offre introuvable.');
  }

  const nowIso = new Date().toISOString();

  // Quick action: confirm availability today
  if (patch.action === 'confirm_fresh') {
    db.prepare(
      `UPDATE listings SET confirmed_at = ?, is_available = CASE WHEN stock_total > 0 THEN 1 ELSE 0 END, updated_at = datetime('now') WHERE id = ?`
    ).run(nowIso, listingId);
    return getListingById(db, listingId);
  }

  // Quick action: mark sold out
  if (patch.action === 'mark_sold_out') {
    db.prepare(
      `UPDATE listings SET is_available = 0, updated_at = datetime('now') WHERE id = ?`
    ).run(listingId);
    return getListingById(db, listingId);
  }

  // Quick action: restock portions (+N)
  if (patch.action === 'restock' && existing.category === 'repas') {
    const delta = Math.max(1, Math.round(Number(patch.delta || 5)));
    db.prepare(
      `UPDATE listings SET stock_total = stock_total + ?, is_available = 1, confirmed_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(delta, nowIso, listingId);
    return getListingById(db, listingId);
  }

  const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
  const description = patch.description !== undefined ? String(patch.description).trim() : existing.description;
  const priceXof = patch.price_xof !== undefined ? Math.round(Number(patch.price_xof)) : existing.price_xof;
  const pickupUntil = patch.pickup_until !== undefined ? String(patch.pickup_until).trim() : existing.pickup_until;
  const isAvailable = patch.is_available !== undefined ? (patch.is_available ? 1 : 0) : existing.is_available;

  let stockTotal = existing.stock_total;
  let sizesJson = existing.sizes_json;

  if (existing.category === 'chaussures' && patch.sizes !== undefined) {
    const normalized = normalizeSizesMap(patch.sizes);
    sizesJson = JSON.stringify(normalized);
    stockTotal = Object.values(normalized).reduce((acc, qty) => acc + qty, 0);
  } else if (patch.stock_total !== undefined) {
    stockTotal = Math.max(0, Math.round(Number(patch.stock_total)));
  }

  db.prepare(
    `UPDATE listings
     SET title = ?, description = ?, price_xof = ?, stock_total = ?, sizes_json = ?,
         pickup_until = ?, is_available = ?, confirmed_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(title, description, priceXof, stockTotal, sizesJson, pickupUntil, stockTotal > 0 ? isAvailable : 0, nowIso, listingId);

  return getListingById(db, listingId);
}

export function deleteMerchantListing(db, merchantId, listingId) {
  const result = db.prepare('DELETE FROM listings WHERE id = ? AND merchant_id = ?').run(listingId, merchantId);
  if (result.changes === 0) {
    throw new HttpError(404, 'Offre introuvable.');
  }
  return true;
}

function normalizeSizesMap(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [size, qty] of Object.entries(input)) {
    const cleanSize = String(size).trim();
    const numQty = Math.max(0, Math.round(Number(qty || 0)));
    if (/^\d{2}$/.test(cleanSize) && numQty > 0) {
      out[cleanSize] = numQty;
    }
  }
  return out;
}
