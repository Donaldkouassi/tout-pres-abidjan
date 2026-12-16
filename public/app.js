import { renderCatalogView } from './components/catalog.js?v=3dfood2';
import { renderMerchantView } from './components/merchant.js?v=3dfood2';
import { renderBillingView, renderPublicRenewalView } from './components/billing.js?v=3dfood2';
import { renderAdminView } from './components/admin.js?v=3dfood2';
import { renderLegalView } from './components/legal.js?v=3dfood2';

const FAV_STORAGE_KEY = 'toutpres_abidjan_favorites_v1';

const appState = {
  meta: null,
  user: null,
  subscription: null,
};

export const ICONS = {
  pin: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/></svg>`,
  clock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>`,
  heart: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20.5 4.8 13.6a4.7 4.7 0 0 1 6.7-6.6L12 7.6l.5-.6a4.7 4.7 0 0 1 6.7 6.6L12 20.5Z"/></svg>`,
  heartFilled: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.5 4.8 13.6a4.7 4.7 0 0 1 6.7-6.6L12 7.6l.5-.6a4.7 4.7 0 0 1 6.7 6.6L12 20.5Z"/></svg>`,
  share: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.3 10.9 15.7 6.1M8.3 13.1l7.4 4.8"/></svg>`,
  dish: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 15h18"/><path d="M5 15a7 7 0 0 1 14 0"/><path d="M12 6v2M2 18h20"/></svg>`,
  shoe: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 16v-5l4-2 3 3h5l5 2v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`,
  map: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6Z"/><path d="M9 4v14M15 6v14"/></svg>`,
};

export function getFavorites() {
  try {
    const arr = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr.map(Number) : [];
  } catch {
    return [];
  }
}

export function toggleFavorite(listingId) {
  const id = Number(listingId);
  const favs = new Set(getFavorites());
  let added = false;
  if (favs.has(id)) {
    favs.delete(id);
  } else {
    favs.add(id);
    added = true;
  }
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...favs]));
  } catch {}
  return { added, count: favs.size };
}

export async function api(url, { method = 'GET', body } = {}) {
  const opts = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erreur réseau (${res.status})`);
  }
  return data;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function formatXof(amount) {
  return `${Number(amount || 0).toLocaleString('fr-FR')} F CFA`;
}

export function renderLocationOptions(meta, selectedValue = '', includeAll = false, activeCounts = null) {
  const abidjan = meta?.abidjanCommunes || meta?.communes || [];
  const interior = meta?.interiorCities || [];
  let html = '';

  // When activeCounts is passed (public storefront), prioritize active zones and clearly mark upcoming ones
  if (activeCounts && typeof activeCounts === 'object') {
    const activeNames = Object.keys(activeCounts).sort((a, b) => (activeCounts[b] || 0) - (activeCounts[a] || 0));
    if (includeAll) {
      html += `<option value="all" ${selectedValue === 'all' || !selectedValue ? 'selected' : ''}>Toutes les zones actives</option>`;
    }
    if (activeNames.length > 0) {
      html += `<optgroup label="Zones actives maintenant">`;
      html += activeNames
        .map(
          (c) =>
            `<option value="${escapeHtml(c)}" ${selectedValue === c ? 'selected' : ''}>${escapeHtml(c)} (${activeCounts[c]})</option>`
        )
        .join('');
      html += `</optgroup>`;
    }
    const upcoming = [...abidjan, ...interior].filter((c) => !activeCounts[c]);
    if (upcoming.length > 0) {
      html += `<optgroup label="Bientôt disponibles (restaurateurs bienvenus)">`;
      html += upcoming
        .map((c) => `<option value="${escapeHtml(c)}" disabled>${escapeHtml(c)} (bientôt)</option>`)
        .join('');
      html += `</optgroup>`;
    }
    return html;
  }

  if (includeAll) {
    html += `<option value="all" ${selectedValue === 'all' || !selectedValue ? 'selected' : ''}>Toute la Côte d’Ivoire</option>`;
  }
  if (abidjan.length > 0) {
    html += `<optgroup label="Abidjan (Communes)">`;
    html += abidjan
      .map((c) => `<option value="${escapeHtml(c)}" ${selectedValue === c ? 'selected' : ''}>${escapeHtml(c)}</option>`)
      .join('');
    html += `</optgroup>`;
  }
  if (interior.length > 0) {
    html += `<optgroup label="Villes de l’intérieur (Côte d’Ivoire)">`;
    html += interior
      .map((c) => `<option value="${escapeHtml(c)}" ${selectedValue === c ? 'selected' : ''}>${escapeHtml(c)}</option>`)
      .join('');
    html += `</optgroup>`;
  }
  return html;
}

export function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatRelativeTime(iso) {
  if (!iso) return 'aujourd’hui';
  const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const hours = Math.round(diffMin / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} j`;
}

export function statusBadgeHtml(status) {
  const map = {
    active: ['badge-soft-green', 'Actif'],
    paid: ['badge-soft-green', 'Payé'],
    picked_up: ['badge-soft-green', 'Retiré / Vendu'],
    trial: ['badge-soft-orange', 'Essai gratuit'],
    reserved: ['badge-soft-orange', 'Réservé'],
    pending: ['badge-soft-gold', 'En attente'],
    past_due: ['badge-soft-gold', 'Période de grâce'],
    suspended: ['badge-soft-red', 'Suspendu'],
    failed: ['badge-soft-red', 'Échoué'],
    canceled: ['badge-soft-red', 'Annulé'],
  };
  const [cls, label] = map[status] || ['badge-soft-gold', status || '-'];
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

export function showToast(message, type = 'info') {
  const root = document.querySelector('#toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

export function openModal(title, bodyHtml) {
  const modalRoot = document.querySelector('#modal-root');
  modalRoot.innerHTML = `
    <div class="modal-box">
      <div class="modal-header">
        <h3>${escapeHtml(title)}</h3>
        <button type="button" class="modal-close" id="modal-close-btn" aria-label="Fermer">&times;</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;
  modalRoot.classList.remove('hidden');
  modalRoot.querySelector('#modal-close-btn')?.addEventListener('click', closeModal);
  modalRoot.onclick = (e) => {
    if (e.target === modalRoot) closeModal();
  };
}

export function closeModal() {
  const modalRoot = document.querySelector('#modal-root');
  modalRoot.classList.add('hidden');
  modalRoot.innerHTML = '';
}

function renderAuthPill() {
  const slot = document.querySelector('#auth-pill');
  if (!slot) return;
  if (!appState.user) {
    slot.innerHTML = `<a href="#/marchand" class="btn btn-primary btn-sm">Espace Pro</a>`;
    return;
  }
  const label = appState.user.role === 'admin' ? 'Admin' : appState.user.business_name;
  slot.innerHTML = `
    <span class="user-chip">
      <span>${escapeHtml(label)}</span>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-logout" style="padding:3px 8px; border:none;">Quitter</button>
    </span>
  `;
  slot.querySelector('#btn-logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    showToast('Déconnecté.', 'info');
    await refreshAuthAndRoute('#/');
  });
}

function openLookupModal() {
  openModal(
    'Suivre ma réservation',
    `
    <form id="lookup-form" style="display:flex; gap:8px; margin-bottom:16px;">
      <input id="lookup-input" class="input" type="text" placeholder="Ex. TP-4821" required />
      <button type="submit" class="btn btn-primary">Vérifier</button>
    </form>
    <div id="lookup-result" style="font-size:13.5px; color:var(--ink-muted);">
      Entrez le code de retrait reçu après votre réservation (ex. <strong>TP-4821</strong>).
    </div>
  `
  );

  document.querySelector('#lookup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.querySelector('#lookup-input').value.trim();
    const out = document.querySelector('#lookup-result');
    try {
      const { reservation: r } = await api(`/api/reservations/lookup?code=${encodeURIComponent(code)}`);
      out.innerHTML = `
        <div style="background:var(--bg-subtle); border:1px solid var(--border); padding:14px; border-radius:6px; color:var(--ink);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <strong style="font-size:16px;">${escapeHtml(r.pickup_code)}</strong>
            ${statusBadgeHtml(r.status)}
          </div>
          <div><strong>${escapeHtml(r.listing_title)}</strong></div>
          <div style="font-size:13px; color:var(--ink-muted); margin-top:4px;">
            ${escapeHtml(r.business_name)} (${escapeHtml(r.commune)}${r.landmark ? ` - ${escapeHtml(r.landmark)}` : ''})<br/>
            Quantité : ${r.quantity}${r.selected_size ? ` • Pointure ${escapeHtml(r.selected_size)}` : ''} • Total : <strong>${formatXof(r.total_xof)}</strong><br/>
            Passage prévu : ${escapeHtml(r.pickup_time)}
          </div>
        </div>
      `;
    } catch (err) {
      out.innerHTML = `<div style="color:var(--danger); font-weight:600;">${escapeHtml(err.message)}</div>`;
    }
  });
}

async function loadInitialState() {
  const [meta, auth] = await Promise.all([api('/api/meta'), api('/api/auth/me')]);
  appState.meta = meta;
  appState.user = auth.user;
  appState.subscription = auth.subscription || null;
  renderAuthPill();
}

export async function refreshAuthAndRoute(targetHash = null) {
  await loadInitialState();
  if (targetHash) {
    window.location.hash = targetHash;
  }
  await router();
}

async function router() {
  const main = document.querySelector('#main-content');
  const rawHash = window.location.hash || '#/';
  const cleanHash = rawHash.split('?')[0];

  let activeRoute = 'catalog';
  if (cleanHash.startsWith('#/marchand')) activeRoute = 'merchant';
  else if (cleanHash.startsWith('#/abonnement')) activeRoute = 'billing';
  else if (cleanHash.startsWith('#/admin')) activeRoute = 'admin';
  else if (cleanHash.startsWith('#/renouveler/')) activeRoute = 'billing';

  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === activeRoute);
  });

  if (cleanHash.startsWith('#/confidentialite')) {
    renderLegalView(main, 'confidentialite');
    return;
  }
  if (cleanHash.startsWith('#/cgu')) {
    renderLegalView(main, 'cgu');
    return;
  }
  if (cleanHash.startsWith('#/mentions-legales')) {
    renderLegalView(main, 'mentions');
    return;
  }

  if (cleanHash.startsWith('#/renouveler/')) {
    const token = cleanHash.slice('#/renouveler/'.length).trim();
    await renderPublicRenewalView(main, token);
    return;
  }

  if (activeRoute === 'merchant') {
    await renderMerchantView(main, appState);
  } else if (activeRoute === 'billing') {
    await renderBillingView(main, appState);
  } else if (activeRoute === 'admin') {
    await renderAdminView(main, appState);
  } else {
    await renderCatalogView(main, appState.meta);
  }
}

document.querySelector('#btn-lookup-code')?.addEventListener('click', openLookupModal);
window.addEventListener('hashchange', router);

loadInitialState().then(router).catch((err) => {
  showToast(`Erreur d’initialisation : ${err.message}`, 'error');
});
