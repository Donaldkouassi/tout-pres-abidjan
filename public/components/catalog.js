import {
  ICONS,
  api,
  closeModal,
  escapeHtml,
  formatRelativeTime,
  formatXof,
  getFavorites,
  openModal,
  renderLocationOptions,
  showToast,
  toggleFavorite,
} from '../app.js';

const catalogState = {
  category: 'repas',
  subcategory: 'all',
  q: '',
  commune: 'all',
  maxPrice: '',
  size: '',
  sort: 'featured',
  onlyFavorites: false,
  selectedCardSize: {},
  allCategoryItems: [],
  listings: [],
};

const REPAS_BUDGETS = [1500, 2000, 3000, 5000];
const SHOP_BUDGETS = [5000, 10000, 15000, 25000];
const SHOE_SIZES = ['37', '38', '39', '40', '41', '42', '43', '44', '45'];
const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

const REPAS_SUBCATEGORIES = [
  { id: 'all', label: 'Tous' },
  { id: 'maquis', label: 'Maquis' },
  { id: 'restaurant', label: 'Restaurant' },
  { id: 'garba_grillades', label: 'Garba & Grillades' },
];

const SHOP_SUBCATEGORIES = [
  { id: 'all', label: 'Tout' },
  { id: 'chaussures', label: 'Chaussures' },
  { id: 'habillement', label: 'Habillement' },
  { id: 'parfums_beaute', label: 'Parfums & Beauté' },
  { id: 'sacs_accessoires', label: 'Sacs & Accessoires' },
];

const SUBCATEGORY_LABELS = {
  maquis: 'Maquis',
  restaurant: 'Restaurant',
  garba_grillades: 'Garba & Grillades',
  chaussures: 'Chaussures',
  habillement: 'Habillement',
  parfums_beaute: 'Parfums & Beauté',
  sacs_accessoires: 'Sacs & Accessoires',
};

export async function renderCatalogView(root, meta) {
  const stats = meta?.stats || {};
  const abidjanList = meta?.abidjanCommunes || [];
  const interiorList = meta?.interiorCities || [];
  const isShoes = catalogState.category === 'chaussures';

  // Fetch unfiltered category list once for live mosaic & city counters
  try {
    const allRes = await api(`/api/listings?category=${encodeURIComponent(catalogState.category)}`);
    catalogState.allCategoryItems = allRes.listings || [];
  } catch {
    catalogState.allCategoryItems = [];
  }

  const communeCounts = {};
  for (const item of catalogState.allCategoryItems) {
    communeCounts[item.commune] = (communeCounts[item.commune] || 0) + 1;
  }

  // Highlight key cities & active communes in the quick-bar (Abidjan + Interior transit cities)
  const featuredStrip = [
    ...new Set([
      ...Object.keys(communeCounts),
      'Deux-Plateaux',
      'Cocody',
      'Plateau',
      'Marcory',
      'Yopougon',
      'Toumodi',
      'Yamoussoukro',
      'Bouaké',
      'Grand-Bassam',
      'San-Pédro',
      'Daloa',
      'Korhogo',
      ...abidjanList.slice(0, 6),
      ...interiorList.slice(0, 6),
    ]),
  ];

  const mosaicItems = catalogState.allCategoryItems.slice(0, 3);
  const favCount = getFavorites().length;

  root.innerHTML = `
    <section class="market-header">
      <div class="container">
        <div class="market-header-grid">
          <div>
            <div class="market-kicker">
              <span class="live-dot"></span>
              Stock confirmé partout en Côte d’Ivoire
            </div>
            <h1>${
              isShoes
                ? 'Mode, chaussures, parfums et boutiques locales près de toi.'
                : 'Restaurants & maquis partout en Côte d’Ivoire - même en voyage.'
            }</h1>
            <p class="market-sub">
              ${
                isShoes
                  ? 'Chaussures à ta pointure, vêtements, parfums, sacs et accessoires vendus par les commerçants d’Abidjan et de l’intérieur. Comparez par budget et réservez.'
                  : 'À Abidjan ou de passage à Toumodi, Yamoussoukro, Bouaké ou San-Pédro : trouvez un maquis ou un restaurant ouvert près de vous selon votre plat et votre budget F CFA.'
              }
            </p>
          </div>

          <div class="hero-mosaic" id="hero-mosaic">
            ${mosaicItems
              .map(
                (m) => `
              <button type="button" class="mosaic-tile" data-quickview-id="${m.id}" title="${escapeHtml(m.title)}">
                <img src="${escapeHtml(m.image_url)}" alt="${escapeHtml(m.title)}" />
                <div class="mosaic-caption">
                  ${formatXof(m.price_xof)}
                  <span>${escapeHtml(m.commune)}</span>
                </div>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="search-bar-shell">
          <div class="search-bar-top">
            <div class="vertical-tabs" role="tablist">
              <button type="button" class="cat-tab ${!isShoes ? 'active' : ''}" data-cat="repas" role="tab">
                <span class="icon">${ICONS.dish}</span>
                Restaurants & Maquis
                <span class="tab-count">${stats.repas_count ?? 0}</span>
              </button>
              <button type="button" class="cat-tab ${isShoes ? 'active' : ''}" data-cat="chaussures" role="tab">
                <span class="icon">${ICONS.shoe}</span>
                Mode, Chaussures & Parfums
                <span class="tab-count">${stats.chaussures_count ?? 0}</span>
              </button>
            </div>
            <div class="search-meta-stats">
              <span>${stats.active_merchants ?? 0} commerces vérifiés</span>
              <span>•</span>
              <span>Gratuit pour les clients</span>
            </div>
          </div>

          <div class="search-row">
            <div class="search-cell">
              <label for="filter-q">${isShoes ? 'Article, parfum, vêtement ou boutique' : 'Plat, maquis ou restaurant'}</label>
              <input
                id="filter-q"
                class="search-inline-input"
                type="search"
                value="${escapeHtml(catalogState.q)}"
                placeholder="${
                  isShoes
                    ? 'Mocassins, sneakers, parfum, robe, sac...'
                    : 'Foutou banane sauce graine, garba, attiéké...'
                }"
              />
            </div>

            <div class="search-cell">
              <label for="filter-commune">Ville / Commune</label>
              <select id="filter-commune" class="search-inline-select">
                ${renderLocationOptions(meta, catalogState.commune, true)}
              </select>
            </div>

            <div class="search-cell">
              <label for="filter-budget">Budget max (F CFA)</label>
              <input
                id="filter-budget"
                class="search-inline-input"
                type="number"
                min="500"
                step="500"
                value="${escapeHtml(catalogState.maxPrice)}"
                placeholder="${isShoes ? 'Ex. 25 000' : 'Ex. 2 000'}"
              />
            </div>

            <div class="search-cell">
              <label for="filter-sort">Trier</label>
              <select id="filter-sort" class="search-inline-select">
                <option value="featured" ${catalogState.sort === 'featured' ? 'selected' : ''}>Recommandés</option>
                <option value="price_asc" ${catalogState.sort === 'price_asc' ? 'selected' : ''}>Prix croissant</option>
                <option value="recent" ${catalogState.sort === 'recent' ? 'selected' : ''}>Confirmés récemment</option>
              </select>
            </div>
          </div>

          <div class="filter-strip">
            <span class="filter-strip-label">Type</span>
            ${(isShoes ? SHOP_SUBCATEGORIES : REPAS_SUBCATEGORIES)
              .map(
                (sub) =>
                  `<button type="button" class="chip ${catalogState.subcategory === sub.id ? 'active' : ''}" data-subcat="${escapeHtml(sub.id)}">${escapeHtml(sub.label)}</button>`
              )
              .join('')}

            <span class="filter-strip-label" style="margin-left:10px;">Budget</span>
            <button type="button" class="chip ${!catalogState.maxPrice ? 'active' : ''}" data-budget="">Tous</button>
            ${(isShoes ? SHOP_BUDGETS : REPAS_BUDGETS)
              .map(
                (b) =>
                  `<button type="button" class="chip ${String(catalogState.maxPrice) === String(b) ? 'active' : ''}" data-budget="${b}">≤ ${b.toLocaleString('fr-FR')} F</button>`
              )
              .join('')}

            ${
              isShoes && (catalogState.subcategory === 'all' || catalogState.subcategory === 'chaussures')
                ? `
              <span class="filter-strip-label" style="margin-left:10px;">Pointure</span>
              <button type="button" class="chip ${!catalogState.size ? 'active' : ''}" data-size="">Toutes</button>
              ${SHOE_SIZES.map(
                (s) =>
                  `<button type="button" class="chip ${catalogState.size === s ? 'active' : ''}" data-size="${s}">${s}</button>`
              ).join('')}
            `
                : isShoes && catalogState.subcategory === 'habillement'
                ? `
              <span class="filter-strip-label" style="margin-left:10px;">Taille</span>
              <button type="button" class="chip ${!catalogState.size ? 'active' : ''}" data-size="">Toutes</button>
              ${CLOTHING_SIZES.map(
                (s) =>
                  `<button type="button" class="chip ${catalogState.size === s ? 'active' : ''}" data-size="${s}">${s}</button>`
              ).join('')}
            `
                : ''
            }
          </div>
        </div>
      </div>
    </section>

    <div class="commune-bar">
      <div class="container">
        <div class="commune-bar-inner" id="commune-strip">
          <button type="button" class="commune-btn ${catalogState.commune === 'all' ? 'active' : ''}" data-cstrip="all">
            Toute la Côte d’Ivoire <span class="c-cnt">(${catalogState.allCategoryItems.length})</span>
          </button>
          ${featuredStrip
            .map((c) => {
              const cnt = communeCounts[c] || 0;
              return `
              <button type="button" class="commune-btn ${catalogState.commune === c ? 'active' : ''}" data-cstrip="${escapeHtml(c)}">
                ${escapeHtml(c)}${cnt > 0 ? ` <span class="c-cnt">(${cnt})</span>` : ''}
              </button>
            `;
            })
            .join('')}
        </div>
      </div>
    </div>

    <section class="container">
      <div class="results-header">
        <h2 id="results-title">Chargement des offres…</h2>
        <div class="results-actions">
          <button type="button" class="btn ${catalogState.onlyFavorites ? 'btn-accent' : 'btn-secondary'} btn-sm" id="btn-toggle-favs">
            <span class="icon">${catalogState.onlyFavorites ? ICONS.heartFilled : ICONS.heart}</span>
            Favoris (<span id="fav-count-badge">${favCount}</span>)
          </button>
          <a href="#/marchand" class="btn btn-ghost btn-sm">Publier un maquis ou une boutique</a>
        </div>
      </div>
      <div id="listings-container" class="listings-grid"></div>
    </section>
  `;

  // Mosaic quick-view clicks
  root.querySelectorAll('#hero-mosaic [data-quickview-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = catalogState.allCategoryItems.find((l) => l.id === Number(btn.dataset.quickviewId));
      if (item) openQuickViewModal(item, () => loadAndRenderListings(root));
    });
  });

  // Vertical switch
  root.querySelectorAll('.cat-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.category = btn.dataset.cat;
      catalogState.subcategory = 'all';
      catalogState.q = '';
      catalogState.maxPrice = '';
      catalogState.size = '';
      catalogState.onlyFavorites = false;
      renderCatalogView(root, meta);
    });
  });

  // Subcategory switch
  root.querySelectorAll('[data-subcat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      catalogState.subcategory = chip.dataset.subcat;
      catalogState.size = '';
      renderCatalogView(root, meta);
    });
  });

  // Commune quick strip
  const communeSelect = root.querySelector('#filter-commune');
  root.querySelectorAll('[data-cstrip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.commune = btn.dataset.cstrip;
      communeSelect.value = catalogState.commune;
      root.querySelectorAll('[data-cstrip]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadAndRenderListings(root);
    });
  });

  // Favorites filter toggle
  root.querySelector('#btn-toggle-favs').addEventListener('click', () => {
    catalogState.onlyFavorites = !catalogState.onlyFavorites;
    const btn = root.querySelector('#btn-toggle-favs');
    btn.className = `btn ${catalogState.onlyFavorites ? 'btn-accent' : 'btn-secondary'} btn-sm`;
    loadAndRenderListings(root);
  });

  // Search inputs
  let debounceTimer;
  const qInput = root.querySelector('#filter-q');
  qInput.addEventListener('input', () => {
    catalogState.q = qInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 160);
  });

  communeSelect.addEventListener('change', (e) => {
    catalogState.commune = e.target.value;
    root.querySelectorAll('[data-cstrip]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cstrip === catalogState.commune);
    });
    loadAndRenderListings(root);
  });

  const budgetInput = root.querySelector('#filter-budget');
  budgetInput.addEventListener('input', () => {
    catalogState.maxPrice = budgetInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 180);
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
  if (catalogState.subcategory && catalogState.subcategory !== 'all') params.set('subcategory', catalogState.subcategory);
  if (catalogState.q.trim()) params.set('q', catalogState.q.trim());
  if (catalogState.commune && catalogState.commune !== 'all') params.set('commune', catalogState.commune);
  if (catalogState.maxPrice) params.set('maxPrice', catalogState.maxPrice);
  if (catalogState.category === 'chaussures' && catalogState.size) params.set('size', catalogState.size);
  if (catalogState.sort) params.set('sort', catalogState.sort);

  try {
    const data = await api(`/api/listings?${params.toString()}`);
    let items = data.listings || [];
    const favs = new Set(getFavorites());
    if (catalogState.onlyFavorites) {
      items = items.filter((l) => favs.has(l.id));
    }
    catalogState.listings = items;

    const label = catalogState.category === 'chaussures' ? 'article(s) en stock' : 'plat(s) disponible(s)';
    titleEl.textContent = catalogState.onlyFavorites
      ? `${items.length} favori(s) sauvegardé(s)`
      : `${items.length} ${label}${catalogState.commune !== 'all' ? ` - ${catalogState.commune}` : ' en Côte d’Ivoire'}`;

    if (items.length === 0) {
      container.className = '';
      container.innerHTML = `
        <div class="empty-state">
          <h3 style="margin-top:0; color:var(--ink);">Aucune offre publiée ici pour le moment</h3>
          <p style="margin-bottom:14px;">Essayez une autre ville / commune ou soyez le premier commerçant à publier dans cette localité (14 jours gratuits).</p>
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-filters">Tout afficher</button>
            <a href="#/marchand" class="btn btn-accent btn-sm">Inscrire mon maquis / boutique</a>
          </div>
        </div>
      `;
      container.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
        catalogState.q = '';
        catalogState.commune = 'all';
        catalogState.maxPrice = '';
        catalogState.size = '';
        catalogState.onlyFavorites = false;
        root.querySelector('#filter-q').value = '';
        root.querySelector('#filter-commune').value = 'all';
        root.querySelector('#filter-budget').value = '';
        root.querySelectorAll('[data-cstrip]').forEach((b) => b.classList.toggle('active', b.dataset.cstrip === 'all'));
        loadAndRenderListings(root);
      });
      return;
    }

    container.className = 'listings-grid';
    container.innerHTML = items.map((item) => renderListingCard(item, favs.has(item.id))).join('');

    // Interactive favorite hearts
    container.querySelectorAll('[data-fav-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const res = toggleFavorite(btn.dataset.favId);
        btn.classList.toggle('active', res.added);
        btn.innerHTML = res.added ? ICONS.heartFilled : ICONS.heart;
        const badge = root.querySelector('#fav-count-badge');
        if (badge) badge.textContent = String(res.count);
        showToast(res.added ? 'Ajouté à vos favoris' : 'Retiré des favoris', 'info');
        if (catalogState.onlyFavorites && !res.added) {
          loadAndRenderListings(root);
        }
      });
    });

    // Interactive inline shoe size buttons
    container.querySelectorAll('[data-pick-size]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.listingId);
        const size = btn.dataset.pickSize;
        catalogState.selectedCardSize[id] = size;
        const card = btn.closest('.card');
        card.querySelectorAll('[data-pick-size]').forEach((b) => b.classList.toggle('selected', b.dataset.pickSize === size));
        const reserveBtn = card.querySelector('[data-reserve-id]');
        if (reserveBtn) reserveBtn.textContent = `Réserver (${size})`;
      });
    });

    // Quick-view detail drawer on photo or title click
    container.querySelectorAll('[data-quickview-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const listing = catalogState.listings.find((l) => l.id === Number(el.dataset.quickviewId));
        if (listing) openQuickViewModal(listing, () => loadAndRenderListings(root));
      });
    });

    // Direct reservation CTA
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

function renderListingCard(item, isFav) {
  const isShop = item.category === 'chaussures';
  const hasSizes = (item.available_sizes || []).length > 0;
  const freshLabel = formatRelativeTime(item.confirmed_at);
  const included = item.details?.included;
  const isDemo = item.details?.isDemo;
  const subLabel = SUBCATEGORY_LABELS[item.subcategory] || (isShop ? 'Boutique' : 'Maquis');
  const pickedSize = catalogState.selectedCardSize[item.id] || catalogState.size || '';
  const sizePrompt = item.subcategory === 'habillement' ? 'Tailles en stock' : 'Cliquez votre pointure';
  const stockUnit = !isShop
    ? `${item.stock_total} portion(s)`
    : item.subcategory === 'chaussures'
    ? `${item.stock_total} paire(s)`
    : `${item.stock_total} en stock`;

  return `
    <article class="card">
      <div class="card-media" data-quickview-id="${item.id}">
        <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" loading="lazy" />
        <div class="card-overlay-top">
          <span class="fresh-tag">
            <span class="live-dot" style="width:6px;height:6px;box-shadow:none;"></span>
            Confirmé ${escapeHtml(freshLabel)}
          </span>
          <button type="button" class="fav-btn ${isFav ? 'active' : ''}" data-fav-id="${item.id}" aria-label="Sauvegarder en favori">
            ${isFav ? ICONS.heartFilled : ICONS.heart}
          </button>
        </div>
        <div class="card-overlay-bottom">
          <span class="overlay-chip overlay-pro">${escapeHtml(subLabel)}</span>
          ${item.merchant.featured ? '<span class="overlay-chip overlay-pro">Pro</span>' : ''}
          ${isDemo ? '<span class="overlay-chip overlay-demo">Exemple</span>' : ''}
        </div>
      </div>

      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title" data-quickview-id="${item.id}">${escapeHtml(item.title)}</h3>
          <span class="price-tag">${formatXof(item.price_xof)}</span>
        </div>

        <p class="card-desc">${escapeHtml(item.description || '')}</p>

        ${
          included
            ? `<div class="card-include"><span class="icon">${ICONS.check}</span> ${escapeHtml(included)}</div>`
            : ''
        }

        ${
          hasSizes
            ? `
          <div>
            <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:var(--ink-muted); margin-bottom:6px;">
              ${escapeHtml(sizePrompt)}
            </div>
            <div class="sizes-picker">
              ${item.available_sizes
                .map(
                  (s) =>
                    `<button type="button" class="size-btn ${pickedSize === s.size ? 'selected' : ''}" data-listing-id="${item.id}" data-pick-size="${escapeHtml(s.size)}">
                      ${escapeHtml(s.size)}<small>(${s.qty})</small>
                    </button>`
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
            <span class="stock-text">${escapeHtml(stockUnit)}</span>
          </div>
          <div class="meta-line">
            <span class="icon">${ICONS.pin}</span>
            <span>${escapeHtml(item.commune)}${item.landmark ? ` - ${escapeHtml(item.landmark)}` : ''}</span>
          </div>
          <div class="meta-line">
            <span class="icon">${ICONS.clock}</span>
            <span>Retrait jusqu’à <strong>${escapeHtml(item.pickup_until)}</strong></span>
          </div>
        </div>

        <div class="card-footer">
          <button type="button" class="btn btn-primary" style="flex:1;" data-reserve-id="${item.id}">
            ${
              !isShop
                ? 'Réserver ma portion'
                : hasSizes
                ? pickedSize
                  ? `Réserver (${escapeHtml(pickedSize)})`
                  : 'Réserver en boutique'
                : 'Réserver cet article'
            }
          </button>
          <a
            href="https://wa.me/?text=${encodeURIComponent(
              `${item.title} à ${formatXof(item.price_xof)} (${item.commune} - ${item.merchant.business_name}) sur Tout Près Côte d’Ivoire : ${window.location.origin}`
            )}"
            target="_blank"
            rel="noopener"
            class="btn btn-secondary btn-sm"
            title="Partager sur WhatsApp"
            aria-label="Partager sur WhatsApp"
          >
            <span class="icon">${ICONS.share}</span>
          </a>
        </div>
      </div>
    </article>
  `;
}

function openQuickViewModal(item, onSuccess) {
  const isShop = item.category === 'chaussures';
  const hasSizes = (item.available_sizes || []).length > 0;
  const mapsQuery = encodeURIComponent(`${item.merchant.business_name} ${item.landmark || ''} ${item.commune} Côte d'Ivoire`);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${mapsQuery}`;

  openModal(
    item.title,
    `
    <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" class="quickview-img" />

    <div style="display:flex; justify-content:space-between; align-items:baseline; gap:12px; margin-bottom:10px;">
      <div>
        <strong style="font-size:15px;">${escapeHtml(item.merchant.business_name)}</strong>
        <div style="font-size:13px; color:var(--ink-muted);">${escapeHtml(item.commune)}${item.landmark ? ` - ${escapeHtml(item.landmark)}` : ''}</div>
      </div>
      <strong style="font-size:20px; color:var(--accent); white-space:nowrap;">${formatXof(item.price_xof)}</strong>
    </div>

    <p style="font-size:14px; color:var(--ink-secondary); margin:0 0 14px;">${escapeHtml(item.description || '')}</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; padding:12px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:6px; margin-bottom:14px; font-size:13px;">
      <div><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Disponibilité</span><strong>Confirmé ${escapeHtml(formatRelativeTime(item.confirmed_at))}</strong></div>
      <div><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Retrait sur place</span><strong>Jusqu’à ${escapeHtml(item.pickup_until)}</strong></div>
      ${item.details?.included ? `<div style="grid-column:1/-1;"><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Détails</span><strong>${escapeHtml(item.details.included)}</strong></div>` : ''}
    </div>

    ${
      hasSizes
        ? `
      <div style="margin-bottom:16px;">
        <div style="font-size:11.5px; font-weight:700; text-transform:uppercase; color:var(--ink-muted); margin-bottom:6px;">Tailles / Pointures disponibles</div>
        <div class="sizes-picker">
          ${item.available_sizes
            .map(
              (s) =>
                `<button type="button" class="size-btn ${(catalogState.selectedCardSize[item.id] || catalogState.size) === s.size ? 'selected' : ''}" data-qv-size="${escapeHtml(s.size)}">
                  ${escapeHtml(s.size)}<small>(${s.qty})</small>
                </button>`
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }

    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button type="button" class="btn btn-accent btn-lg" style="flex:1;" id="btn-qv-reserve">
        ${isShop ? 'Réserver cet article' : 'Réserver ma portion'}
      </button>
      <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary">
        <span class="icon">${ICONS.map}</span> Itinéraire Maps
      </a>
    </div>
  `
  );

  document.querySelectorAll('[data-qv-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.selectedCardSize[item.id] = btn.dataset.qvSize;
      document.querySelectorAll('[data-qv-size]').forEach((b) => b.classList.toggle('selected', b.dataset.qvSize === btn.dataset.qvSize));
    });
  });

  document.querySelector('#btn-qv-reserve')?.addEventListener('click', () => {
    openReservationModal(item, onSuccess);
  });
}

function openReservationModal(listing, onSuccess) {
  const isShop = listing.category === 'chaussures';
  const hasSizes = (listing.available_sizes || []).length > 0;
  const preferredSize = catalogState.selectedCardSize[listing.id] || catalogState.size;
  const defaultSize =
    preferredSize && listing.sizes?.[preferredSize]
      ? preferredSize
      : listing.available_sizes?.[0]?.size || '';

  openModal(
    isShop ? 'Réserver votre article en boutique' : 'Réserver votre portion',
    `
    <div style="display:flex; gap:12px; align-items:center; padding:12px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:6px; margin-bottom:16px;">
      <img src="${escapeHtml(listing.image_url)}" alt="" style="width:66px; height:52px; border-radius:4px; object-fit:cover;" />
      <div>
        <div style="font-weight:700; font-size:14.5px;">${escapeHtml(listing.title)}</div>
        <div style="font-size:12.5px; color:var(--ink-muted);">${escapeHtml(listing.merchant.business_name)} • ${escapeHtml(listing.commune)}</div>
        <div style="font-weight:800; color:var(--accent); font-size:14px;">${formatXof(listing.price_xof)}</div>
      </div>
    </div>

    <form id="reservation-form" class="form-grid">
      ${
        hasSizes
          ? `
        <div class="field">
          <label for="res-size">${listing.subcategory === 'habillement' ? 'Taille souhaitée' : 'Pointure souhaitée'}</label>
          <select id="res-size" class="select" required>
            ${listing.available_sizes
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.size)}" ${s.size === defaultSize ? 'selected' : ''}>
                    ${escapeHtml(s.size)} (${s.qty} dispo)
                  </option>`
              )
              .join('')}
          </select>
        </div>
      `
          : ''
      }

      <div class="field">
        <label for="res-qty">${isShop ? 'Quantité' : 'Nombre de portions'}</label>
        <input id="res-qty" class="input" type="number" min="1" max="${listing.stock_total}" value="1" required />
      </div>

      <div class="field ${hasSizes ? 'form-full' : ''}">
        <label for="res-time">Heure de passage prévue</label>
        <input id="res-time" class="input" type="text" value="${isShop ? 'Aujourd’hui 16h30' : '12h45'}" required />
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
          isShop ? 'Ex. Je passe voir/essayer après le bureau' : 'Ex. Peu de piment, bien chaud SVP'
        }" />
      </div>

      <div class="form-full" style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px solid var(--border);">
        <div>
          <span style="font-size:11.5px; color:var(--ink-muted); display:block;">À régler sur place au retrait</span>
          <strong id="res-total" style="font-size:18px; color:var(--ink);">${formatXof(listing.price_xof)}</strong>
        </div>
        <button type="submit" class="btn btn-accent btn-lg" id="btn-confirm-res">Confirmer la réservation</button>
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
    submitBtn.textContent = 'Confirmation…';

    try {
      const payload = {
        listing_id: listing.id,
        quantity: Number(qtyInput.value || 1),
        selected_size: hasSizes ? document.querySelector('#res-size').value : '',
        pickup_time: document.querySelector('#res-time').value,
        customer_name: document.querySelector('#res-name').value,
        customer_phone: document.querySelector('#res-phone').value,
        note: document.querySelector('#res-note').value,
      };
      const result = await api('/api/reservations', { method: 'POST', body: payload });
      showToast('Réservation confirmée !', 'success');
      if (onSuccess) onSuccess();

      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${result.merchant_name} ${result.landmark || ''} ${result.commune} Côte d'Ivoire`)}`;

      openModal(
        'Réservation enregistrée',
        `
        <p style="margin-top:0; color:var(--ink-secondary); font-size:14px;">
          Votre ${isShop ? 'article' : 'portion'} est réservé(e) chez <strong>${escapeHtml(result.merchant_name)}</strong> (${escapeHtml(result.commune)}).
        </p>

        <div class="pickup-code-box">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:var(--forest);">Code de retrait à présenter</span>
          <strong>${escapeHtml(result.reservation.pickup_code)}</strong>
          <span style="font-size:13px; color:var(--ink-secondary);">Montant à régler sur place : ${formatXof(result.reservation.total_xof)}</span>
        </div>

        <div style="font-size:13px; background:var(--bg-subtle); border:1px solid var(--border); padding:12px; border-radius:6px; margin-bottom:16px;">
          <strong>${escapeHtml(result.commune)}</strong>${result.landmark ? ` - ${escapeHtml(result.landmark)}` : ''}<br/>
          Passage prévu : <strong>${escapeHtml(result.reservation.pickup_time)}</strong>
        </div>

        <div style="display:flex; flex-direction:column; gap:8px;">
          <a href="${escapeHtml(result.whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-lg btn-block">
            Confirmer mon passage sur WhatsApp
          </a>
          <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-block">
            Ouvrir l’itinéraire sur Google Maps
          </a>
          <button type="button" class="btn btn-ghost btn-block" id="btn-done-res">Fermer</button>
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
