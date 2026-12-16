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
} from '../app.js?v=3dfood3';
import { openMobileMoneyCheckoutModal } from './billing.js?v=3dfood3';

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
        <p>Cliquez sur « + Publier une offre » pour mettre en ligne votre premier plat du jour.</p>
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
                    : l.subcategory === 'fastfood_jus'
                    ? 'Fast-Food & Jus'
                    : 'Maquis'
                }</td>
                <td><strong>${formatXof(l.price_xof)}</strong></td>
                <td>
                  ${
                    l.stock_total > 0
                      ? `<strong>${l.stock_total}</strong> portion(s)`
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
  openModal(
    'Publier un plat au menu',
    `
    <form id="create-listing-form" class="form-grid">
      <div class="field">
        <label for="nl-type">Type d’établissement / Plat</label>
        <select id="nl-type" class="select">
          <option value="maquis" selected>Maquis (foutou, placali, sauces, plats locaux)</option>
          <option value="restaurant">Restaurant (menu du jour, cuisine africaine & internationale)</option>
          <option value="garba_grillades">Garba & Grillades (attiéké, poisson/poulet braisé, choukouya)</option>
          <option value="fastfood_jus">Fast-Food & Jus (chawarma, burgers, pizzas, bissap)</option>
        </select>
      </div>

      <div class="field">
        <label for="nl-commune">Ville / Commune (CI)</label>
        <input id="nl-commune" class="input" list="ci-locations-list" value="${escapeHtml(merchant.commune || 'Deux-Plateaux')}" placeholder="Ex. Toumodi, Yamoussoukro, Cocody..." required />
        <datalist id="ci-locations-list">
          ${(meta?.communes || []).map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
        </datalist>
      </div>

      <div class="field form-full">
        <label for="nl-title">Nom du plat</label>
        <input id="nl-title" class="input" type="text" placeholder="Ex. Foutou banane sauce graine + poisson thon" required />
      </div>

      <div class="field">
        <label for="nl-price">Prix de l’assiette (F CFA)</label>
        <input id="nl-price" class="input" type="number" min="200" step="100" value="2000" required />
      </div>

      <div class="field">
        <label for="nl-pickup">Servi jusqu’à</label>
        <input id="nl-pickup" class="input" type="text" value="15h30" required />
      </div>

      <div class="field">
        <label for="nl-stock">Nombre de portions disponibles</label>
        <input id="nl-stock" class="input" type="number" min="1" value="15" required />
      </div>

      <div class="field">
        <label for="nl-included">Inclus dans le plat</label>
        <input id="nl-included" class="input" type="text" placeholder="Ex. Poisson + alloco + piment maison" />
      </div>

      <div class="field form-full">
        <label for="nl-desc">Description & repère</label>
        <textarea id="nl-desc" class="textarea" rows="2" placeholder="Décrivez votre plat + précision pour trouver facilement votre maquis ou restaurant..."></textarea>
      </div>

      <div class="field form-full">
        <label for="nl-photo">Photo du plat (depuis votre téléphone ou ordinateur)</label>
        <input id="nl-photo" class="input" type="file" accept="image/jpeg,image/png,image/webp" />
      </div>

      <div class="form-full">
        <button type="submit" class="btn btn-accent btn-lg btn-block" id="btn-submit-listing">Publier ce plat maintenant</button>
      </div>
    </form>
  `
  );

  let imageDataUrl = '';
  document.querySelector('#nl-photo').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      imageDataUrl = await compressImageToJpegDataUrl(file, 800, 0.74);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        imageDataUrl = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    }
  });

  document.querySelector('#create-listing-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.querySelector('#btn-submit-listing');
    btn.disabled = true;
    btn.textContent = 'Publication en cours...';

    try {
      const body = {
        category: 'repas',
        subcategory: document.querySelector('#nl-type').value,
        commune: document.querySelector('#nl-commune').value,
        title: document.querySelector('#nl-title').value,
        price_xof: Number(document.querySelector('#nl-price').value),
        pickup_until: document.querySelector('#nl-pickup').value,
        stock_total: Number(document.querySelector('#nl-stock').value),
        included: document.querySelector('#nl-included').value,
        description: document.querySelector('#nl-desc').value,
        image_data_url: imageDataUrl || undefined,
      };

      await api('/api/merchant/listings', { method: 'POST', body });
      showToast('Plat publié et visible sur Tout Près Côte d’Ivoire !', 'success');
      closeModal();
      onCreated();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Publier ce plat maintenant';
    }
  });
}

function renderMerchantAuthView(root, state) {
  const meta = state.meta || {};

  root.innerHTML = `
    <div class="container section-page">
      <div class="page-header">
        <div>
          <h1>Espace Restaurateurs & Maquis - Côte d’Ivoire</h1>
          <p>Maquis, restaurants, garbadromes, braiseurs et fast-foods partout en Côte d’Ivoire : publiez vos plats du jour, recevez des réservations et attirez les clients de votre ville et les voyageurs. 14 jours gratuits.</p>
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
            <p style="margin:6px 0 10px;">Notre équipe vous accompagne gratuitement sur WhatsApp partout en Côte d’Ivoire pour publier votre menu du jour en 2 minutes.</p>
            <a href="https://wa.me/2250778639867?text=${encodeURIComponent('Bonjour Tout Près Côte d’Ivoire ! Je souhaite inscrire mon maquis / restaurant sur la plateforme.')}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
              Écrire sur WhatsApp (07 78 63 98 67)
            </a>
          </div>
        </div>

        <div class="panel">
          <h2>Inscrire mon maquis ou restaurant (14j gratuits)</h2>
          <form id="register-form" class="form-grid" autocomplete="off">
            <div class="field form-full">
              <label for="reg-biz">Nom du maquis ou restaurant</label>
              <input id="reg-biz" class="input" type="text" placeholder="Ex. Maquis Le Baobab Toumodi ou Chez Tantie Awa" required />
            </div>
            <div class="field">
              <label for="reg-name">Nom du gérant</label>
              <input id="reg-name" class="input" type="text" placeholder="Ex. Konan Yves" required />
            </div>
            <div class="field">
              <label for="reg-vertical">Type d’établissement</label>
              <select id="reg-vertical" class="select">
                <option value="repas">Maquis / Restaurant / Garba & Grillades</option>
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
              <input id="reg-email" class="input" type="email" autocomplete="email" placeholder="contact@monmaquis.ci" required />
            </div>
            <div class="field">
              <label for="reg-pass">Mot de passe (min 6 car.)</label>
              <input id="reg-pass" class="input" type="password" autocomplete="new-password" minlength="6" required />
            </div>
            <div class="form-full">
              <button type="submit" class="btn btn-lagoon btn-lg btn-block">Créer mon espace & démarrer l’essai 14 jours</button>
              <p style="font-size:11.5px; color:var(--ink-muted); margin:8px 0 0;">
                En créant votre espace, vous acceptez nos <a href="#/cgu" style="text-decoration:underline;">CGU</a> et notre <a href="#/confidentialite" style="text-decoration:underline;">politique de confidentialité (Loi 2013-450 / ARTCI)</a>.
              </p>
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

function compressImageToJpegDataUrl(file, maxWidth = 800, quality = 0.74) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
