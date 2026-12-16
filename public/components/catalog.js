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
} from '../app.js?v=3dfood2';

const catalogState = {
  subcategory: 'all',
  q: '',
  commune: 'all',
  maxPrice: '',
  sort: 'featured',
  onlyFavorites: false,
  allDishes: [],
  listings: [],
  carouselIdx: 0,
  carouselTimer: null,
};

const BUDGET_PRESETS = [1500, 2000, 3000, 5000];

const FOOD_TABS = [
  { id: 'all', label: 'Tous les plats' },
  { id: 'maquis', label: 'Maquis' },
  { id: 'restaurant', label: 'Restaurants' },
  { id: 'garba_grillades', label: 'Garba & Grillades' },
  { id: 'fastfood_jus', label: 'Fast-Food & Jus' },
];

const SUBCATEGORY_LABELS = {
  maquis: 'Maquis',
  restaurant: 'Restaurant',
  garba_grillades: 'Garba & Grillades',
  fastfood_jus: 'Fast-Food & Jus',
};

const QUICK_CRAVINGS = [
  { label: 'Foutou sauce graine', q: 'foutou', commune: 'all', maxPrice: '' },
  { label: 'Garba', q: 'garba', commune: 'all', maxPrice: '' },
  { label: 'Poisson braisé', q: 'braisé', commune: 'all', maxPrice: '' },
  { label: 'Budget ≤ 2 000 F', q: '', commune: 'all', maxPrice: '2000' },
  { label: 'De passage à Toumodi', q: '', commune: 'Toumodi', maxPrice: '' },
];

function stopCarouselTimer() {
  if (catalogState.carouselTimer) {
    clearInterval(catalogState.carouselTimer);
    catalogState.carouselTimer = null;
  }
}

export async function renderCatalogView(root, meta) {
  stopCarouselTimer();

  const stats = meta?.stats || {};
  const abidjanList = meta?.abidjanCommunes || [];
  const interiorList = meta?.interiorCities || [];

  try {
    const allRes = await api('/api/listings?category=repas');
    catalogState.allDishes = allRes.listings || [];
  } catch {
    catalogState.allDishes = [];
  }

  const communeCounts = {};
  const subCounts = { all: catalogState.allDishes.length };
  for (const item of catalogState.allDishes) {
    communeCounts[item.commune] = (communeCounts[item.commune] || 0) + 1;
    const sc = item.subcategory || 'maquis';
    subCounts[sc] = (subCounts[sc] || 0) + 1;
  }

  const allAreDemo = catalogState.allDishes.length > 0 && catalogState.allDishes.every((d) => d.details?.isDemo);
  const activeZones = Object.keys(communeCounts).sort((a, b) => (communeCounts[b] || 0) - (communeCounts[a] || 0));

  const showcaseDishes = catalogState.allDishes.slice(0, 6);
  if (catalogState.carouselIdx >= showcaseDishes.length) {
    catalogState.carouselIdx = 0;
  }
  const activeCitiesCount = activeZones.length;
  const favCount = getFavorites().length;

  root.innerHTML = `
    <section class="hero-3d-stage">
      <div class="container">
        <div class="hero-3d-grid">
          <div>
            <div class="hero-kicker-dark">
              <span class="live-dot"></span>
              ${
                allAreDemo
                  ? 'Pré-lancement Côte d’Ivoire - Aperçu des menus (Restaurateurs bienvenus)'
                  : 'En direct en Côte d’Ivoire - Plats confirmés aujourd’hui'
              }
            </div>
            <h1>Tu as quel budget ? Trouve <em>où manger tout près</em> maintenant.</h1>
            <p class="hero-sub-dark">
              À Abidjan ou en voyage à Toumodi, Yamoussoukro, Bouaké ou San-Pédro : indique ton budget en F CFA et ta ville pour voir immédiatement les maquis et restaurants où tu peux manger.
            </p>

            <div class="budget-finder-box" id="hero-budget-finder">
              <div class="budget-finder-top">
                <span class="budget-finder-label">Mon budget pour manger</span>
                <span class="budget-amount-display" id="hero-budget-display">${
                  catalogState.maxPrice ? `≤ ${formatXof(catalogState.maxPrice)}` : 'Tous les budgets'
                }</span>
              </div>

              <div class="budget-finder-inputs">
                <input
                  id="hero-budget-input"
                  class="budget-dark-input"
                  type="number"
                  min="500"
                  step="250"
                  value="${escapeHtml(catalogState.maxPrice)}"
                  placeholder="Ex. 2000 F CFA"
                />
                <select id="hero-commune-select" class="budget-dark-select">
                  ${renderLocationOptions(meta, catalogState.commune, true, communeCounts)}
                </select>
              </div>

              <input
                id="hero-budget-slider"
                class="budget-slider"
                type="range"
                min="500"
                max="6000"
                step="250"
                value="${Number(catalogState.maxPrice || 2000)}"
                aria-label="Choisir mon budget maximum en F CFA"
              />

              <div class="budget-quick-pills">
                <button type="button" class="budget-pill-btn ${!catalogState.maxPrice ? 'active' : ''}" data-hbudget="">Tout</button>
                <button type="button" class="budget-pill-btn ${String(catalogState.maxPrice) === '1000' ? 'active' : ''}" data-hbudget="1000">1 000 F</button>
                <button type="button" class="budget-pill-btn ${String(catalogState.maxPrice) === '1500' ? 'active' : ''}" data-hbudget="1500">1 500 F</button>
                <button type="button" class="budget-pill-btn ${String(catalogState.maxPrice) === '2000' ? 'active' : ''}" data-hbudget="2000">2 000 F</button>
                <button type="button" class="budget-pill-btn ${String(catalogState.maxPrice) === '3000' ? 'active' : ''}" data-hbudget="3000">3 000 F</button>
                <button type="button" class="budget-pill-btn ${String(catalogState.maxPrice) === '5000' ? 'active' : ''}" data-hbudget="5000">5 000 F</button>
              </div>

              <button type="button" class="btn btn-accent btn-lg btn-block" id="btn-hero-find-food">
                Trouver où manger maintenant
              </button>
            </div>

            <div class="craving-row" id="craving-row">
              ${QUICK_CRAVINGS.map(
                (c, i) =>
                  `<button type="button" class="craving-chip" data-craving="${i}">${escapeHtml(c.label)}</button>`
              ).join('')}
            </div>

            <div class="hero-metrics-dark">
              <div class="hero-metric">
                <strong>${stats.repas_count ?? catalogState.allDishes.length}</strong>
                <span>Plats prêts maintenant</span>
              </div>
              <div class="hero-metric">
                <strong>${stats.active_merchants ?? 0}</strong>
                <span>Maquis & restaurants</span>
              </div>
              <div class="hero-metric">
                <strong>${activeCitiesCount}</strong>
                <span>Villes & communes actives</span>
              </div>
            </div>
          </div>

          <div class="showcase-3d-wrap" id="showcase-3d">
            <div class="showcase-3d-glow" aria-hidden="true"></div>
            <div class="showcase-3d-track" id="showcase-3d-track">
              ${showcaseDishes
                .map(
                  (dish, idx) => `
                <div class="dish-3d-card" data-s3d-idx="${idx}" data-dish-id="${dish.id}">
                  <div class="dish-3d-frame">
                    <img src="${escapeHtml(dish.image_url)}" alt="${escapeHtml(dish.title)}" />
                    <div class="dish-3d-glare"></div>
                    <div class="dish-3d-shade"></div>
                  </div>
                  <div class="dish-3d-badge-float">
                    <span class="live-dot" style="width:6px;height:6px;box-shadow:none;"></span>
                    ${escapeHtml(dish.commune)}
                  </div>
                  <div class="dish-3d-price-float">${formatXof(dish.price_xof)}</div>
                  <div class="dish-3d-info-float">
                    <strong>${escapeHtml(dish.title)}</strong>
                    <small>${escapeHtml(dish.merchant.business_name)} - ${dish.stock_total} portion(s)</small>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>

            ${
              showcaseDishes.length > 1
                ? `
              <div class="showcase-3d-controls">
                <button type="button" class="s3d-arrow" id="s3d-prev" aria-label="Plat précédent">&lsaquo;</button>
                <div class="s3d-dots" id="s3d-dots">
                  ${showcaseDishes
                    .map(
                      (_, idx) =>
                        `<button type="button" class="s3d-dot ${idx === catalogState.carouselIdx ? 'active' : ''}" data-s3d-dot="${idx}" aria-label="Voir plat ${idx + 1}"></button>`
                    )
                    .join('')}
                </div>
                <button type="button" class="s3d-arrow" id="s3d-next" aria-label="Plat suivant">&rsaquo;</button>
              </div>
            `
                : ''
            }
          </div>
        </div>

        <div class="search-bar-shell" id="menu-search-anchor">
          <div class="search-bar-top">
            <div class="vertical-tabs" role="tablist">
              ${FOOD_TABS.map(
                (t) => `
                <button type="button" class="cat-tab ${catalogState.subcategory === t.id ? 'active' : ''}" data-foodtab="${escapeHtml(t.id)}" role="tab">
                  ${t.id === 'all' ? `<span class="icon">${ICONS.dish}</span>` : ''}
                  ${escapeHtml(t.label)}
                  <span class="tab-count">${subCounts[t.id] ?? 0}</span>
                </button>
              `
              ).join('')}
            </div>
            <div class="search-meta-stats">
              <span>Gratuit pour les clients</span>
              <span>•</span>
              <span>Paiement sur place</span>
            </div>
          </div>

          <div class="search-row">
            <div class="search-cell">
              <label for="filter-q">Quel plat veux-tu manger ?</label>
              <input
                id="filter-q"
                class="search-inline-input"
                type="search"
                value="${escapeHtml(catalogState.q)}"
                placeholder="Foutou banane sauce graine, garba, attiéké poisson braisé..."
              />
            </div>

            <div class="search-cell">
              <label for="filter-commune">Ville / Commune</label>
              <select id="filter-commune" class="search-inline-select">
                ${renderLocationOptions(meta, catalogState.commune, true, communeCounts)}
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
                placeholder="Ex. 2 000"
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
            <span class="filter-strip-label">Budget rapide</span>
            <button type="button" class="chip ${!catalogState.maxPrice ? 'active' : ''}" data-budget="">Tous</button>
            ${BUDGET_PRESETS.map(
              (b) =>
                `<button type="button" class="chip ${String(catalogState.maxPrice) === String(b) ? 'active' : ''}" data-budget="${b}">≤ ${b.toLocaleString('fr-FR')} F</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </section>

    <div class="commune-bar">
      <div class="container">
        <div class="commune-bar-inner" id="commune-strip">
          <button type="button" class="commune-btn ${catalogState.commune === 'all' ? 'active' : ''}" data-cstrip="all">
            Toutes les zones actives <span class="c-cnt">(${catalogState.allDishes.length})</span>
          </button>
          ${activeZones
            .map((c) => {
              const cnt = communeCounts[c] || 0;
              return `
              <button type="button" class="commune-btn ${catalogState.commune === c ? 'active' : ''}" data-cstrip="${escapeHtml(c)}">
                ${escapeHtml(c)} <span class="c-cnt">(${cnt})</span>
              </button>
            `;
            })
            .join('')}
          <a href="#/marchand" class="commune-btn" style="color:var(--accent); font-weight:700;">
            + Ouvrir ma ville / commune
          </a>
        </div>
      </div>
    </div>

    ${
      allAreDemo
        ? `
      <div class="container" style="margin-top:16px;">
        <div class="banner banner-warning" style="margin-bottom:0;">
          <div>
            <strong>Mode aperçu avant ouverture officielle :</strong> les plats ci-dessous sont des exemples fictifs de démonstration. Ne vous déplacez pas vers ces adresses tant que les vrais maquis partenaires ne sont pas publiés.
          </div>
          <a href="#/marchand" class="btn btn-accent btn-sm">Restaurateur ? Publiez votre vrai menu (14j gratuits)</a>
        </div>
      </div>
    `
        : ''
    }

    <section class="container">
      <div class="results-header">
        <h2 id="results-title">Chargement des plats...</h2>
        <div class="results-actions">
          <button type="button" class="btn ${catalogState.onlyFavorites ? 'btn-accent' : 'btn-secondary'} btn-sm" id="btn-toggle-favs">
            <span class="icon">${catalogState.onlyFavorites ? ICONS.heartFilled : ICONS.heart}</span>
            Favoris (<span id="fav-count-badge">${favCount}</span>)
          </button>
          <a href="#/marchand" class="btn btn-ghost btn-sm">Inscrire mon maquis / restaurant</a>
        </div>
      </div>
      <div id="listings-container" class="listings-grid"></div>
    </section>
  `;

  // Initialize 3D Hero Carousel Engine
  init3DShowcase(root, showcaseDishes, () => loadAndRenderListings(root));

  // Quick craving chips + live Hero Budget Finder
  const qInput = root.querySelector('#filter-q');
  const communeSelect = root.querySelector('#filter-commune');
  const budgetInput = root.querySelector('#filter-budget');
  const heroBudgetInput = root.querySelector('#hero-budget-input');
  const heroBudgetSlider = root.querySelector('#hero-budget-slider');
  const heroCommuneSelect = root.querySelector('#hero-commune-select');
  const heroBudgetDisplay = root.querySelector('#hero-budget-display');
  const heroFindBtn = root.querySelector('#btn-hero-find-food');

  function syncBudgetControls({ triggerLoad = true } = {}) {
    const budgetVal = catalogState.maxPrice ? Number(catalogState.maxPrice) : 0;
    heroBudgetInput.value = catalogState.maxPrice;
    budgetInput.value = catalogState.maxPrice;
    if (budgetVal >= 500 && budgetVal <= 6000) heroBudgetSlider.value = String(budgetVal);
    heroCommuneSelect.value = catalogState.commune;
    communeSelect.value = catalogState.commune;

    heroBudgetDisplay.textContent = budgetVal > 0 ? `≤ ${formatXof(budgetVal)}` : 'Tous les budgets';

    const matchingCount = catalogState.allDishes.filter((d) => {
      const okBudget = !budgetVal || d.price_xof <= budgetVal;
      const okCity = catalogState.commune === 'all' || d.commune.toLowerCase() === catalogState.commune.toLowerCase();
      return okBudget && okCity;
    }).length;

    const placeWord = matchingCount > 1 ? 'plats disponibles' : 'plat disponible';
    const citySuffix = catalogState.commune !== 'all' ? ` à ${catalogState.commune}` : '';
    heroFindBtn.textContent = budgetVal > 0
      ? `Voir les ${matchingCount} ${placeWord}${citySuffix} (≤ ${budgetVal.toLocaleString('fr-FR')} F)`
      : `Voir les ${matchingCount} ${placeWord}${citySuffix}`;

    root.querySelectorAll('[data-hbudget]').forEach((b) =>
      b.classList.toggle('active', b.dataset.hbudget === String(catalogState.maxPrice || ''))
    );
    root.querySelectorAll('[data-budget]').forEach((b) =>
      b.classList.toggle('active', b.dataset.budget === String(catalogState.maxPrice || ''))
    );
    root.querySelectorAll('[data-cstrip]').forEach((b) =>
      b.classList.toggle('active', b.dataset.cstrip === catalogState.commune)
    );

    if (triggerLoad) loadAndRenderListings(root);
  }

  heroBudgetInput.addEventListener('input', () => {
    catalogState.maxPrice = heroBudgetInput.value;
    syncBudgetControls({ triggerLoad: true });
  });

  heroBudgetSlider.addEventListener('input', () => {
    catalogState.maxPrice = heroBudgetSlider.value;
    syncBudgetControls({ triggerLoad: true });
  });

  heroCommuneSelect.addEventListener('change', () => {
    catalogState.commune = heroCommuneSelect.value;
    syncBudgetControls({ triggerLoad: true });
  });

  root.querySelectorAll('[data-hbudget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.maxPrice = btn.dataset.hbudget;
      syncBudgetControls({ triggerLoad: true });
    });
  });

  heroFindBtn.addEventListener('click', () => {
    loadAndRenderListings(root);
    root.querySelector('#results-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  syncBudgetControls({ triggerLoad: false });

  root.querySelectorAll('[data-craving]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = QUICK_CRAVINGS[Number(btn.dataset.craving)];
      if (!preset) return;
      catalogState.q = preset.q;
      catalogState.commune = preset.commune;
      catalogState.maxPrice = preset.maxPrice;
      catalogState.subcategory = 'all';
      qInput.value = preset.q;
      root.querySelectorAll('[data-foodtab]').forEach((t) => t.classList.toggle('active', t.dataset.foodtab === 'all'));
      syncBudgetControls({ triggerLoad: true });
      root.querySelector('#results-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // Food tabs (Tous, Maquis, Restaurants, Garba & Grillades, Fast-Food & Jus)
  root.querySelectorAll('[data-foodtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.subcategory = btn.dataset.foodtab;
      root.querySelectorAll('[data-foodtab]').forEach((b) => b.classList.toggle('active', b.dataset.foodtab === catalogState.subcategory));
      loadAndRenderListings(root);
    });
  });

  // Commune quick strip
  root.querySelectorAll('[data-cstrip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.commune = btn.dataset.cstrip;
      syncBudgetControls({ triggerLoad: true });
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
  qInput.addEventListener('input', () => {
    catalogState.q = qInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 160);
  });

  communeSelect.addEventListener('change', (e) => {
    catalogState.commune = e.target.value;
    syncBudgetControls({ triggerLoad: true });
  });

  budgetInput.addEventListener('input', () => {
    catalogState.maxPrice = budgetInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => syncBudgetControls({ triggerLoad: true }), 180);
  });

  root.querySelector('#filter-sort').addEventListener('change', (e) => {
    catalogState.sort = e.target.value;
    loadAndRenderListings(root);
  });

  root.querySelectorAll('[data-budget]').forEach((chip) => {
    chip.addEventListener('click', () => {
      catalogState.maxPrice = chip.dataset.budget;
      syncBudgetControls({ triggerLoad: true });
    });
  });

  await loadAndRenderListings(root);
}

function init3DShowcase(root, dishes, onUpdated) {
  const wrap = root.querySelector('#showcase-3d');
  if (!wrap || dishes.length === 0) return;

  const cards = [...wrap.querySelectorAll('.dish-3d-card')];
  const dots = [...wrap.querySelectorAll('[data-s3d-dot]')];
  const total = dishes.length;

  function applyPositions() {
    const center = catalogState.carouselIdx;
    const prev = (center - 1 + total) % total;
    const next = (center + 1) % total;

    cards.forEach((card, i) => {
      card.classList.remove('pos-center', 'pos-left', 'pos-right', 'pos-hidden', 'tilting');
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
      if (i === center) card.classList.add('pos-center');
      else if (total > 1 && i === prev) card.classList.add('pos-left');
      else if (total > 2 && i === next) card.classList.add('pos-right');
      else card.classList.add('pos-hidden');
    });

    dots.forEach((d, i) => d.classList.toggle('active', i === center));
  }

  function step(delta) {
    catalogState.carouselIdx = (catalogState.carouselIdx + delta + total) % total;
    applyPositions();
  }

  applyPositions();

  // Interactive pointer 3D tilt on active spotlight card
  wrap.addEventListener('mousemove', (e) => {
    const activeCard = wrap.querySelector('.dish-3d-card.pos-center');
    if (!activeCard) return;
    const rect = activeCard.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const clampedX = Math.max(0, Math.min(1, px));
    const clampedY = Math.max(0, Math.min(1, py));
    const ry = (clampedX - 0.5) * 18;
    const rx = (0.5 - clampedY) * 14;
    activeCard.classList.add('tilting');
    activeCard.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    activeCard.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    activeCard.style.setProperty('--gx', `${Math.round(clampedX * 100)}%`);
    activeCard.style.setProperty('--gy', `${Math.round(clampedY * 100)}%`);
  });

  wrap.addEventListener('mouseleave', () => {
    const activeCard = wrap.querySelector('.dish-3d-card.pos-center');
    if (!activeCard) return;
    activeCard.classList.remove('tilting');
    activeCard.style.setProperty('--rx', '0deg');
    activeCard.style.setProperty('--ry', '0deg');
  });

  // Click side card to focus it, click center card to open Quick-View
  cards.forEach((card) => {
    card.addEventListener('click', () => {
      const idx = Number(card.dataset.s3dIdx);
      if (idx !== catalogState.carouselIdx) {
        catalogState.carouselIdx = idx;
        applyPositions();
        return;
      }
      const dish = dishes[idx];
      if (dish) openQuickViewModal(dish, onUpdated);
    });
  });

  wrap.querySelector('#s3d-prev')?.addEventListener('click', () => step(-1));
  wrap.querySelector('#s3d-next')?.addEventListener('click', () => step(1));
  dots.forEach((dot) => {
    dot.addEventListener('click', () => {
      catalogState.carouselIdx = Number(dot.dataset.s3dDot);
      applyPositions();
    });
  });

  // Smooth auto-rotation paused on hover
  let paused = false;
  wrap.addEventListener('mouseenter', () => {
    paused = true;
  });
  wrap.addEventListener('mouseleave', () => {
    paused = false;
  });

  if (total > 1) {
    catalogState.carouselTimer = setInterval(() => {
      if (!document.body.contains(wrap)) {
        stopCarouselTimer();
        return;
      }
      if (!paused) step(1);
    }, 4200);
  }
}

function attachCard3DTilt(container) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  container.querySelectorAll('.card-tilt').forEach((card) => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - y) * 7;
      const ry = (x - 0.5) * 8;
      card.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
      card.style.setProperty('--mx', `${Math.round(x * 100)}%`);
      card.style.setProperty('--my', `${Math.round(y * 100)}%`);
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });
}

async function loadAndRenderListings(root) {
  const container = root.querySelector('#listings-container');
  const titleEl = root.querySelector('#results-title');
  if (!container) return;

  const params = new URLSearchParams();
  params.set('category', 'repas');
  if (catalogState.subcategory && catalogState.subcategory !== 'all') {
    params.set('subcategory', catalogState.subcategory);
  }
  if (catalogState.q.trim()) params.set('q', catalogState.q.trim());
  if (catalogState.commune && catalogState.commune !== 'all') params.set('commune', catalogState.commune);
  if (catalogState.maxPrice) params.set('maxPrice', catalogState.maxPrice);
  if (catalogState.sort) params.set('sort', catalogState.sort);

  try {
    const data = await api(`/api/listings?${params.toString()}`);
    let items = data.listings || [];
    const favs = new Set(getFavorites());
    if (catalogState.onlyFavorites) {
      items = items.filter((l) => favs.has(l.id));
    }
    catalogState.listings = items;

    titleEl.textContent = catalogState.onlyFavorites
      ? `${items.length} plat(s) favori(s)`
      : `${items.length} plat(s) disponible(s)${catalogState.commune !== 'all' ? ` - ${catalogState.commune}` : ' en Côte d’Ivoire'}`;

    if (items.length === 0) {
      container.className = '';
      container.innerHTML = `
        <div class="empty-state">
          <h3 style="margin-top:0; color:var(--ink);">Aucun plat publié ici pour le moment</h3>
          <p style="margin-bottom:14px;">Essayez une autre ville ou soyez le premier maquis / restaurant à publier dans cette localité (14 jours gratuits).</p>
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-filters">Tout afficher</button>
            <a href="#/marchand" class="btn btn-accent btn-sm">Inscrire mon maquis / restaurant</a>
          </div>
        </div>
      `;
      container.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
        catalogState.q = '';
        catalogState.commune = 'all';
        catalogState.maxPrice = '';
        catalogState.subcategory = 'all';
        catalogState.onlyFavorites = false;
        root.querySelector('#filter-q').value = '';
        root.querySelector('#filter-commune').value = 'all';
        root.querySelector('#filter-budget').value = '';
        root.querySelectorAll('[data-foodtab]').forEach((b) => b.classList.toggle('active', b.dataset.foodtab === 'all'));
        root.querySelectorAll('[data-cstrip]').forEach((b) => b.classList.toggle('active', b.dataset.cstrip === 'all'));
        loadAndRenderListings(root);
      });
      return;
    }

    container.className = 'listings-grid';
    container.innerHTML = items.map((item, idx) => renderDishCard(item, favs.has(item.id), idx)).join('');

    attachCard3DTilt(container);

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

    container.querySelectorAll('[data-quickview-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const listing = catalogState.listings.find((l) => l.id === Number(el.dataset.quickviewId));
        if (listing) openQuickViewModal(listing, () => loadAndRenderListings(root));
      });
    });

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

function renderDishCard(item, isFav, index) {
  const freshLabel = formatRelativeTime(item.confirmed_at);
  const included = item.details?.included;
  const isDemo = item.details?.isDemo;
  const subLabel = SUBCATEGORY_LABELS[item.subcategory] || 'Maquis';
  const delay = Math.min(index * 45, 270);
  const userBudget = Number(catalogState.maxPrice || 0);
  const remainingCash = userBudget > 0 ? userBudget - item.price_xof : null;

  return `
    <article class="card card-tilt" style="animation-delay:${delay}ms;">
      <div class="card-media" data-quickview-id="${item.id}">
        <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" loading="lazy" />
        <div class="card-glare"></div>
        <div class="card-overlay-top">
          ${
            isDemo
              ? `<span class="fresh-tag" style="background:rgba(178,115,11,0.92);">Aperçu démo (fictif)</span>`
              : `<span class="fresh-tag">
                  <span class="live-dot" style="width:6px;height:6px;box-shadow:none;"></span>
                  Confirmé ${escapeHtml(freshLabel)}
                </span>`
          }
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
          remainingCash !== null && remainingCash >= 0
            ? `<div><span class="budget-savings-tag">${
                remainingCash === 0
                  ? 'Pile dans ton budget'
                  : `Dans ton budget - il te reste ${formatXof(remainingCash)}`
              }</span></div>`
            : ''
        }

        ${
          included
            ? `<div class="card-include"><span class="icon">${ICONS.check}</span> ${escapeHtml(included)}</div>`
            : ''
        }

        <div class="card-meta">
          <div class="card-meta-row">
            <strong>${escapeHtml(item.merchant.business_name)}</strong>
            <span class="stock-text">${item.stock_total} portion(s)</span>
          </div>
          <div class="meta-line">
            <span class="icon">${ICONS.pin}</span>
            <span>${escapeHtml(item.commune)}${item.landmark ? ` - ${escapeHtml(item.landmark)}` : ''}</span>
          </div>
          <div class="meta-line">
            <span class="icon">${ICONS.clock}</span>
            <span>Service jusqu’à <strong>${escapeHtml(item.pickup_until)}</strong></span>
          </div>
        </div>

        <div class="card-footer">
          <button type="button" class="btn ${isDemo ? 'btn-secondary' : 'btn-primary'}" style="flex:1;" data-reserve-id="${item.id}">
            ${isDemo ? 'Voir l’aperçu démo' : 'Réserver ma portion'}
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

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; padding:12px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:6px; margin-bottom:16px; font-size:13px;">
      <div><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Disponibilité</span><strong>Confirmé ${escapeHtml(formatRelativeTime(item.confirmed_at))}</strong></div>
      <div><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Service / Retrait</span><strong>Jusqu’à ${escapeHtml(item.pickup_until)}</strong></div>
      ${item.details?.included ? `<div style="grid-column:1/-1;"><span style="color:var(--ink-muted); display:block; font-size:11px; text-transform:uppercase; font-weight:700;">Inclus dans l’assiette</span><strong>${escapeHtml(item.details.included)}</strong></div>` : ''}
    </div>

    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button type="button" class="btn btn-accent btn-lg" style="flex:1;" id="btn-qv-reserve">
        Réserver ma portion
      </button>
      <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary">
        <span class="icon">${ICONS.map}</span> Itinéraire Maps
      </a>
    </div>
  `
  );

  document.querySelector('#btn-qv-reserve')?.addEventListener('click', () => {
    openReservationModal(item, onSuccess);
  });
}

function openReservationModal(listing, onSuccess) {
  if (listing.details?.isDemo) {
    openModal(
      'Plat de démonstration (aperçu)',
      `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <div>
          <strong>Ceci est un exemple fictif</strong> pour montrer comment fonctionne la réservation sur Tout Près. Ne vous déplacez pas à cette adresse.
        </div>
      </div>
      <p style="font-size:14px; color:var(--ink-secondary); margin-top:0;">
        Dès que nos premiers maquis et restaurants partenaires publient leurs vrais plats du jour dans votre quartier, vous pourrez réserver votre portion ici en 10 secondes et recevoir votre code de retrait WhatsApp.
      </p>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <a href="#/marchand" class="btn btn-accent btn-lg btn-block" id="btn-demo-go-merchant">
          Vous tenez un maquis ou restaurant ? Publiez gratuitement (14j)
        </a>
        <button type="button" class="btn btn-secondary btn-block" id="btn-demo-close">Fermer</button>
      </div>
    `
    );
    document.querySelector('#btn-demo-go-merchant')?.addEventListener('click', closeModal);
    document.querySelector('#btn-demo-close')?.addEventListener('click', closeModal);
    return;
  }

  openModal(
    'Réserver votre portion',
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
      <div class="field">
        <label for="res-qty">Nombre de portions</label>
        <input id="res-qty" class="input" type="number" min="1" max="${listing.stock_total}" value="1" required />
      </div>

      <div class="field">
        <label for="res-time">Heure de passage prévue</label>
        <input id="res-time" class="input" type="text" value="12h45" required />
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
        <label for="res-note">Note au restaurateur (optionnel)</label>
        <input id="res-note" class="input" type="text" placeholder="Ex. Sur place ou à emporter, peu de piment..." />
      </div>

      <div class="form-full" style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px solid var(--border); gap:10px; flex-wrap:wrap;">
        <div>
          <span style="font-size:11.5px; color:var(--ink-muted); display:block;">À régler sur place au maquis</span>
          <strong id="res-total" style="font-size:18px; color:var(--ink);">${formatXof(listing.price_xof)}</strong>
        </div>
        <button type="submit" class="btn btn-accent btn-lg" id="btn-confirm-res">Confirmer la réservation</button>
      </div>
      <div class="form-full" style="font-size:11.5px; color:var(--ink-muted);">
        En réservant, vous acceptez nos <a href="#/cgu" style="text-decoration:underline;">CGU</a> et notre <a href="#/confidentialite" style="text-decoration:underline;">politique de confidentialité (Loi 2013-450 / ARTCI)</a>.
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
    submitBtn.textContent = 'Confirmation...';

    try {
      const payload = {
        listing_id: listing.id,
        quantity: Number(qtyInput.value || 1),
        selected_size: '',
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
        'Portion réservée !',
        `
        <p style="margin-top:0; color:var(--ink-secondary); font-size:14px;">
          Votre portion est mise de côté chez <strong>${escapeHtml(result.merchant_name)}</strong> (${escapeHtml(result.commune)}).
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
