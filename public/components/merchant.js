import {
  api,
  escapeHtml,
  formatDate,
  formatRelativeTime,
  formatXof,
  openModal,
  closeModal,
  refreshAuthAndRoute,
  renderLocationOptions,
  showToast,
  statusBadgeHtml,
} from '../app.js';
import { openMobileMoneyCheckoutModal } from './billing.js';

let merchantTab = 'listings';

export async function renderMerchantView(root, state) {
  if (!state.user || state.user.role !== 'merchant') {
    return renderMerchantAuthView(root, state);
  }

  root.innerHTML = `<div class="container section-page"><div class="panel">Chargement de votre espace commerçant…</div></div>`;

  try {
    const data = await api('/api/merchant/dashboard');
    const { merchant, subscription, listings, reservations, stats } = data;
    const meta = state.meta || {};
    const paidPlans = (meta.plans || []).filter((p) => p.priceXof > 0);
    const operators = meta.operators || [];

    root.innerHTML = `
      <div class="container section-page">
        <div class="page-header">
          <div>
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
              <h1>${escapeHtml(merchant.business_name)}</h1>
              ${statusBadgeHtml(subscription.status)}
            </div>
            <p>${escapeHtml(merchant.commune)}${merchant.landmark ? ` - ${escapeHtml(merchant.landmark)}` : ''} • WhatsApp ${escapeHtml(merchant.whatsapp_phone)}</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-lagoon" id="btn-confirm-all-fresh">
              Confirmer tout dispo ce matin
            </button>
            <button type="button" class="btn btn-accent" id="btn-new-listing">
              + Publier une offre
            </button>
          </div>
        </div>

        ${
          subscription.status === 'past_due'
            ? `
          <div class="banner banner-warning">
            <div>
              <strong>Votre abonnement est en période de grâce (${subscription.grace_days_remaining} jour(s) restants).</strong>
              Renouvelez en Mobile Money maintenant pour garder vos offres visibles partout en Côte d’Ivoire.
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-quick-renew">Renouveler via Mobile Money</button>
          </div>
        `
            : subscription.status === 'suspended'
            ? `
          <div class="banner banner-danger">
            <div>
              <strong>Abonnement suspendu.</strong> Vos offres sont masquées jusqu’au renouvellement Mobile Money.
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-quick-renew">Réactiver en Mobile Money</button>
          </div>
        `
            : ''
        }

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Offres en ligne</div>
            <div class="kpi-value">${stats.active_listings} <small style="font-size:14px; color:var(--ink-muted);">/ ${subscription.plan.maxListings}</small></div>
            <div class="kpi-sub">Forfait ${escapeHtml(subscription.plan.name)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Réservations en attente</div>
            <div class="kpi-value" style="color:var(--accent);">${stats.pending_reservations}</div>
            <div class="kpi-sub">${formatXof(stats.pending_sales_xof)} à encaisser au retrait</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Ventes confirmées</div>
            <div class="kpi-value" style="color:var(--forest);">${formatXof(stats.confirmed_sales_xof)}</div>
            <div class="kpi-sub">${stats.picked_up_count} retrait(s) validé(s)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Échéance abonnement</div>
            <div class="kpi-value" style="font-size:19px;">${formatDate(subscription.current_period_end)}</div>
            <div class="kpi-sub"><a href="#/abonnement" style="color:var(--accent); font-weight:700;">Gérer / Mobile Money →</a></div>
          </div>
        </div>

        <div class="sub-tabs">
          <button type="button" class="sub-tab ${merchantTab === 'listings' ? 'active' : ''}" data-mtab="listings">
            Mes offres (${listings.length})
          </button>
          <button type="button" class="sub-tab ${merchantTab === 'reservations' ? 'active' : ''}" data-mtab="reservations">
            Réservations & Retraits (${reservations.length})
          </button>
        </div>

        <div id="merchant-tab-body"></div>
      </div>
    `;

    root.querySelectorAll('[data-mtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        merchantTab = btn.dataset.mtab;
        renderMerchantView(root, state);
      });
    });

    root.querySelector('#btn-confirm-all-fresh')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/merchant/confirm-all-fresh', { method: 'POST' });
        showToast(`${res.updated} offre(s) confirmée(s) disponibles maintenant !`, 'success');
        renderMerchantView(root, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    root.querySelector('#btn-new-listing')?.addEventListener('click', () => {
      openCreateListingModal(merchant, meta, () => renderMerchantView(root, state));
    });

    root.querySelector('#btn-quick-renew')?.addEventListener('click', () => {
      const targetPlan = paidPlans.find((p) => p.code === subscription.plan_code) || paidPlans[0];
      openMobileMoneyCheckoutModal({
        plan: targetPlan,
        operators,
        defaultPhone: merchant.whatsapp_phone,
        checkoutEndpoint: '/api/billing/checkout',
        onPaid: () => refreshAuthAndRoute(),
      });
    });

    const body = root.querySelector('#merchant-tab-body');
    if (merchantTab === 'listings') {
      renderMerchantListingsTab(body, listings, () => renderMerchantView(root, state));
    } else {
      renderMerchantReservationsTab(body, reservations, () => renderMerchantView(root, state));
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderMerchantListingsTab(container, listings, reload) {
  if (listings.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Aucune offre publiée pour le moment</h3>
        <p>Cliquez sur « + Publier une offre » pour mettre en ligne votre premier plat ou modèle de chaussures.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="panel" style="padding:0; overflow:hidden;">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Offre</th>
              <th>Catégorie</th>
              <th>Prix</th>
              <th>Stock / Pointures</th>
              <th>Statut</th>
              <th>Actions rapides</th>
            </tr>
          </thead>
          <tbody>
            ${listings
              .map(
                (l) => `
              <tr>
                <td>
                  <div style="display:flex; gap:10px; align-items:center;">
                    <img src="${escapeHtml(l.image_url)}" alt="" style="width:52px; height:42px; border-radius:8px; object-fit:cover;" />
                    <div>
                      <strong>${escapeHtml(l.title)}</strong>
                      <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(l.commune)} • Jusqu’à ${escapeHtml(l.pickup_until)} • Confirmé ${formatRelativeTime(l.confirmed_at)}</div>
                    </div>
                  </div>
                </td>
                <td>${
                  l.subcategory === 'restaurant'
                    ? 'Restaurant'
                    : l.subcategory === 'garba_grillades'
                    ? 'Garba & Grillades'
                    : l.subcategory === 'maquis'
                    ? 'Maquis'
                    : l.subcategory === 'habillement'
                    ? 'Habillement'
                    : l.subcategory === 'parfums_beaute'
                    ? 'Parfums & Beauté'
                    : l.subcategory === 'sacs_accessoires'
                    ? 'Sacs & Accessoires'
                    : l.category === 'repas'
                    ? 'Maquis / Repas'
                    : 'Chaussures'
                }</td>
                <td><strong>${formatXof(l.price_xof)}</strong></td>
                <td>
                  ${
                    (l.available_sizes || []).length > 0
                      ? `<div class="sizes-list">${l.available_sizes
                          .map((s) => `<span class="size-pill">${escapeHtml(s.size)} (${s.qty})</span>`)
                          .join('')}</div>`
                      : l.stock_total > 0
                      ? `<strong>${l.stock_total}</strong> ${l.category === 'repas' ? 'portion(s)' : 'en stock'}`
                      : '<span class="badge badge-soft-red">Épuisé</span>'
                  }
                </td>
                <td>
                  ${
                    l.is_available
                      ? '<span class="badge badge-soft-green">Disponible</span>'
                      : '<span class="badge badge-soft-red">Épuisé / Masqué</span>'
                  }
                </td>
                <td>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-act="confirm_fresh" data-id="${l.id}">Dispo</button>
                    ${
                      l.category === 'repas'
                        ? `<button type="button" class="btn btn-secondary btn-sm" data-act="restock" data-id="${l.id}">+5 portions</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-danger btn-sm" data-act="mark_sold_out" data-id="${l.id}">Épuisé</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/merchant/listings/${btn.dataset.id}`, {
          method: 'PATCH',
          body: { action: btn.dataset.act, delta: 5 },
        });
        showToast('Offre mise à jour !', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderMerchantReservationsTab(container, reservations, reload) {
  if (reservations.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Aucune réservation reçue pour l’instant</h3>
        <p>Dès qu’un client réserve un plat ou une pointure, son code de retrait apparaîtra ici.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="panel" style="padding:0; overflow:hidden;">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Client</th>
              <th>Offre réservée</th>
              <th>Montant</th>
              <th>Statut</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${reservations
              .map(
                (r) => `
              <tr>
                <td><strong style="font-size:15px; color:var(--lagoon);">${escapeHtml(r.pickup_code)}</strong><br/><small style="color:var(--text-muted);">${escapeHtml(r.pickup_time)}</small></td>
                <td>
                  <strong>${escapeHtml(r.customer_name)}</strong><br/>
                  <small style="color:var(--text-muted);">${escapeHtml(r.customer_phone)}</small>
                </td>
                <td>
                  <strong>${escapeHtml(r.listing_title)}</strong>
                  <div style="font-size:12px; color:var(--text-muted);">
                    Qté : ${r.quantity}${r.selected_size ? ` • Pointure ${escapeHtml(r.selected_size)}` : ''}
                    ${r.note ? ` • « ${escapeHtml(r.note)} »` : ''}
                  </div>
                </td>
                <td><strong>${formatXof(r.total_xof)}</strong></td>
                <td>${statusBadgeHtml(r.status)}</td>
                <td>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <a href="${escapeHtml(r.customer_whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">WhatsApp</a>
                    ${
                      r.status === 'reserved'
                        ? `
                      <button type="button" class="btn btn-lagoon btn-sm" data-res-id="${r.id}" data-res-status="picked_up">Valider retrait</button>
                      <button type="button" class="btn btn-danger btn-sm" data-res-id="${r.id}" data-res-status="canceled">Annuler</button>
                    `
                        : ''
                    }
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-res-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/merchant/reservations/${btn.dataset.resId}`, {
          method: 'PATCH',
          body: { status: btn.dataset.resStatus },
        });
        showToast(
          btn.dataset.resStatus === 'picked_up'
            ? 'Retrait validé et vente comptabilisée !'
            : 'Réservation annulée et stock remis en ligne.',
          'success'
        );
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openCreateListingModal(merchant, meta, onCreated) {
  const defaultType = merchant.vertical === 'chaussures' ? 'chaussures' : 'maquis';

  openModal(
    'Publier une nouvelle offre',
    `
    <form id="create-listing-form" class="form-grid">
      <div class="field">
        <label for="nl-type">Type d’activité / Produit</label>
        <select id="nl-type" class="select">
          <optgroup label="Restaurants & Maquis">
            <option value="maquis" ${defaultType === 'maquis' ? 'selected' : ''}>Maquis (plat du jour, foutou, sauce...)</option>
            <option value="restaurant">Restaurant (menu, plats sur place / à emporter)</option>
            <option value="garba_grillades">Garba & Grillades (attiéké, poisson braisé...)</option>
          </optgroup>
          <optgroup label="Mode, Chaussures & Parfums">
            <option value="chaussures" ${defaultType === 'chaussures' ? 'selected' : ''}>Chaussures (par pointure)</option>
            <option value="habillement">Habillement / Vêtements (tailles S-XXL)</option>
            <option value="parfums_beaute">Parfums & Beauté</option>
            <option value="sacs_accessoires">Sacs & Accessoires</option>
          </optgroup>
        </select>
      </div>

      <div class="field">
        <label for="nl-commune">Ville / Commune (CI)</label>
        <input id="nl-commune" class="input" list="ci-locations-list" value="${escapeHtml(merchant.commune || 'Deux-Plateaux')}" placeholder="Ex. Toumodi, Yamoussoukro, Cocody…" required />
        <datalist id="ci-locations-list">
          ${(meta?.communes || []).map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
        </datalist>
      </div>

      <div class="field form-full">
        <label for="nl-title">Titre de l’offre</label>
        <input id="nl-title" class="input" type="text" placeholder="Ex. Foutou sauce graine, Eau de parfum 100ml, Robe chic..." required />
      </div>

      <div class="field">
        <label for="nl-price">Prix (F CFA)</label>
        <input id="nl-price" class="input" type="number" min="200" step="100" value="${defaultType === 'maquis' ? '2000' : '15000'}" required />
      </div>

      <div class="field">
        <label for="nl-pickup">Disponible / Retrait jusqu’à</label>
        <input id="nl-pickup" class="input" type="text" value="${defaultType === 'maquis' ? '15h00' : '19h00'}" required />
      </div>

      <div class="field form-full" id="nl-simple-stock-fields">
        <div class="form-grid">
          <div class="field">
            <label for="nl-stock" id="nl-stock-label">Nombre de portions / quantité en stock</label>
            <input id="nl-stock" class="input" type="number" min="1" value="10" />
          </div>
          <div class="field">
            <label for="nl-included" id="nl-included-label">Détail inclus (accompagnement, volume 100ml, marque...)</label>
            <input id="nl-included" class="input" type="text" placeholder="Ex. Poisson + piment, ou 100 ml longue tenue" />
          </div>
        </div>
      </div>

      <div class="field form-full hidden" id="nl-sizes-fields">
        <label id="nl-sizes-label">Pointures ou tailles disponibles (format taille:quantité)</label>
        <input id="nl-sizes" class="input" type="text" value="40:2, 41:2, 42:3, 43:1, 44:2" />
        <small id="nl-sizes-hint" style="color:var(--text-muted); font-size:12px;">Chaussures : 40:2, 41:3, 42:1 - Vêtements : S:2, M:3, L:2, XL:1</small>
      </div>

      <div class="field form-full">
        <label for="nl-desc">Description & repère</label>
        <textarea id="nl-desc" class="textarea" rows="2" placeholder="Décrivez votre plat ou article + précision sur le lieu de retrait ou livraison…"></textarea>
      </div>

      <div class="field form-full">
        <label for="nl-photo">Photo (depuis votre téléphone ou ordinateur - optionnel)</label>
        <input id="nl-photo" class="input" type="file" accept="image/jpeg,image/png,image/webp" />
      </div>

      <div class="form-full">
        <button type="submit" class="btn btn-primary btn-lg btn-block" id="btn-submit-listing">Publier maintenant</button>
      </div>
    </form>
  `
  );

  const typeSel = document.querySelector('#nl-type');
  const simpleStockFields = document.querySelector('#nl-simple-stock-fields');
  const sizesFields = document.querySelector('#nl-sizes-fields');
  const sizesInput = document.querySelector('#nl-sizes');
  const stockLabel = document.querySelector('#nl-stock-label');
  const includedLabel = document.querySelector('#nl-included-label');

  const syncType = () => {
    const val = typeSel.value;
    const isFood = ['maquis', 'restaurant', 'garba_grillades'].includes(val);
    const usesSizes = val === 'chaussures' || val === 'habillement';

    simpleStockFields.classList.toggle('hidden', usesSizes);
    sizesFields.classList.toggle('hidden', !usesSizes);

    if (val === 'chaussures') {
      if (!/^\d/.test(sizesInput.value.trim())) sizesInput.value = '40:2, 41:2, 42:3, 43:1, 44:2';
    } else if (val === 'habillement') {
      if (/^\d/.test(sizesInput.value.trim())) sizesInput.value = 'S:2, M:3, L:2, XL:1';
    } else if (isFood) {
      stockLabel.textContent = 'Nombre de portions disponibles';
      includedLabel.textContent = 'Ce qui est inclus (poisson, alloco, boisson...)';
    } else {
      stockLabel.textContent = 'Quantité disponible en stock';
      includedLabel.textContent = 'Détail (ex. 100 ml, parfum original, livraison possible)';
    }
  };
  typeSel.addEventListener('change', syncType);
  syncType();

  let imageDataUrl = '';
  document.querySelector('#nl-photo').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      imageDataUrl = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

  document.querySelector('#create-listing-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.querySelector('#btn-submit-listing');
    btn.disabled = true;
    btn.textContent = 'Publication en cours…';

    try {
      const subcat = typeSel.value;
      const isFood = ['maquis', 'restaurant', 'garba_grillades'].includes(subcat);
      const usesSizes = subcat === 'chaussures' || subcat === 'habillement';
      const body = {
        category: isFood ? 'repas' : 'chaussures',
        subcategory: subcat,
        commune: document.querySelector('#nl-commune').value,
        title: document.querySelector('#nl-title').value,
        price_xof: Number(document.querySelector('#nl-price').value),
        pickup_until: document.querySelector('#nl-pickup').value,
        description: document.querySelector('#nl-desc').value,
        image_data_url: imageDataUrl || undefined,
      };

      if (usesSizes) {
        const sizes = {};
        const raw = document.querySelector('#nl-sizes').value;
        for (const pair of raw.split(',')) {
          const [sz, qty] = pair.split(':').map((s) => s.trim());
          if (sz && Number(qty) > 0) sizes[sz] = Number(qty);
        }
        body.sizes = sizes;
      } else {
        body.stock_total = Number(document.querySelector('#nl-stock').value);
        body.included = document.querySelector('#nl-included').value;
      }

      await api('/api/merchant/listings', { method: 'POST', body });
      showToast('Offre publiée et visible sur Tout Près Côte d’Ivoire !', 'success');
      closeModal();
      onCreated();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Publier maintenant';
    }
  });
}

function renderMerchantAuthView(root, state) {
  const meta = state.meta || {};

  root.innerHTML = `
    <div class="container section-page">
      <div class="page-header">
        <div>
          <h1>Espace Commerçants - Côte d’Ivoire</h1>
          <p>Restaurants, maquis, vendeurs de chaussures, habillement, parfums ou accessoires partout en Côte d’Ivoire : publiez vos articles en stock et recevez des réservations. 14 jours gratuits.</p>
        </div>
      </div>

      <div class="auth-grid">
        <div class="panel">
          <h2>Connexion commerçant</h2>
          <form id="login-form" style="display:flex; flex-direction:column; gap:12px;">
            <div class="field">
              <label for="login-email">Email</label>
              <input id="login-email" class="input" type="email" placeholder="ex. contact@monmaquis.ci" required />
            </div>
            <div class="field">
              <label for="login-pass">Mot de passe</label>
              <input id="login-pass" class="input" type="password" placeholder="••••••••" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Se connecter</button>
          </form>

          <div style="margin-top:20px; padding-top:16px; border-top:1px solid var(--border); font-size:13.5px; color:var(--text-muted);">
            <strong>Besoin d’aide pour démarrer ?</strong>
            <p style="margin:6px 0 10px;">Notre équipe vous accompagne gratuitement sur WhatsApp partout en Côte d’Ivoire pour publier vos premiers plats ou chaussures en 2 minutes.</p>
            <a href="https://wa.me/2250778639867?text=${encodeURIComponent('Bonjour Tout Près Côte d’Ivoire 👋 Je souhaite inscrire mon maquis / ma boutique sur la plateforme.')}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
              Écrire sur WhatsApp (07 78 63 98 67)
            </a>
          </div>
        </div>

        <div class="panel">
          <h2>Inscrire mon maquis ou ma boutique (14j gratuits)</h2>
          <form id="register-form" class="form-grid">
            <div class="field form-full">
              <label for="reg-biz">Nom du maquis ou de la boutique</label>
              <input id="reg-biz" class="input" type="text" placeholder="Ex. Maquis Le Baobab Toumodi ou Cocody Sneakers" required />
            </div>
            <div class="field">
              <label for="reg-name">Nom du gérant</label>
              <input id="reg-name" class="input" type="text" placeholder="Ex. Konan Yves" required />
            </div>
            <div class="field">
              <label for="reg-vertical">Activité principale</label>
              <select id="reg-vertical" class="select">
                <option value="repas">Restaurant / Maquis / Grillades</option>
                <option value="chaussures">Mode, Chaussures, Parfums & Boutique</option>
                <option value="mixte">Les deux</option>
              </select>
            </div>
            <div class="field">
              <label for="reg-commune">Ville / Commune (Côte d’Ivoire)</label>
              <input id="reg-commune" class="input" list="reg-locations-list" placeholder="Ex. Toumodi, Yamoussoukro, Cocody…" required />
              <datalist id="reg-locations-list">
                ${(meta.communes || []).map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
              </datalist>
            </div>
            <div class="field">
              <label for="reg-phone">WhatsApp / Mobile Money</label>
              <input id="reg-phone" class="input" type="tel" placeholder="07 08 11 22 33" required />
            </div>
            <div class="field form-full">
              <label for="reg-landmark">Repère précis (gare, carrefour, quartier)</label>
              <input id="reg-landmark" class="input" type="text" placeholder="Ex. Près de la gare routière, face station Total…" />
            </div>
            <div class="field">
              <label for="reg-email">Email de connexion</label>
              <input id="reg-email" class="input" type="email" placeholder="contact@moncommerce.ci" required />
            </div>
            <div class="field">
              <label for="reg-pass">Mot de passe (min 6 car.)</label>
              <input id="reg-pass" class="input" type="password" minlength="6" required />
            </div>
            <div class="form-full">
              <button type="submit" class="btn btn-lagoon btn-lg btn-block">Créer mon espace & démarrer l’essai 14 jours</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;

  const doLogin = async (email, password) => {
    try {
      await api('/api/auth/login', { method: 'POST', body: { email, password } });
      showToast('Connexion réussie !', 'success');
      await refreshAuthAndRoute('#/marchand');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  root.querySelector('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    doLogin(root.querySelector('#login-email').value, root.querySelector('#login-pass').value);
  });

  root.querySelector('#register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: {
          business_name: root.querySelector('#reg-biz').value,
          full_name: root.querySelector('#reg-name').value,
          vertical: root.querySelector('#reg-vertical').value,
          commune: root.querySelector('#reg-commune').value,
          phone: root.querySelector('#reg-phone').value,
          landmark: root.querySelector('#reg-landmark').value,
          email: root.querySelector('#reg-email').value,
          password: root.querySelector('#reg-pass').value,
        },
      });
      showToast('Bienvenue sur Tout Près Côte d’Ivoire ! Essai 14 jours activé.', 'success');
      await refreshAuthAndRoute('#/marchand');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
