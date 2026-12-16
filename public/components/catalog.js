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
} from '../app.js?v=3dfood4';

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

const FOOD_TABS = [
  { id: 'all', label: 'Tous' },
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

function stopCarouselTimer() {
  if (catalogState.carouselTimer) {
    clearInterval(catalogState.carouselTimer);
    catalogState.carouselTimer = null;
  }
}

function isDesktopFinePointer() {
  return Boolean(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
}

export async function renderCatalogView(root, meta) {
  stopCarouselTimer();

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
  const favCount = getFavorites().length;

  root.innerHTML = `
    <section class="hero-3d-stage">
      <div class="container">
        <div class="hero-3d-grid">
          <div>
            <div class="hero-kicker-dark">
              <span class="live-dot"></span>
              ${allAreDemo ? 'Aperçu Côte d’Ivoire' : 'En direct - Côte d’Ivoire'}
            </div>
            <h1>Tu as quel budget ? <em>Trouve où manger.</em></h1>
            <p class="hero-sub-dark">Choisis ton budget en F CFA, ta ville et ton plat.</p>

            <div class="budget-finder-box" id="hero-budget-finder">
              <div class="budget-finder-top">
                <span class="budget-finder-label">Budget repas</span>
                <span class="budget-amount-display" id="hero-budget-display">${
                  catalogState.maxPrice ? `≤ ${formatXof(catalogState.maxPrice)}` : 'Tous budgets'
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
                  placeholder="Budget (ex. 2000 F)"
                />
                <select id="hero-commune-select" class="budget-dark-select">
                  ${renderLocationOptions(meta, catalogState.commune, true, communeCounts)}
                </select>
              </div>

              <input
                id="filter-q"
                class="budget-dark-input"
                type="search"
                value="${escapeHtml(catalogState.q)}"
                placeholder="Plat recherché : foutou, garba, poisson braisé..."
                style="margin-bottom:8px;"
              />

              <input
                id="hero-budget-slider"
                class="budget-slider"
                type="range"
                min="500"
                max="6000"
                step="250"
                value="${Number(catalogState.maxPrice || 2000)}"
                aria-label="Budget maximum en F CFA"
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
                Voir où manger
              </button>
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
                  <div class="dish-3d-badge-float">${escapeHtml(dish.commune)}</div>
                  <div class="dish-3d-price-float">${formatXof(dish.price_xof)}</div>
                  <div class="dish-3d-info-float">
                    <strong>${escapeHtml(dish.title)}</strong>
                    <small>${escapeHtml(dish.merchant.business_name)}</small>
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
                        `<button type="button" class="s3d-dot ${idx === catalogState.carouselIdx ? 'active' : ''}" data-s3d-dot="${idx}" aria-label="Plat ${idx + 1}"></button>`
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
      </div>
    </section>

    ${
      allAreDemo
        ? `
      <div class="demo-strip">
        <div class="container demo-strip-inner">
          <span><strong>Mode aperçu :</strong> plats fictifs de démonstration.</span>
          <a href="#/marchand" style="font-weight:700; color:var(--accent); text-decoration:underline;">Restaurateur ? Publiez votre vrai menu (14j gratuits) →</a>
        </div>
      </div>
    `
        : ''
    }

    <div class="compact-tabs-bar">
      <div class="container compact-tabs-inner">
        <div class="vertical-tabs" role="tablist">
          ${FOOD_TABS.map(
            (t) => `
            <button type="button" class="cat-tab ${catalogState.subcategory === t.id ? 'active' : ''}" data-foodtab="${escapeHtml(t.id)}" role="tab">
              ${escapeHtml(t.label)}
              <span class="tab-count">${subCounts[t.id] ?? 0}</span>
            </button>
          `
          ).join('')}
        </div>

        <select id="filter-sort" class="search-inline-select" style="width:auto; font-size:12.5px; color:var(--ink-secondary);" aria-label="Trier les plats">
          <option value="featured" ${catalogState.sort === 'featured' ? 'selected' : ''}>Tri : Recommandés</option>
          <option value="price_asc" ${catalogState.sort === 'price_asc' ? 'selected' : ''}>Prix croissant</option>
          <option value="recent" ${catalogState.sort === 'recent' ? 'selected' : ''}>Récents</option>
        </select>
      </div>
    </div>

    <div class="commune-bar">
      <div class="container">
        <div class="commune-bar-inner" id="commune-strip">
          <button type="button" class="commune-btn ${catalogState.commune === 'all' ? 'active' : ''}" data-cstrip="all">
            Toutes <span class="c-cnt">(${catalogState.allDishes.length})</span>
          </button>
          ${activeZones
            .map(
              (c) => `
              <button type="button" class="commune-btn ${catalogState.commune === c ? 'active' : ''}" data-cstrip="${escapeHtml(c)}">
                ${escapeHtml(c)} <span class="c-cnt">(${communeCounts[c]})</span>
              </button>
            `
            )
            .join('')}
          <a href="#/marchand" class="commune-btn" style="color:var(--accent); font-weight:700;">
            + Ma ville
          </a>
        </div>
      </div>
    </div>

    <section class="container">
      <div class="results-header">
        <h2 id="results-title">Chargement...</h2>
        <div class="results-actions">
          <button type="button" class="btn ${catalogState.onlyFavorites ? 'btn-accent' : 'btn-secondary'} btn-sm" id="btn-toggle-favs">
            <span class="icon">${catalogState.onlyFavorites ? ICONS.heartFilled : ICONS.heart}</span>
            Favoris (<span id="fav-count-badge">${favCount}</span>)
          </button>
        </div>
      </div>
      <div id="listings-container" class="listings-grid"></div>
    </section>
  `;

  init3DShowcase(root, showcaseDishes, () => loadAndRenderListings(root));

  const qInput = root.querySelector('#filter-q');
  const heroBudgetInput = root.querySelector('#hero-budget-input');
  const heroBudgetSlider = root.querySelector('#hero-budget-slider');
  const heroCommuneSelect = root.querySelector('#hero-commune-select');
  const heroBudgetDisplay = root.querySelector('#hero-budget-display');
  const heroFindBtn = root.querySelector('#btn-hero-find-food');

  function syncControls({ triggerLoad = true } = {}) {
    const budgetVal = catalogState.maxPrice ? Number(catalogState.maxPrice) : 0;
    heroBudgetInput.value = catalogState.maxPrice;
    if (budgetVal >= 500 && budgetVal <= 6000) heroBudgetSlider.value = String(budgetVal);
    heroCommuneSelect.value = catalogState.commune;
    heroBudgetDisplay.textContent = budgetVal > 0 ? `≤ ${formatXof(budgetVal)}` : 'Tous budgets';

    const matchingCount = catalogState.allDishes.filter((d) => {
      const okBudget = !budgetVal || d.price_xof <= budgetVal;
      const okCity = catalogState.commune === 'all' || d.commune.toLowerCase() === catalogState.commune.toLowerCase();
      return okBudget && okCity;
    }).length;

    const cityTxt = catalogState.commune !== 'all' ? ` à ${catalogState.commune}` : '';
    heroFindBtn.textContent = budgetVal > 0
      ? `Voir ${matchingCount} plat(s)${cityTxt} (≤ ${budgetVal.toLocaleString('fr-FR')} F)`
      : `Voir ${matchingCount} plat(s)${cityTxt}`;

    root.querySelectorAll('[data-hbudget]').forEach((b) =>
      b.classList.toggle('active', b.dataset.hbudget === String(catalogState.maxPrice || ''))
    );
    root.querySelectorAll('[data-cstrip]').forEach((b) =>
      b.classList.toggle('active', b.dataset.cstrip === catalogState.commune)
    );

    if (triggerLoad) loadAndRenderListings(root);
  }

  let debounceTimer;
  qInput.addEventListener('input', () => {
    catalogState.q = qInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadAndRenderListings(root), 180);
  });

  heroBudgetInput.addEventListener('input', () => {
    catalogState.maxPrice = heroBudgetInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => syncControls({ triggerLoad: true }), 120);
  });

  heroBudgetSlider.addEventListener('input', () => {
    catalogState.maxPrice = heroBudgetSlider.value;
    syncControls({ triggerLoad: true });
  });

  heroCommuneSelect.addEventListener('change', () => {
    catalogState.commune = heroCommuneSelect.value;
    syncControls({ triggerLoad: true });
  });

  root.querySelectorAll('[data-hbudget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.maxPrice = btn.dataset.hbudget;
      syncControls({ triggerLoad: true });
    });
  });

  heroFindBtn.addEventListener('click', () => {
    loadAndRenderListings(root);
    root.querySelector('#results-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  root.querySelectorAll('[data-foodtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.subcategory = btn.dataset.foodtab;
      root.querySelectorAll('[data-foodtab]').forEach((b) => b.classList.toggle('active', b.dataset.foodtab === catalogState.subcategory));
      loadAndRenderListings(root);
    });
  });

  root.querySelectorAll('[data-cstrip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      catalogState.commune = btn.dataset.cstrip;
      syncControls({ triggerLoad: true });
    });
  });

  root.querySelector('#btn-toggle-favs').addEventListener('click', () => {
    catalogState.onlyFavorites = !catalogState.onlyFavorites;
    const btn = root.querySelector('#btn-toggle-favs');
    btn.className = `btn ${catalogState.onlyFavorites ? 'btn-accent' : 'btn-secondary'} btn-sm`;
    loadAndRenderListings(root);
  });

  root.querySelector('#filter-sort').addEventListener('change', (e) => {
    catalogState.sort = e.target.value;
    loadAndRenderListings(root);
  });

  syncControls({ triggerLoad: false });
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

  // Enable pointer 3D tilt strictly on desktop mouse devices (keeps mobile touch scroll 100% rock-solid)
  if (isDesktopFinePointer()) {
    wrap.addEventListener('mousemove', (e) => {
      const activeCard = wrap.querySelector('.dish-3d-card.pos-center');
      if (!activeCard) return;
      const rect = activeCard.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      activeCard.classList.add('tilting');
      activeCard.style.setProperty('--rx', `${((0.5 - py) * 14).toFixed(2)}deg`);
      activeCard.style.setProperty('--ry', `${((px - 0.5) * 18).toFixed(2)}deg`);
      activeCard.style.setProperty('--gx', `${Math.round(px * 100)}%`);
      activeCard.style.setProperty('--gy', `${Math.round(py * 100)}%`);
    });

    wrap.addEventListener('mouseleave', () => {
      const activeCard = wrap.querySelector('.dish-3d-card.pos-center');
      if (!activeCard) return;
      activeCard.classList.remove('tilting');
      activeCard.style.setProperty('--rx', '0deg');
      activeCard.style.setProperty('--ry', '0deg');
    });
  }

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

  let paused = false;
  wrap.addEventListener('mouseenter', () => { paused = true; });
  wrap.addEventListener('mouseleave', () => { paused = false; });

  if (total > 1) {
    catalogState.carouselTimer = setInterval(() => {
      if (!document.body.contains(wrap)) {
        stopCarouselTimer();
        return;
      }
      if (!paused) step(1);
    }, 4500);
  }
}

function attachCard3DTilt(container) {
  if (!isDesktopFinePointer()) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  container.querySelectorAll('.card-tilt').forEach((card) => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      card.style.transform = `perspective(900px) rotateX(${((0.5 - y) * 6).toFixed(2)}deg) rotateY(${((x - 0.5) * 7).toFixed(2)}deg) translateY(-2px)`;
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
      ? `${items.length} favori(s)`
      : `${items.length} plat(s)${catalogState.commune !== 'all' ? ` - ${catalogState.commune}` : ''}`;

    if (items.length === 0) {
      container.className = '';
      container.innerHTML = `
        <div class="empty-state">
          <h3 style="margin-top:0; color:var(--ink);">Aucun plat pour ces critères</h3>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-reset-filters">Tout afficher</button>
        </div>
      `;
      container.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
        catalogState.q = '';
        catalogState.commune = 'all';
        catalogState.maxPrice = '';
        catalogState.subcategory = 'all';
        catalogState.onlyFavorites = false;
        renderCatalogView(root, null);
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
        showToast(res.added ? 'Ajouté aux favoris' : 'Retiré des favoris', 'info');
        if (catalogState.onlyFavorites && !res.added) loadAndRenderListings(root);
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
  const isDemo = item.details?.isDemo;
  const subLabel = SUBCATEGORY_LABELS[item.subcategory] || 'Maquis';
  const delay = Math.min(index * 40, 220);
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
              ? `<span class="fresh-tag" style="background:rgba(178,115,11,0.92);">Aperçu démo</span>`
              : `<span class="fresh-tag">
                  <span class="live-dot" style="width:6px;height:6px;box-shadow:none;"></span>
                  ${escapeHtml(freshLabel)}
                </span>`
          }
          <button type="button" class="fav-btn ${isFav ? 'active' : ''}" data-fav-id="${item.id}" aria-label="Favori">
            ${isFav ? ICONS.heartFilled : ICONS.heart}
          </button>
        </div>
        <div class="card-overlay-bottom">
          <span class="overlay-chip overlay-pro">${escapeHtml(subLabel)}</span>
        </div>
      </div>

      <div class="card-body">
        <div class="card-head">
          <h3 class="card-title" data-quickview-id="${item.id}">${escapeHtml(item.title)}</h3>
          <span class="price-tag">${formatXof(item.price_xof)}</span>
        </div>

        ${
          remainingCash !== null && remainingCash >= 0
            ? `<div><span class="budget-savings-tag">${
                remainingCash === 0 ? 'Pile dans ton budget' : `Reste ${formatXof(remainingCash)}`
              }</span></div>`
            : ''
        }

        <div class="card-meta">
          <div class="card-meta-row">
            <strong>${escapeHtml(item.merchant.business_name)}</strong>
            <span class="stock-text">${item.stock_total} portion(s)</span>
          </div>
          <div class="meta-line">
            <span class="icon">${ICONS.pin}</span>
            <span>${escapeHtml(item.commune)} • Jusqu’à ${escapeHtml(item.pickup_until)}</span>
          </div>
        </div>

        <div class="card-footer">
          <button type="button" class="btn ${isDemo ? 'btn-secondary' : 'btn-primary'}" style="flex:1;" data-reserve-id="${item.id}">
            ${isDemo ? 'Voir l’aperçu' : 'Réserver'}
          </button>
          <a
            href="https://wa.me/?text=${encodeURIComponent(
              `${item.title} à ${formatXof(item.price_xof)} (${item.commune} - ${item.merchant.business_name}) : ${window.location.origin}`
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
  const isDemo = item.details?.isDemo;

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

    <p style="font-size:13.5px; color:var(--ink-secondary); margin:0 0 14px;">${escapeHtml(item.description || '')}</p>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; padding:10px 12px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:6px; margin-bottom:14px; font-size:12.5px;">
      <div><span style="color:var(--ink-muted); display:block; font-size:10.5px; text-transform:uppercase; font-weight:700;">Stock</span><strong>${item.stock_total} portion(s)</strong></div>
      <div><span style="color:var(--ink-muted); display:block; font-size:10.5px; text-transform:uppercase; font-weight:700;">Service</span><strong>Jusqu’à ${escapeHtml(item.pickup_until)}</strong></div>
      ${item.details?.included ? `<div style="grid-column:1/-1;"><span style="color:var(--ink-muted); display:block; font-size:10.5px; text-transform:uppercase; font-weight:700;">Inclus</span><strong>${escapeHtml(item.details.included)}</strong></div>` : ''}
    </div>

    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button type="button" class="btn btn-accent btn-lg" style="flex:1;" id="btn-qv-reserve">
        ${isDemo ? 'Aperçu démo' : 'Réserver ma portion'}
      </button>
      <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary">
        <span class="icon">${ICONS.map}</span> Maps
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
      'Plat de démonstration',
      `
      <div class="banner banner-warning" style="margin-bottom:14px;">
        <div><strong>Exemple fictif.</strong> Ne vous déplacez pas à cette adresse.</div>
      </div>
      <p style="font-size:13.5px; color:var(--ink-secondary); margin-top:0;">
        Les réservations réelles s’activent dès qu’un vrai maquis ou restaurant publie son menu dans votre ville.
      </p>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <a href="#/marchand" class="btn btn-accent btn-lg btn-block" id="btn-demo-go-merchant">
          Inscrire mon maquis (14j gratuits)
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
    <div style="display:flex; gap:12px; align-items:center; padding:10px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:6px; margin-bottom:14px;">
      <img src="${escapeHtml(listing.image_url)}" alt="" style="width:60px; height:48px; border-radius:4px; object-fit:cover;" />
      <div>
        <div style="font-weight:700; font-size:14px;">${escapeHtml(listing.title)}</div>
        <div style="font-size:12px; color:var(--ink-muted);">${escapeHtml(listing.merchant.business_name)} • ${escapeHtml(listing.commune)}</div>
        <div style="font-weight:800; color:var(--accent); font-size:14px;">${formatXof(listing.price_xof)}</div>
      </div>
    </div>

    <form id="reservation-form" class="form-grid">
      <div class="field">
        <label for="res-qty">Portions</label>
        <input id="res-qty" class="input" type="number" min="1" max="${listing.stock_total}" value="1" required />
      </div>

      <div class="field">
        <label for="res-time">Heure de passage</label>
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
        <label for="res-note">Note (optionnel)</label>
        <input id="res-note" class="input" type="text" placeholder="Sur place / à emporter, peu de piment..." />
      </div>

      <div class="form-full" style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px solid var(--border); gap:10px; flex-wrap:wrap;">
        <div>
          <span style="font-size:11px; color:var(--ink-muted); display:block;">Paiement sur place</span>
          <strong id="res-total" style="font-size:17px; color:var(--ink);">${formatXof(listing.price_xof)}</strong>
        </div>
        <button type="submit" class="btn btn-accent btn-lg" id="btn-confirm-res">Confirmer</button>
      </div>
      <div class="form-full" style="font-size:11px; color:var(--ink-muted);">
        En réservant, vous acceptez nos <a href="#/cgu" style="text-decoration:underline;">CGU</a> et notre <a href="#/confidentialite" style="text-decoration:underline;">confidentialité (ARTCI)</a>.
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
        <div class="pickup-code-box">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:var(--forest);">Code de retrait</span>
          <strong>${escapeHtml(result.reservation.pickup_code)}</strong>
          <span style="font-size:13px; color:var(--ink-secondary);">${formatXof(result.reservation.total_xof)} à régler sur place</span>
        </div>

        <div style="font-size:13px; background:var(--bg-subtle); border:1px solid var(--border); padding:10px 12px; border-radius:6px; margin-bottom:14px;">
          <strong>${escapeHtml(result.merchant_name)}</strong> (${escapeHtml(result.commune)})<br/>
          Passage : <strong>${escapeHtml(result.reservation.pickup_time)}</strong>
        </div>

        <div style="display:flex; flex-direction:column; gap:8px;">
          <a href="${escapeHtml(result.whatsapp_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-lg btn-block">
            Confirmer sur WhatsApp
          </a>
          <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-block">
            Itinéraire Google Maps
          </a>
          <button type="button" class="btn btn-ghost btn-block" id="btn-done-res">Fermer</button>
        </div>
      `
      );
      document.querySelector('#btn-done-res')?.addEventListener('click', closeModal);
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirmer';
    }
  });
}
