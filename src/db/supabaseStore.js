import { HttpError } from '../lib/http.js';

function mapRpcError(message) {
  const text = String(message || 'Erreur base de données Supabase.');
  if (text.includes('NOT_FOUND:')) return new HttpError(404, text.split('NOT_FOUND:')[1].trim());
  if (text.includes('CONFLICT:')) return new HttpError(409, text.split('CONFLICT:')[1].trim());
  if (text.includes('BAD_REQUEST:')) return new HttpError(400, text.split('BAD_REQUEST:')[1].trim());
  return new HttpError(500, text);
}

function flattenListing(row) {
  if (!row) return null;
  const merchant = row.merchants || {};
  const sub = Array.isArray(merchant.subscriptions) ? merchant.subscriptions[0] : merchant.subscriptions || {};
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    category: row.category,
    title: row.title,
    description: row.description,
    price_xof: row.price_xof,
    commune: row.commune,
    landmark: row.landmark || '',
    image_url: row.image_url,
    details_json: row.details_json || {},
    stock_total: row.stock_total,
    sizes_json: row.sizes_json || {},
    pickup_until: row.pickup_until,
    is_available: Boolean(row.is_available),
    confirmed_at: row.confirmed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    business_name: merchant.business_name || '',
    merchant_commune: merchant.commune || row.commune,
    merchant_landmark: merchant.landmark || '',
    whatsapp_phone: merchant.whatsapp_phone || '',
    verified: Boolean(merchant.verified),
    plan_code: sub.plan_code || 'trial',
    sub_status: sub.status || 'trial',
  };
}

function flattenSubscription(row) {
  if (!row) return null;
  const m = row.merchants || {};
  return {
    id: row.id,
    merchant_id: row.merchant_id,
    plan_code: row.plan_code,
    status: row.status,
    current_period_start: row.current_period_start,
    current_period_end: row.current_period_end,
    grace_period_end: row.grace_period_end,
    renewal_token: row.renewal_token,
    auto_remind: row.auto_remind,
    created_at: row.created_at,
    updated_at: row.updated_at,
    business_name: m.business_name || '',
    commune: m.commune || '',
    whatsapp_phone: m.whatsapp_phone || '',
    vertical: m.vertical || 'repas',
  };
}

export function createSupabaseStore({ url, secretKey }) {
  const restBase = `${url.replace(/\/+$/, '')}/rest/v1`;

  async function request(endpoint, { method = 'GET', body, prefer, expectSingle = false } = {}) {
    const headers = {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;

    const res = await fetch(`${restBase}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
    }

    if (!res.ok) {
      const msg = (json && (json.message || json.details || json.hint)) || `Supabase HTTP ${res.status}`;
      throw mapRpcError(msg);
    }

    if (expectSingle) {
      return Array.isArray(json) ? json[0] || null : json;
    }
    return json;
  }

  async function rpc(fnName, params = {}) {
    return request(`/rpc/${fnName}`, { method: 'POST', body: params });
  }

  return {
    engine: 'supabase',

    close() {},

    async syncSubscriptionStates() {
      await rpc('sync_subscription_states');
    },

    async getPublicMetaStats() {
      await this.syncSubscriptionStates();
      const [listings, subs, reservations] = await Promise.all([
        request('/listings?select=category,is_available,stock_total,merchant_id'),
        request('/subscriptions?select=merchant_id,status'),
        request('/reservations?select=status'),
      ]);

      const activeMerchantIds = new Set(
        subs.filter((s) => ['trial', 'active', 'past_due'].includes(s.status)).map((s) => s.merchant_id)
      );

      let repas_count = 0;
      let chaussures_count = 0;
      for (const l of listings) {
        if (l.is_available && l.stock_total > 0 && activeMerchantIds.has(l.merchant_id)) {
          if (l.category === 'repas') repas_count += 1;
          else if (l.category === 'chaussures') chaussures_count += 1;
        }
      }

      return {
        repas_count,
        chaussures_count,
        active_merchants: activeMerchantIds.size,
        total_reservations: reservations.filter((r) => r.status !== 'canceled').length,
      };
    },

    async findUserWithMerchantById(userId) {
      const row = await request(
        `/users?id=eq.${encodeURIComponent(userId)}&select=id,email,phone,full_name,role,merchants(id,business_name,vertical,commune,whatsapp_phone,address,landmark,description,verified)`,
        { expectSingle: true }
      );
      if (!row) return null;
      const m = Array.isArray(row.merchants) ? row.merchants[0] : row.merchants;
      return {
        id: row.id,
        email: row.email,
        phone: row.phone,
        full_name: row.full_name,
        role: row.role,
        merchant_id: m?.id || null,
        business_name: m?.business_name || null,
        vertical: m?.vertical || null,
        commune: m?.commune || null,
        whatsapp_phone: m?.whatsapp_phone || null,
        address: m?.address || '',
        landmark: m?.landmark || '',
        description: m?.description || '',
        verified: m ? Boolean(m.verified) : false,
      };
    },

    async findUserByEmail(email) {
      return request(`/users?email=ilike.${encodeURIComponent(email.toLowerCase())}&select=*`, {
        expectSingle: true,
      });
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
      const user = await request('/users', {
        method: 'POST',
        prefer: 'return=representation',
        expectSingle: true,
        body: { email, phone, password_hash: passwordHash, full_name: fullName, role: 'merchant' },
      });

      const merchant = await request('/merchants', {
        method: 'POST',
        prefer: 'return=representation',
        expectSingle: true,
        body: {
          user_id: user.id,
          business_name: businessName,
          vertical,
          commune,
          landmark,
          whatsapp_phone: phone,
          description: '',
          verified: true,
        },
      });

      await request('/subscriptions', {
        method: 'POST',
        body: {
          merchant_id: merchant.id,
          plan_code: 'trial',
          status: 'trial',
          current_period_start: trialStart,
          current_period_end: trialEnd,
          grace_period_end: graceEnd,
          renewal_token: renewalToken,
        },
      });

      return { userId: Number(user.id), merchantId: Number(merchant.id) };
    },

    async getMerchantById(merchantId) {
      return request(`/merchants?id=eq.${encodeURIComponent(merchantId)}&select=*`, { expectSingle: true });
    },

    async getSubscriptionWithMerchantByMerchantId(merchantId) {
      await this.syncSubscriptionStates();
      const row = await request(
        `/subscriptions?merchant_id=eq.${encodeURIComponent(merchantId)}&select=*,merchants(business_name,commune,whatsapp_phone,vertical)`,
        { expectSingle: true }
      );
      return flattenSubscription(row);
    },

    async getSubscriptionWithMerchantByToken(renewalToken) {
      await this.syncSubscriptionStates();
      const row = await request(
        `/subscriptions?renewal_token=eq.${encodeURIComponent(renewalToken)}&select=*,merchants(business_name,commune,whatsapp_phone,vertical)`,
        { expectSingle: true }
      );
      return flattenSubscription(row);
    },

    async searchListings(filters = {}) {
      await this.syncSubscriptionStates();
      const params = [
        'select=*,merchants!inner(business_name,commune,landmark,whatsapp_phone,verified,subscriptions!inner(plan_code,status))',
      ];
      if (filters.category && ['repas', 'chaussures'].includes(filters.category)) {
        params.push(`category=eq.${encodeURIComponent(filters.category)}`);
      }
      if (filters.commune && filters.commune !== 'all') {
        params.push(`commune=ilike.${encodeURIComponent(filters.commune.trim())}`);
      }
      if (filters.maxPrice && Number(filters.maxPrice) > 0) {
        params.push(`price_xof=lte.${Number(filters.maxPrice)}`);
      }
      if (filters.onlyAvailable !== 'false') {
        params.push('is_available=eq.true');
        params.push('stock_total=gt.0');
      }

      const rows = await request(`/listings?${params.join('&')}`);
      let items = rows
        .map(flattenListing)
        .filter((item) => ['trial', 'active', 'past_due'].includes(item.sub_status));

      if (filters.q && filters.q.trim()) {
        const needle = filters.q.trim().toLowerCase();
        items = items.filter((l) => {
          const hay = `${l.title} ${l.description} ${l.commune} ${l.business_name} ${JSON.stringify(l.details_json)}`.toLowerCase();
          return hay.includes(needle);
        });
      }

      if (filters.sort === 'price_asc') {
        items.sort((a, b) => a.price_xof - b.price_xof);
      } else if (filters.sort === 'price_desc') {
        items.sort((a, b) => b.price_xof - a.price_xof);
      } else if (filters.sort === 'recent') {
        items.sort((a, b) => new Date(b.confirmed_at) - new Date(a.confirmed_at));
      } else {
        items.sort((a, b) => {
          const pa = a.plan_code?.startsWith('pro_') ? 0 : 1;
          const pb = b.plan_code?.startsWith('pro_') ? 0 : 1;
          if (pa !== pb) return pa - pb;
          return new Date(b.confirmed_at) - new Date(a.confirmed_at);
        });
      }

      return items;
    },

    async getMerchantListings(merchantId) {
      const rows = await request(
        `/listings?merchant_id=eq.${encodeURIComponent(merchantId)}&select=*,merchants!inner(business_name,commune,landmark,whatsapp_phone,verified,subscriptions!inner(plan_code,status))&order=updated_at.desc,id.desc`
      );
      return rows.map(flattenListing);
    },

    async countMerchantListings(merchantId, excludeListingId = null) {
      let query = `/listings?merchant_id=eq.${encodeURIComponent(merchantId)}&select=id`;
      if (excludeListingId) query += `&id=neq.${encodeURIComponent(excludeListingId)}`;
      const rows = await request(query);
      return rows.length;
    },

    async getListingById(listingId) {
      const row = await request(
        `/listings?id=eq.${encodeURIComponent(listingId)}&select=*,merchants!inner(business_name,commune,landmark,whatsapp_phone,verified,subscriptions!inner(plan_code,status))`,
        { expectSingle: true }
      );
      return flattenListing(row);
    },

    async createListing(data) {
      const created = await request('/listings', {
        method: 'POST',
        prefer: 'return=representation',
        expectSingle: true,
        body: {
          merchant_id: data.merchant_id,
          category: data.category,
          title: data.title,
          description: data.description,
          price_xof: data.price_xof,
          commune: data.commune,
          landmark: data.landmark,
          image_url: data.image_url,
          details_json: data.details_json || {},
          stock_total: data.stock_total,
          sizes_json: data.sizes_json || {},
          pickup_until: data.pickup_until,
          is_available: true,
          confirmed_at: new Date().toISOString(),
        },
      });
      return this.getListingById(created.id);
    },

    async getRawMerchantListing(merchantId, listingId) {
      return request(
        `/listings?id=eq.${encodeURIComponent(listingId)}&merchant_id=eq.${encodeURIComponent(merchantId)}&select=*`,
        { expectSingle: true }
      );
    },

    async updateListingFields(listingId, fields) {
      await request(`/listings?id=eq.${encodeURIComponent(listingId)}`, {
        method: 'PATCH',
        body: { ...fields, updated_at: new Date().toISOString() },
      });
      return this.getListingById(listingId);
    },

    async confirmAllMerchantListingsFresh(merchantId) {
      const nowIso = new Date().toISOString();
      const updated = await request(
        `/listings?merchant_id=eq.${encodeURIComponent(merchantId)}&stock_total=gt.0`,
        {
          method: 'PATCH',
          prefer: 'return=representation',
          body: { confirmed_at: nowIso, updated_at: nowIso },
        }
      );
      return { updated: Array.isArray(updated) ? updated.length : 0, confirmed_at: nowIso };
    },

    async deleteListing(merchantId, listingId) {
      const deleted = await request(
        `/listings?id=eq.${encodeURIComponent(listingId)}&merchant_id=eq.${encodeURIComponent(merchantId)}`,
        { method: 'DELETE', prefer: 'return=representation' }
      );
      return Array.isArray(deleted) && deleted.length > 0;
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
      return rpc('create_reservation_atomic', {
        p_listing_id: listingId,
        p_pickup_code: pickupCode,
        p_customer_name: customerName,
        p_customer_phone: customerPhone,
        p_quantity: quantity,
        p_selected_size: selectedSize || '',
        p_pickup_time: pickupTime || '',
        p_note: note || '',
      });
    },

    async lookupReservationByCode(code) {
      const row = await request(
        `/reservations?pickup_code=ilike.${encodeURIComponent(code.toUpperCase())}&select=*,listings(title,category,commune,landmark),merchants(business_name,whatsapp_phone)`,
        { expectSingle: true }
      );
      if (!row) return null;
      return {
        ...row,
        listing_title: row.listings?.title || '',
        category: row.listings?.category || '',
        commune: row.listings?.commune || '',
        landmark: row.listings?.landmark || '',
        business_name: row.merchants?.business_name || '',
        whatsapp_phone: row.merchants?.whatsapp_phone || '',
      };
    },

    async getMerchantReservations(merchantId) {
      const rows = await request(
        `/reservations?merchant_id=eq.${encodeURIComponent(merchantId)}&select=*,listings(title,category,price_xof,image_url)&order=created_at.desc`
      );
      const priority = { reserved: 0, picked_up: 1, canceled: 2 };
      return rows
        .map((r) => ({
          ...r,
          listing_title: r.listings?.title || '',
          category: r.listings?.category || '',
          price_xof: r.listings?.price_xof || 0,
          image_url: r.listings?.image_url || '',
        }))
        .sort((a, b) => (priority[a.status] ?? 9) - (priority[b.status] ?? 9));
    },

    async updateReservationStatusAtomic(merchantId, reservationId, newStatus) {
      return rpc('update_reservation_status_atomic', {
        p_merchant_id: merchantId,
        p_reservation_id: reservationId,
        p_new_status: newStatus,
      });
    },

    async createPayment(data) {
      return request('/payments', {
        method: 'POST',
        prefer: 'return=representation',
        expectSingle: true,
        body: {
          merchant_id: data.merchant_id,
          subscription_id: data.subscription_id,
          plan_code: data.plan_code,
          amount_xof: data.amount_xof,
          currency: 'XOF',
          operator: data.operator,
          provider: data.provider,
          phone_number: data.phone_number,
          external_ref: data.external_ref,
          provider_tx_id: data.provider_tx_id || null,
          invoice_number: data.invoice_number,
          status: data.status || 'pending',
          checkout_url: data.checkout_url || null,
          webhook_verified: Boolean(data.webhook_verified),
          metadata_json: data.metadata_json || {},
        },
      });
    },

    async getPaymentByExternalRef(externalRef) {
      return request(`/payments?external_ref=eq.${encodeURIComponent(externalRef)}&select=*`, {
        expectSingle: true,
      });
    },

    async getPaymentById(paymentId) {
      return request(`/payments?id=eq.${encodeURIComponent(paymentId)}&select=*`, {
        expectSingle: true,
      });
    },

    async updatePaymentProof(paymentId, { providerTxId, metadata }) {
      return request(`/payments?id=eq.${encodeURIComponent(paymentId)}`, {
        method: 'PATCH',
        prefer: 'return=representation',
        expectSingle: true,
        body: { provider_tx_id: providerTxId, metadata_json: metadata },
      });
    },

    async getMerchantPayments(merchantId, limit = 25) {
      return request(
        `/payments?merchant_id=eq.${encodeURIComponent(merchantId)}&select=*&order=created_at.desc&limit=${limit}`
      );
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
      const result = await rpc('process_payment_webhook_atomic', {
        p_external_ref: externalRef,
        p_status: status,
        p_provider_tx_id: providerTxId || '',
        p_webhook_verified: Boolean(webhookVerified),
        p_reason: reason || '',
        p_duration_days: durationDays,
        p_grace_days: graceDays,
      });
      return {
        payment: result.payment,
        merchantId: result.payment.merchant_id,
        alreadyProcessed: Boolean(result.alreadyProcessed),
      };
    },

    async getAdminOverviewData() {
      await this.syncSubscriptionStates();
      const [merchantsRaw, listingsRaw, reservationsRaw, paymentsRaw] = await Promise.all([
        request('/merchants?select=*,users(email,full_name)&order=created_at.desc'),
        request('/listings?select=merchant_id,is_available'),
        request('/reservations?select=merchant_id,status,total_xof'),
        request('/payments?select=*,merchants(business_name,commune)&order=created_at.desc&limit=40'),
      ]);

      const listingsByMerchant = {};
      for (const l of listingsRaw) {
        if (l.is_available) listingsByMerchant[l.merchant_id] = (listingsByMerchant[l.merchant_id] || 0) + 1;
      }

      const pickupsByMerchant = {};
      let pickedUpTotal = 0;
      let gmvXof = 0;
      for (const r of reservationsRaw) {
        if (r.status === 'picked_up') {
          pickedUpTotal += 1;
          gmvXof += Number(r.total_xof || 0);
          pickupsByMerchant[r.merchant_id] = (pickupsByMerchant[r.merchant_id] || 0) + 1;
        }
      }

      const merchants = merchantsRaw.map((m) => ({
        ...m,
        email: m.users?.email || '',
        full_name: m.users?.full_name || '',
        active_listings: listingsByMerchant[m.id] || 0,
        confirmed_pickups: pickupsByMerchant[m.id] || 0,
      }));

      const payments = paymentsRaw.map((p) => ({
        ...p,
        business_name: p.merchants?.business_name || '',
        commune: p.merchants?.commune || '',
      }));

      return {
        merchants,
        payments,
        reservationsStats: {
          total: reservationsRaw.length,
          picked_up: pickedUpTotal,
          gmv_xof: gmvXof,
        },
      };
    },

    async updateSubscriptionAdmin(merchantId, patch) {
      await request(`/subscriptions?merchant_id=eq.${encodeURIComponent(merchantId)}`, {
        method: 'PATCH',
        body: { ...patch, updated_at: new Date().toISOString() },
      });
    },

    async purgeDemoListings() {
      const deleted = await request(`/listings?details_json->>isDemo=eq.true`, {
        method: 'DELETE',
        prefer: 'return=representation',
      });
      return Array.isArray(deleted) ? deleted.length : 0;
    },
  };
}
