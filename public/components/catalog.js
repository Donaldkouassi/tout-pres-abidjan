import { api, escapeHtml, formatRelativeTime, formatXof, openModal, closeModal, showToast } from '../app.js';

const catalogState = {
  category: 'repas',
  q: '',
  commune: 'all',
  maxPrice: '',
  size: '',
  sort: 'featured',
  listings: [],
  loading: false,
};

const REPAS_BUDGETS = [1500, 2000, 3000, 5000];
const CHAUSSURES_BUDGETS = [15000, 20000, 25000, 35000];
const SHOE_SIZES = ['37', '38', '39', '40', '41', '42', '43', '44', '45'];

export async function renderCatalogView(root, meta) {
  const stats = meta?.stats || {};
  const communes = meta?.communes || [];
  const isShoes = catalogState.category === 'chaussures';

  root.innerHTML = `
    <section class="hero">
      <div class="container">
        <div class="hero-top">
          <div>
            <div class="hero-eyebrow">
              <span class="pulse-dot" style="background: var(--lagoon)"></span>
              Disponibilité confirmée aujourd’hui à Abidjan
            </div>
            <h1>${
              isShoes
                ? 'Trouve ta pointure en stock, sans te déplacer pour rien.'
                : 'Ton plat du jour à Abidjan, selon ton quartier et ton budget.'
            }</h1>
            <p class="hero-sub">
              ${
                isShoes
                  ? 'Filtre par pointure, commune et budget en F CFA. Réserve ta paire pour l’essayer en boutique avant qu’elle ne parte.'
                  : 'Saisis ton envie (foutou banane sauce graine, garba, poisson braisé…), choisis ta commune et ton budget max, puis fais mettre ta portion de côté.'
              }
            </p>
          </div>
          <div class="hero-stats">
            <div class="stat-pill">
              <strong>${stats.repas_count ?? 0}</strong>
              <span>Plats prêts</span>
            </div>
            <div class="stat-pill">
              <strong>${stats.chaussures_count ?? 0}</strong>
              <span>Modèles en stock</span>
            </div>
            <div class="stat-pill">
              <strong>${stats.active_merchants ?? 0}</strong>
              <span>Commerces vérifiés</span>
            </div>
          </div>
        </div>

        <div class="category-tabs" role="tablist">
          <button type="button" class="cat-tab ${!isShoes ? 'active' : ''}" data-cat="repas" role="tab">
            🍽️ Repas & Maquis
          </button>
          <button type="button" class="cat-tab ${isShoes ? 'active' : ''}" data-cat="chaussures" role="tab">
            👟 Chaussures par pointure
          </button>
        </div>

        <div class="search-panel">
          <div class="search-grid">
            <div class="field">
              <label for="filter-q">${isShoes ? 'Modèle ou style' : 'Quel plat veux-tu manger ?'}</label>
              <input
                id="filter-q"
                class="input"
                type="search"
                value="${escapeHtml(catalogState.q)}"
                placeholder="${
                  isShoes
                    ? 'Ex. mocassins noirs, sneakers, sandales…'
                    : 'Ex. foutou banane sauce graine, garba, attiéké…'
                }"
              />
            </div>

            <div class="field">
              <label for="filter-commune">Commune / Quartier</label>
              <select id="filter-commune" class="select">
                <option value="all">Tout Abidjan</option>
                ${communes
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c)}" ${catalogState.commune === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="field">
              <label for="filter-budget">Budget max (F CFA)</label>
              <input
                id="filter-budget"
                class="input"
                type="number"
                min="500"
                step="500"
                value="${escapeHtml(catalogState.maxPrice)}"
                placeholder="${isShoes ? 'Ex. 25000' : 'Ex. 2000'}"
              />
            </div>

            <div class="field">
              <label for="filter-sort">Trier par</label>
              <select id="filter-sort" class="select">
                <option value="featured" ${catalogState.sort === 'featured' ? 'selected' : ''}>Recommandés</option>
                <option value="price_asc" ${catalogState.sort === 'price_asc' ? 'selected' : ''}>Prix croissant</option>
                <option value="recent" ${catalogState.sort === 'recent' ? 'selected' : ''}>Confirmés récemment</option>
              </select>
            </div>
          </div>

          <div class="quick-filters">
            <span class="quick-label">Budget rapide :</span>
            <button type="button" class="chip ${!catalogState.maxPrice ? 'active' : ''}" data-budget="">Tous</button>
            ${(isShoes ? CHAUSSURES_BUDGETS : REPAS_BUDGETS)
              .map(
                (b) =>
                  `<button type="button" class="chip ${String(catalogState.maxPrice) === String(b) ? 'active' : ''}" data-budget="${b}">≤ ${b.toLocaleString('fr-FR')} F</button>`
              )
              .join('')}
          </div>

          ${
            isShoes
              ? `
            <div class="quick-filters">
              <span class="quick-label">Ma pointure :</span>
              <button type="button" class="chip ${!catalogState.size ? 'active' : ''}" data-size="">Toutes</button>
              ${SHOE_SIZES.map(
                (s) =>
                  `<button type="button" class="chip ${catalogState.size === s ? 'active' : ''}" data-size="${s}">${s}</button>`
              ).join('')}
            </div>
          `
              : ''
          }
        </div>
      </div>
    </section>

    <section class="container">
      <div class="results-header">
        <h2 id="results-title">Chargement des offres…</h2>
        <div style="display:flex; gap:8px; align-items:center;">
          <a href="#/marchand" class="btn btn-secondary btn-sm">Vous êtes un maquis ou une boutique ? Publiez ici</a>
        </div>
      </div>
      <div id="listings-container" class="listings-grid"></div>
    </section>
  `;

  // Bind category switch
  root.querySelectorAll('.cat-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.category = btn.dataset.cat;
      catalogState.q = '';
      catalogState.maxPrice = '';
      catalogState.size = '';
      renderCatalogView(root, meta);
    });
  });

  // Bind search inputs
  let debounceTimer;
  const qInput = root.querySelector('#filter-q');
  qInput.addEventListener('input', () => {
    catalogState.q = qInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 180);
  });

  root.querySelector('#filter-commune').addEventListener('change', (e) => {
    catalogState.commune = e.target.value;
    loadAndRenderListings(root);
  });

  const budgetInput = root.querySelector('#filter-budget');
  budgetInput.addEventListener('input', () => {
    catalogState.maxPrice = budgetInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 200);
  });

  root.querySelector('#filter-sort').addEventListener('change', (e) => {
    catalogState.sort = e.target.value;
    loadAndRenderListings(root);
  });

  root.querySelectorAll('[data-budget]').forEach((chip) => {
    chip.addEventListener('click', () => {
      catalogState.maxPrice = chip.dataset.budget;
      budgetInput.value = chip.dataset.budget;
      root.querySelectorAll('[data-budget]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      loadAndRenderListings(root);
    });
  });

  root.querySelectorAll('[data-size]').forEach((chip) => {
    chip.addEventListener('click', () => {
      catalogState.size = chip.dataset.size;
      root.querySelectorAll('[data-size]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      loadAndRenderListings(root);
    });
  });

  await loadAndRenderListings(root);
}

async function loadAndRenderListings(root) {
  const container = root.querySelector('#listings-container');
  const titleEl = root.querySelector('#results-title');
  if (!container) return;

  const params = new URLSearchParams();
  params.set('category', catalogState.category);
  if (catalogState.q.trim()) params.set('q', catalogState.q.trim());
  if (catalogState.commune && catalogState.commune !== 'all') params.set('commune', catalogState.commune);
  if (catalogState.maxPrice) params.set('maxPrice', catalogState.maxPrice);
  if (catalogState.category === 'chaussures' && catalogState.size) params.set('size', catalogState.size);
  if (catalogState.sort) params.set('sort', catalogState.sort);

  try {
    const data = await api(`/api/listings?${params.toString()}`);
    catalogState.listings = data.listings || [];

    const label = catalogState.category === 'chaussures' ? 'modèle(s) disponible(s)' : 'plat(s) disponible(s)';
    titleEl.textContent = `${catalogState.listings.length} ${label}${
      catalogState.commune !== 'all' ? ` à ${catalogState.commune}` : ' à Abidjan'
    }`;

    if (catalogState.listings.length === 0) {
      container.className = '';
      container.innerHTML = `
        <div class="empty-state">
          <h3>Aucune offre trouvée avec ces filtres</h3>
          <p>Essayez d’élargir le budget ou de chercher dans tout Abidjan.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-filters">Réinitialiser les filtres</button>
        </div>
      `;
      container.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
        catalogState.q = '';
        catalogState.commune = 'all';
        catalogState.maxPrice = '';
        catalogState.size = '';
        root.querySelector('#filter-q').value = '';
        root.querySelector('#filter-commune').value = 'all';
        root.querySelector('#filter-budget').value = '';
        loadAndRenderListings(root);
      });
      return;
    }

    container.className = 'listings-grid';
    container.innerHTML = catalogState.listings.map((item) => renderListingCard(item)).join('');

    container.querySelectorAll('[data-reserve-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const listing = catalogState.listings.find((l) => l.id === Number(btn.dataset.reserveId));
        if (listing) openReservationModal(listing, () => loadAndRenderListings(root));
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderListingCard(item) {
  const isShoes = item.category === 'chaussures';
  const freshLabel = formatRelativeTime(item.confirmed_at);
  const included = item.details?.included;
  const isDemo = item.details?.isDemo;

  return `
    <article class="card">
      <div class="card-media">
        <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" loading="lazy" />
        <div class="card-badges">
          <span class="badge badge-fresh">
            <span class="pulse-dot"></span>
            Confirmé ${escapeHtml(freshLabel)}
          </span>
          <div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
            ${item.merchant.featured ? '<span class="badge badge-pro">★ Pro</span>' : ''}
            ${isDemo ? '<span class="badge badge-demo">Exemple</span>' : ''}
          </div>
        </div>
      </div>

      <div class="card-body">
        <div class="card-title-row">
          <h3 class="card-title">${escapeHtml(item.title)}</h3>
          <span class="price-tag">${formatXof(item.price_xof)}</span>
        </div>

        <p class="card-desc">${escapeHtml(item.description || '')}</p>

        ${
          included
            ? `<div><span class="badge badge-soft-green">✓ ${escapeHtml(included)}</span></div>`
            : ''
        }

        ${
          isShoes
            ? `
          <div>
            <div style="font-size:12px; font-weight:700; color:var(--text-muted); margin-bottom:5px;">
              Pointures en stock maintenant :
            </div>
            <div class="sizes-list">
              ${item.available_sizes
                .map(
                  (s) =>
                    `<span class="size-pill ${catalogState.size === s.size ? 'highlight' : ''}">
                      ${escapeHtml(s.size)} <small style="opacity:0.75">(${s.qty})</small>
                    </span>`
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }

        <div class="card-meta">
          <div class="card-meta-row">
            <strong>${escapeHtml(item.merchant.business_name)}</strong>
            <span style="color:var(--lagoon); font-weight:700;">${
              isShoes ? `${item.stock_total} paire(s)` : `${item.stock_total} portion(s)`
            }</span>
          </div>
          <div style="color:var(--text-muted); font-size:12.5px;">
            📍 ${escapeHtml(item.commune)}${item.landmark ? ` • ${escapeHtml(item.landmark)}` : ''}
          </div>
          <div style="color:var(--text-muted); font-size:12.5px;">
            🕒 Retrait jusqu’à <strong>${escapeHtml(item.pickup_until)}</strong>
            ${item.details?.holdDuration ? ` • ${escapeHtml(item.details.holdDuration)}` : ''}
          </div>
        </div>

        <div class="card-footer">
          <button type="button" class="btn btn-primary" style="flex:1;" data-reserve-id="${item.id}">
            ${isShoes ? 'Réserver ma pointure' : 'Mettre ma portion de côté'}
          </button>
          <a
            href="https://wa.me/?text=${encodeURIComponent(
              `Regarde sur Tout Près Abidjan : ${item.title} à ${formatXof(item.price_xof)} (${item.commune}) chez ${item.merchant.business_name} 👉 ${window.location.origin}`
            )}"
            target="_blank"
            rel="noopener"
            class="btn btn-secondary btn-sm"
            title="Partager sur WhatsApp"
          >
            Partager
          </a>
        </div>
      </div>
    </article>
  `;
}

function openReservationModal(listing, onSuccess) {
  const isShoes = listing.category === 'chaussures';
  const defaultSize = catalogState.size && listing.sizes?.[catalogState.size]
    ? catalogState.size
    : listing.available_sizes?.[0]?.size || '';

  openModal(
    isShoes ? 'Réserver cette paire pour essayage' : 'Réserver votre portion',
    `
    <div style="display:flex; gap:12px; align-items:center; padding:12px; background:var(--surface-alt); border-radius:12px; margin-bottom:16px;">
      <img src="${escapeHtml(listing.image_url)}" alt="" style="width:68px; height:56px; border-radius:8px; object-fit:cover;" />
      <div>
        <div style="font-weight:800;">${escapeHtml(listing.title)}</div>
        <div style="font-size:13px; color:var(--text-muted);">${escapeHtml(listing.merchant.business_name)} • ${escapeHtml(listing.commune)}</div>
        <div style="font-weight:800; color:var(--primary);">${formatXof(listing.price_xof)}</div>
      </div>
    </div>

    <form id="reservation-form" class="form-grid">
      ${
        isShoes
          ? `
        <div class="field">
          <label for="res-size">Pointure souhaitée</label>
          <select id="res-size" class="select" required>
            ${listing.available_sizes
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.size)}" ${s.size === defaultSize ? 'selected' : ''}>
                    Pointure ${escapeHtml(s.size)} (${s.qty} dispo)
                  </option>`
              )
              .join('')}
          </select>
        </div>
      `
          : ''
      }

      <div class="field">
        <label for="res-qty">${isShoes ? 'Nombre de paires' : 'Nombre de portions'}</label>
        <input id="res-qty" class="input" type="number" min="1" max="${listing.stock_total}" value="1" required />
      </div>

      <div class="field ${isShoes ? 'form-full' : ''}">
        <label for="res-time">Heure de passage prévue</label>
        <input id="res-time" class="input" type="text" value="${isShoes ? 'Aujourd’hui 16h30' : '12h45'}" required />
      </div>

      <div class="field">
        <label for="res-name">Votre nom</label>
        <input id="res-name" class="input" type="text" placeholder="Ex. Kouadio Serge" required />
      </div>

      <div class="field">
        <label for="res-phone">Votre WhatsApp (CI)</label>
        <input id="res-phone" class="input" type="tel" placeholder="07 08 11 22 33" required />
      </div>

      <div class="field form-full">
        <label for="res-note">Note au commerçant (optionnel)</label>
        <input id="res-note" class="input" type="text" placeholder="${
          isShoes ? 'Ex. Je passe essayer après le travail' : 'Ex. Peu de piment, bien chaud SVP'
        }" />
      </div>

      <div class="form-full" style="display:flex; justify-content:space-between; align-items:center; padding-top:6px;">
        <div>
          <span style="font-size:12px; color:var(--text-muted); display:block;">Paiement sur place au retrait</span>
          <strong id="res-total" style="font-size:18px; color:var(--primary);">${formatXof(listing.price_xof)}</strong>
        </div>
        <button type="submit" class="btn btn-primary btn-lg" id="btn-confirm-res">Confirmer la réservation</button>
      </div>
    </form>
  `
  );

  const form = document.querySelector('#reservation-form');
  const qtyInput = document.querySelector('#res-qty');
  const totalEl = document.querySelector('#res-total');

  qtyInput.addEventListener('input', () => {
    const qty = Math.max(1, Number(qtyInput.value || 1));
    totalEl.textContent = formatXof(listing.price_xof * qty);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.querySelector('#btn-confirm-res');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Réservation en cours…';

    try {
      const payload = {
        listing_id: listing.id,
        quantity: Number(qtyInput.value || 1),
        selected_size: isShoes ? document.querySelector('#res-size').value : '',
        pickup_time: document.querySelector('#res-time').value,
        customer_name: document.querySelector('#res-name').value,
        customer_phone: document.querySelector('#res-phone').value,
        note: document.querySelector('#res-note').value,
      };
      const result = await api('/api/reservations', { method: 'POST', body: payload });
      showToast('Réservation confirmée !', 'success');
      if (onSuccess) onSuccess();

      openModal(
        'C’est réservé !',
        `
        <p style="margin-top:0; color:var(--text-muted);">
          Votre ${isShoes ? 'paire' : 'portion'} est bloquée chez <strong>${escapeHtml(result.merchant_name)}</strong> (${escapeHtml(result.commune)}).
        </p>

        <div class="pickup-code-box">
          <span style="font-size:12px; font-weight:700; text-transform:uppercase; color:var(--lagoon);">Code de retrait à présenter</span>
          <strong>${escapeHtml(result.reservation.pickup_code)}</strong>
          <span style="font-size:13px; color:var(--text-muted);">Montant à régler sur place : ${formatXof(result.reservation.total_xof)}</span>
        </div>

        <div style="font-size:13.5px; background:var(--surface-alt); padding:12px; border-radius:10px; margin-bottom:16px;">
          📍 <strong>${escapeHtml(result.commune)}</strong>${result.landmark ? ` — ${escapeHtml(result.landmark)}` : ''}<br/>
          🕒 Passage prévu : <strong>${escapeHtml(result.reservation.pickup_time)}</strong>
        </div>

        <div style="display:flex; flex-direction:column; gap:10px;">
          <a href="${escapeHtml(result.whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-lg btn-block">
            Envoyer la confirmation sur WhatsApp
          </a>
          <button type="button" class="btn btn-secondary btn-block" id="btn-done-res">Fermer</button>
        </div>
      `
      );
      document.querySelector('#btn-done-res')?.addEventListener('click', closeModal);
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirmer la réservation';
    }
  });
}
