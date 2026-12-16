import { HttpError } from '../lib/http.js';
import { canMerchantPublish, safeParseJson } from './subscriptions.js';

function inferSubcategory(row, details) {
  if (details?.subcategory) return details.subcategory;
  if (row.category === 'repas') {
    const title = String(row.title || '').toLowerCase();
    if (title.includes('garba') || title.includes('brais')) return 'garba_grillades';
    return 'maquis';
  }
  return 'chaussures';
}

function formatListingRow(row) {
  const details = safeParseJson(row.details_json, {});
  const sizes = safeParseJson(row.sizes_json, {});
  const subcategory = inferSubcategory(row, details);
  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'TU', 'UNIQUE'];
  const availableSizes = Object.entries(sizes)
    .filter(([, qty]) => Number(qty) > 0)
    .map(([size, qty]) => ({ size, qty: Number(qty) }))
    .sort((a, b) => {
      const na = Number(a.size);
      const nb = Number(b.size);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      const ia = sizeOrder.indexOf(a.size.toUpperCase());
      const ib = sizeOrder.indexOf(b.size.toUpperCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      return a.size.localeCompare(b.size);
    });

  return {
    id: row.id,
    merchant_id: row.merchant_id,
    category: row.category,
    subcategory,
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

export async function searchListings(store, filters = {}) {
  const rows = await store.searchListings(filters);
  let results = rows.map(formatListingRow);

  if (filters.subcategory && filters.subcategory !== 'all') {
    const targetSub = String(filters.subcategory).trim().toLowerCase();
    results = results.filter((item) => item.subcategory === targetSub);
  }

  if (filters.size && String(filters.size).trim()) {
    const targetSize = String(filters.size).trim().toUpperCase();
    results = results.filter((item) => {
      return Object.entries(item.sizes || {}).some(
        ([k, qty]) => k.toUpperCase() === targetSize && Number(qty) > 0
      );
    });
  }

  return results;
}

export async function getMerchantListings(store, merchantId) {
  const rows = await store.getMerchantListings(merchantId);
  return rows.map(formatListingRow);
}

export async function createListing(store, merchant, payload) {
  const gate = await canMerchantPublish(store, merchant.id);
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

  const commune = String(payload.commune || merchant.commune || '').trim().slice(0, 60) || 'Deux-Plateaux';
  const description = String(payload.description || '').trim();
  const landmark = String(payload.landmark || merchant.landmark || '').trim();
  const pickupUntil = String(payload.pickup_until || (category === 'repas' ? '15h00' : '19h00')).trim();

  let stockTotal = 0;
  let sizesObj = {};
  const subcategory = String(payload.subcategory || (category === 'repas' ? 'maquis' : 'chaussures')).trim();

  if (category === 'chaussures') {
    sizesObj = normalizeSizesMap(payload.sizes);
    const sizedTotal = Object.values(sizesObj).reduce((acc, qty) => acc + qty, 0);
    if (sizedTotal > 0) {
      stockTotal = sizedTotal;
    } else if (['parfums_beaute', 'sacs_accessoires', 'habillement'].includes(subcategory)) {
      stockTotal = Math.max(0, Math.round(Number(payload.stock_total || 0)));
      if (stockTotal <= 0) {
        throw new HttpError(400, 'Indiquez la quantité disponible en stock (au moins 1).');
      }
    } else {
      throw new HttpError(400, 'Indiquez au moins une pointure ou taille disponible avec une quantité > 0.');
    }
  } else {
    stockTotal = Math.max(0, Math.round(Number(payload.stock_total || 0)));
    if (stockTotal <= 0) {
      throw new HttpError(400, 'Indiquez le nombre de portions disponibles (au moins 1).');
    }
  }

  const details = { subcategory };
  if (payload.included) details.included = String(payload.included).trim();
  if (payload.color) details.color = String(payload.color).trim();
  if (payload.condition) details.condition = String(payload.condition).trim();
  if (payload.holdDuration) details.holdDuration = String(payload.holdDuration).trim();

  const defaultImage = category === 'repas' ? '/uploads/seed-foutou.jpg' : '/uploads/seed-sneakers.jpg';
  const imageUrl = payload.image_url ? String(payload.image_url).trim() : defaultImage;

  const created = await store.createListing({
    merchant_id: merchant.id,
    category,
    title,
    description,
    price_xof: priceXof,
    commune,
    landmark,
    image_url: imageUrl,
    details_json: details,
    stock_total: stockTotal,
    sizes_json: sizesObj,
    pickup_until: pickupUntil,
  });

  return formatListingRow(created);
}

export async function updateMerchantListing(store, merchantId, listingId, patch) {
  const existing = await store.getRawMerchantListing(merchantId, listingId);
  if (!existing) {
    throw new HttpError(404, 'Offre introuvable.');
  }

  const nowIso = new Date().toISOString();

  if (patch.action === 'confirm_fresh') {
    const updated = await store.updateListingFields(listingId, {
      confirmed_at: nowIso,
      is_available: existing.stock_total > 0,
    });
    return formatListingRow(updated);
  }

  if (patch.action === 'mark_sold_out') {
    const updated = await store.updateListingFields(listingId, { is_available: false });
    return formatListingRow(updated);
  }

  if (patch.action === 'restock' && existing.category === 'repas') {
    const delta = Math.max(1, Math.round(Number(patch.delta || 5)));
    const updated = await store.updateListingFields(listingId, {
      stock_total: existing.stock_total + delta,
      is_available: true,
      confirmed_at: nowIso,
    });
    return formatListingRow(updated);
  }

  const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
  const description = patch.description !== undefined ? String(patch.description).trim() : existing.description;
  const priceXof = patch.price_xof !== undefined ? Math.round(Number(patch.price_xof)) : existing.price_xof;
  const pickupUntil = patch.pickup_until !== undefined ? String(patch.pickup_until).trim() : existing.pickup_until;
  const isAvailable = patch.is_available !== undefined ? Boolean(patch.is_available) : Boolean(existing.is_available);

  let stockTotal = existing.stock_total;
  let sizesJson = existing.sizes_json;

  if (existing.category === 'chaussures' && patch.sizes !== undefined) {
    sizesJson = normalizeSizesMap(patch.sizes);
    stockTotal = Object.values(sizesJson).reduce((acc, qty) => acc + qty, 0);
  } else if (patch.stock_total !== undefined) {
    stockTotal = Math.max(0, Math.round(Number(patch.stock_total)));
  }

  const updated = await store.updateListingFields(listingId, {
    title,
    description,
    price_xof: priceXof,
    stock_total: stockTotal,
    sizes_json: sizesJson,
    pickup_until: pickupUntil,
    is_available: stockTotal > 0 ? isAvailable : false,
    confirmed_at: nowIso,
  });

  return formatListingRow(updated);
}

export async function deleteMerchantListing(store, merchantId, listingId) {
  const ok = await store.deleteListing(merchantId, listingId);
  if (!ok) throw new HttpError(404, 'Offre introuvable.');
  return true;
}

function normalizeSizesMap(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [size, qty] of Object.entries(input)) {
    const cleanSize = String(size).trim().toUpperCase();
    const numQty = Math.max(0, Math.round(Number(qty || 0)));
    if (/^(\d{2}|XS|S|M|L|XL|XXL|XXXL|TU|UNIQUE)$/.test(cleanSize) && numQty > 0) {
      out[cleanSize] = numQty;
    }
  }
  return out;
}
