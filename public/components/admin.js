import { api, escapeHtml, formatDate, formatXof, refreshAuthAndRoute, showToast, statusBadgeHtml } from '../app.js';

export async function renderAdminView(root, state) {
  if (!state.user || state.user.role !== 'admin') {
    root.innerHTML = `
      <div class="container section-page" style="max-width:520px;">
        <div class="panel">
          <h2>Tableau de bord Fondateur (Admin)</h2>
          <p style="color:var(--text-muted); font-size:14px;">
            Connectez-vous en tant qu’administrateur pour suivre le MRR en F CFA, les paiements Mobile Money et envoyer les relances WhatsApp de renouvellement.
          </p>
          <form id="admin-login-form" style="display:flex; flex-direction:column; gap:12px;">
            <div class="field">
              <label for="adm-email">Email admin</label>
              <input id="adm-email" class="input" type="email" placeholder="admin@toutpres.ci" autocomplete="username" required />
            </div>
            <div class="field">
              <label for="adm-pass">Mot de passe</label>
              <input id="adm-pass" class="input" type="password" placeholder="••••••••" autocomplete="current-password" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Accéder au cockpit SaaS</button>
          </form>
        </div>
      </div>
    `;

    root.querySelector('#admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: {
            email: root.querySelector('#adm-email').value,
            password: root.querySelector('#adm-pass').value,
          },
        });
        showToast('Connecté au cockpit Admin !', 'success');
        await refreshAuthAndRoute('#/admin');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    return;
  }

  root.innerHTML = `<div class="container section-page"><div class="panel">Chargement des indicateurs SaaS…</div></div>`;

  try {
    const data = await api('/api/admin/overview');
    const { kpis, operator_breakdown, renewal_queue, merchants, payments } = data;
    const pendingPayments = payments.filter((p) => p.status === 'pending');

    root.innerHTML = `
      <div class="container section-page">
        <div class="page-header">
          <div>
            <h1>Cockpit SaaS — Tout Près Abidjan</h1>
            <p>Suivi des abonnements Mobile Money, du MRR en F CFA et des relances WhatsApp commerçants.</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-danger btn-sm" id="btn-purge-demo">Supprimer les fiches démo</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-refresh-admin">Actualiser</button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">MRR Actif</div>
            <div class="kpi-value" style="color:var(--lagoon);">${formatXof(kpis.mrr_xof)}</div>
            <div class="kpi-sub">${kpis.active} abonné(s) payant(s) actif(s)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Encaissé Mobile Money</div>
            <div class="kpi-value" style="color:var(--primary);">${formatXof(kpis.total_collected_xof)}</div>
            <div class="kpi-sub">${payments.filter((p) => p.status === 'paid').length} paiement(s) vérifié(s)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Commerçants</div>
            <div class="kpi-value">${kpis.merchants_total}</div>
            <div class="kpi-sub">${kpis.trial} essai • ${kpis.past_due} grâce • ${kpis.suspended} suspendu</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Volume ventes commerçants</div>
            <div class="kpi-value">${formatXof(kpis.gmv_xof)}</div>
            <div class="kpi-sub">${kpis.reservations_picked_up} / ${kpis.reservations_total} retraits confirmés</div>
          </div>
        </div>

        ${
          pendingPayments.length > 0
            ? `
          <div class="panel" style="border:2px solid var(--primary); background:#FFFBF7;">
            <h3 style="color:var(--primary);">🔔 Paiements Wave / Orange Money en attente de ta validation (07 78 63 98 67)</h3>
            <p style="font-size:13.5px; color:var(--text-muted); margin-top:-6px;">
              Vérifie le SMS / notification Wave sur ton téléphone <strong>07 78 63 98 67</strong> puis clique sur « Valider » pour activer l’abonnement instantanément.
            </p>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Commerçant</th>
                    <th>Opérateur & Numéro</th>
                    <th>Référence transfert</th>
                    <th>Montant</th>
                    <th>Décision</th>
                  </tr>
                </thead>
                <tbody>
                  ${pendingPayments
                    .map((p) => {
                      let meta = {};
                      try {
                        meta = typeof p.metadata_json === 'string' ? JSON.parse(p.metadata_json || '{}') : (p.metadata_json || {});
                      } catch {}
                      return `
                      <tr>
                        <td><strong>${escapeHtml(p.business_name)}</strong><br/><small style="color:var(--text-muted);">${escapeHtml(p.commune)} • ${escapeHtml(p.plan_code)}</small></td>
                        <td><strong>${escapeHtml(p.operator)}</strong><br/><small>${escapeHtml(p.phone_number)}</small></td>
                        <td><code>${escapeHtml(meta.transfer_ref || p.provider_tx_id || p.external_ref)}</code></td>
                        <td><strong style="color:var(--primary);">${formatXof(p.amount_xof)}</strong></td>
                        <td>
                          <div style="display:flex; gap:6px; flex-wrap:wrap;">
                            <button type="button" class="btn btn-lagoon btn-sm" data-verify-pay="${p.id}" data-decision="approve">✓ Valider & Activer</button>
                            <button type="button" class="btn btn-danger btn-sm" data-verify-pay="${p.id}" data-decision="reject">✕ Refuser</button>
                          </div>
                        </td>
                      </tr>
                    `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        `
            : ''
        }

        <div class="panel">
          <h3>Répartition des encaissements par opérateur Mobile Money</h3>
          <div class="kpi-grid" style="margin-bottom:0;">
            ${
              operator_breakdown.length === 0
                ? '<p style="color:var(--text-muted);">Aucun encaissement pour le moment.</p>'
                : operator_breakdown
                    .map(
                      (row) => `
                  <div class="kpi-card" style="background:var(--surface-alt);">
                    <div class="kpi-label">${escapeHtml(row.operator.replace('_', ' '))}</div>
                    <div class="kpi-value" style="font-size:20px;">${formatXof(row.total_xof)}</div>
                    <div class="kpi-sub">${row.count} transaction(s)</div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="panel">
          <h3>Relances WhatsApp prioritaires (expiration ≤ 5 jours ou période de grâce)</h3>
          ${
            renewal_queue.length === 0
              ? '<p style="color:var(--text-muted);">Tous les commerçants sont à jour.</p>'
              : `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Commerçant</th>
                    <th>Statut</th>
                    <th>Échéance</th>
                    <th>Relance WhatsApp 1-clic</th>
                  </tr>
                </thead>
                <tbody>
                  ${renewal_queue
                    .map(
                      (m) => `
                    <tr>
                      <td><strong>${escapeHtml(m.business_name)}</strong><br/><small style="color:var(--text-muted);">${escapeHtml(m.commune)} • ${escapeHtml(m.whatsapp_phone)}</small></td>
                      <td>${statusBadgeHtml(m.subscription.status)}</td>
                      <td>${formatDate(m.subscription.current_period_end)} (${m.subscription.days_remaining}j)</td>
                      <td>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                          <a href="${escapeHtml(m.subscription.whatsapp_reminder_url)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
                            Envoyer rappel WhatsApp
                          </a>
                          <a href="#/renouveler/${escapeHtml(m.subscription.renewal_token)}" class="btn btn-secondary btn-sm">
                            Tester lien paiement
                          </a>
                        </div>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          }
        </div>

        <div class="panel">
          <h3>Tous les commerçants & pilotage abonnements</h3>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Commerce</th>
                  <th>Forfait</th>
                  <th>Statut</th>
                  <th>Offres / Retraits</th>
                  <th>Actions admin</th>
                </tr>
              </thead>
              <tbody>
                ${merchants
                  .map(
                    (m) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(m.business_name)}</strong>
                      <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(m.commune)} • ${escapeHtml(m.email)}</div>
                    </td>
                    <td>${escapeHtml(m.subscription.plan.name)}<br/><small style="color:var(--text-muted);">Fin : ${formatDate(m.subscription.current_period_end)}</small></td>
                    <td>${statusBadgeHtml(m.subscription.status)}</td>
                    <td>${m.active_listings} offre(s) • ${m.confirmed_pickups} retrait(s)</td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-lagoon btn-sm" data-adm-id="${m.id}" data-adm-act="manual_payment">+30j Wave manuel</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-adm-id="${m.id}" data-adm-act="simulate_past_due">Simuler échéance</button>
                        <button type="button" class="btn btn-danger btn-sm" data-adm-id="${m.id}" data-adm-act="suspend">Suspendre</button>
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

        <div class="panel">
          <h3>Journal des paiements Mobile Money</h3>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Facture / Réf</th>
                  <th>Commerçant</th>
                  <th>Opérateur</th>
                  <th>Montant</th>
                  <th>Statut</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                ${payments
                  .map(
                    (p) => `
                  <tr>
                    <td><strong>${escapeHtml(p.invoice_number)}</strong><br/><small style="color:var(--text-muted);">${escapeHtml(p.external_ref)}</small></td>
                    <td>${escapeHtml(p.business_name)} (${escapeHtml(p.commune)})</td>
                    <td>${escapeHtml(p.operator)}</td>
                    <td><strong>${formatXof(p.amount_xof)}</strong></td>
                    <td>${statusBadgeHtml(p.status)} ${p.webhook_verified ? '🔒' : ''}</td>
                    <td>${formatDate(p.paid_at || p.created_at)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#btn-refresh-admin')?.addEventListener('click', () => renderAdminView(root, state));

    root.querySelector('#btn-purge-demo')?.addEventListener('click', async () => {
      if (!window.confirm('Supprimer définitivement toutes les offres d’exemple (badgées "Exemple") ? Vos vrais commerçants et offres réelles ne seront pas touchés.')) {
        return;
      }
      try {
        const res = await api('/api/admin/demo-listings', { method: 'DELETE' });
        showToast(`${res.deleted} fiche(s) d’exemple supprimée(s) !`, 'success');
        renderAdminView(root, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    root.querySelectorAll('[data-verify-pay]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/payments/${btn.dataset.verifyPay}/verify`, {
            method: 'POST',
            body: { decision: btn.dataset.decision },
          });
          showToast(
            btn.dataset.decision === 'approve'
              ? 'Paiement validé ! Abonnement activé et MRR mis à jour.'
              : 'Paiement refusé.',
            btn.dataset.decision === 'approve' ? 'success' : 'error'
          );
          renderAdminView(root, state);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('[data-adm-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/merchants/${btn.dataset.admId}/subscription`, {
            method: 'POST',
            body: {
              action: btn.dataset.admAct,
              plan_code: 'starter_monthly',
              operator: 'wave',
            },
          });
          showToast('Abonnement mis à jour par l’admin.', 'success');
          renderAdminView(root, state);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}
