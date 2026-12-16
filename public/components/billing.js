import {
  api,
  closeModal,
  escapeHtml,
  formatDate,
  formatXof,
  openModal,
  refreshAuthAndRoute,
  showToast,
  statusBadgeHtml,
} from '../app.js?v=3dfood4';

export async function renderBillingView(root, state) {
  const paidPlans = (state.meta?.plans || []).filter((p) => p.priceXof > 0);
  const operators = state.meta?.operators || [];
  const isMerchant = state.user?.role === 'merchant';

  let dashboard = null;
  if (isMerchant) {
    try {
      dashboard = await api('/api/merchant/dashboard');
    } catch {
      dashboard = null;
    }
  }

  const sub = dashboard?.subscription || state.subscription;
  const payments = dashboard?.payments || [];

  root.innerHTML = `
    <div class="container section-page">
      <div class="page-header">
        <div>
          <h1>Abonnements Restaurateurs Mobile Money</h1>
          <p>Tarifs transparents en F CFA pour les maquis et restaurants. Paiement direct Wave, Orange Money, MTN MoMo et Moov Money - sans carte bancaire.</p>
        </div>
        <span class="badge badge-soft-green">
          ${
            state.meta?.paymentMode === 'direct'
              ? `Paiement Direct : Wave / Orange (${escapeHtml(state.meta?.directPayment?.waveNumber || '07 78 63 98 67')})`
              : state.meta?.paymentMode === 'sandbox'
              ? 'Mode : Sandbox (test instantané)'
              : `Mode : ${escapeHtml(state.meta?.paymentMode || 'live')}`
          }
        </span>
      </div>

      ${
        isMerchant && sub
          ? `
        <div class="panel">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap;">
            <div>
              <div style="display:flex; align-items:center; gap:10px; margin-bottom:6px;">
                <h2 style="margin:0;">${escapeHtml(state.user.business_name)}</h2>
                ${statusBadgeHtml(sub.status)}
              </div>
              <div style="color:var(--text-muted); font-size:14px;">
                Forfait actuel : <strong>${escapeHtml(sub.plan.name)}</strong>
                • Échéance : <strong>${formatDate(sub.current_period_end)}</strong>
                (${sub.days_remaining >= 0 ? `${sub.days_remaining} jour(s) restants` : `expiré depuis ${Math.abs(sub.days_remaining)} jour(s)`})
              </div>
              ${
                sub.status === 'past_due'
                  ? `<div style="color:var(--danger); font-weight:700; font-size:13.5px; margin-top:4px;">
                      Période de grâce active (${sub.grace_days_remaining} jour(s) avant suspension automatique).
                     </div>`
                  : ''
              }
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-renewal">
                Copier lien renouvellement 1-clic
              </button>
              <a href="#/renouveler/${escapeHtml(sub.renewal_token)}" class="btn btn-ghost btn-sm">
                Ouvrir page renouvellement
              </a>
            </div>
          </div>
        </div>
      `
          : `
        <div class="banner banner-success">
          <div>
            <strong>14 jours d’essai gratuit pour chaque maquis ou restaurant en Côte d’Ivoire.</strong>
            Créez votre espace restaurateur pour publier vos plats du jour, puis renouvelez en Mobile Money quand vous le souhaitez.
          </div>
          <a href="#/marchand" class="btn btn-lagoon btn-sm">Créer / Ouvrir mon espace</a>
        </div>
      `
      }

      <div class="plans-grid">
        ${paidPlans
          .map(
            (plan) => `
          <div class="plan-card ${plan.code === 'pro_quarterly' ? 'recommended' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong>${escapeHtml(plan.name)}</strong>
              <span class="badge ${plan.featured ? 'badge-soft-orange' : 'badge-soft-green'}">${escapeHtml(plan.badge)}</span>
            </div>
            <div class="plan-price">
              ${formatXof(plan.priceXof)}
              <small>/ ${plan.durationDays} jours</small>
            </div>
            <p style="margin:0; font-size:13.5px; color:var(--text-muted);">${escapeHtml(plan.description)}</p>
            <ul class="plan-features">
              ${plan.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
            </ul>
            <div style="margin-top:auto; padding-top:10px;">
              ${
                isMerchant
                  ? `<button type="button" class="btn ${plan.code === 'pro_quarterly' ? 'btn-primary' : 'btn-secondary'} btn-block" data-choose-plan="${escapeHtml(plan.code)}">
                      Payer en Mobile Money
                    </button>`
                  : `<a href="#/marchand" class="btn ${plan.code === 'pro_quarterly' ? 'btn-primary' : 'btn-secondary'} btn-block">
                      Commencer l’essai gratuit
                    </a>`
              }
            </div>
          </div>
        `
          )
          .join('')}
      </div>

      <div class="panel">
        <h3>Opérateurs Mobile Money supportés en Côte d’Ivoire</h3>
        <div class="operator-grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));">
          ${operators
            .map(
              (op) => `
            <div class="operator-option" style="cursor:default;">
              <span class="op-dot" style="background:${escapeHtml(op.color)};">${escapeHtml(op.name.slice(0, 2).toUpperCase())}</span>
              <div>
                <div style="font-weight:800; font-size:14px;">${escapeHtml(op.name)}</div>
                <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(op.feeNote)}</div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      ${
        isMerchant
          ? `
        <div class="panel">
          <h3>Historique de vos factures Mobile Money</h3>
          ${
            payments.length === 0
              ? '<p style="color:var(--text-muted);">Aucun paiement enregistré pour le moment.</p>'
              : `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Facture</th>
                    <th>Forfait</th>
                    <th>Opérateur</th>
                    <th>Numéro</th>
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
                      <td>${escapeHtml(p.plan_code)}</td>
                      <td>${escapeHtml(p.operator)}</td>
                      <td>${escapeHtml(p.phone_number)}</td>
                      <td><strong>${formatXof(p.amount_xof)}</strong></td>
                      <td>${statusBadgeHtml(p.status)} ${p.webhook_verified ? '<span title="Vérifié" style="color:var(--forest); font-size:11px; font-weight:700;">VERIFIE</span>' : ''}</td>
                      <td>${formatDate(p.paid_at || p.created_at)}</td>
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
      `
          : ''
      }
    </div>
  `;

  root.querySelector('#btn-copy-renewal')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sub.renewal_url);
      showToast('Lien de renouvellement copié !', 'success');
    } catch {
      showToast(sub.renewal_url, 'info');
    }
  });

  root.querySelectorAll('[data-choose-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const plan = paidPlans.find((p) => p.code === btn.dataset.choosePlan);
      openMobileMoneyCheckoutModal({
        plan,
        operators,
        defaultPhone: state.user.whatsapp_phone || state.user.phone,
        checkoutEndpoint: '/api/billing/checkout',
        onPaid: () => refreshAuthAndRoute(),
      });
    });
  });
}

export async function renderPublicRenewalView(root, renewalToken) {
  root.innerHTML = `<div class="container section-page"><div class="panel">Chargement du lien de renouvellement…</div></div>`;
  try {
    const data = await api(`/api/billing/renewal/${encodeURIComponent(renewalToken)}`);
    const { merchant, subscription, plans, operators } = data;
    const defaultPlan = plans.find((p) => p.code === subscription.plan_code) || plans[0];

    root.innerHTML = `
      <div class="container section-page" style="max-width:760px;">
        <div class="panel">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
            <div>
              <span class="badge badge-soft-orange" style="margin-bottom:6px;">Renouvellement rapide en 1 clic</span>
              <h1 style="margin:0; font-size:24px;">${escapeHtml(merchant.business_name)}</h1>
              <div style="color:var(--text-muted); font-size:14px;">${escapeHtml(merchant.commune)} • ${escapeHtml(merchant.whatsapp_phone)}</div>
            </div>
            ${statusBadgeHtml(subscription.status)}
          </div>

          <p style="color:var(--text-muted); font-size:14px;">
            Pas besoin de mot de passe : choisissez votre forfait et validez par <strong>Wave, Orange Money, MTN MoMo ou Moov Money</strong> pour prolonger immédiatement votre visibilité sur Tout Près Côte d’Ivoire.
          </p>

          <div class="plans-grid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
            ${plans
              .map(
                (p) => `
              <div class="plan-card ${p.code === defaultPlan.code ? 'recommended' : ''}">
                <strong>${escapeHtml(p.name)}</strong>
                <div class="plan-price">${formatXof(p.priceXof)} <small>/ ${p.durationDays}j</small></div>
                <button type="button" class="btn btn-primary btn-block" data-renew-plan="${escapeHtml(p.code)}">
                  Renouveler maintenant
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-renew-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plan = plans.find((p) => p.code === btn.dataset.renewPlan);
        openMobileMoneyCheckoutModal({
          plan,
          operators,
          defaultPhone: merchant.whatsapp_phone,
          checkoutEndpoint: `/api/billing/renewal/${encodeURIComponent(renewalToken)}/checkout`,
          onPaid: () => renderPublicRenewalView(root, renewalToken),
        });
      });
    });
  } catch (err) {
    root.innerHTML = `
      <div class="container section-page" style="max-width:600px;">
        <div class="panel">
          <h2>Lien introuvable</h2>
          <p style="color:var(--text-muted);">${escapeHtml(err.message)}</p>
          <a href="#/" class="btn btn-primary">Retour à l’accueil</a>
        </div>
      </div>
    `;
  }
}

export function openMobileMoneyCheckoutModal({ plan, operators, defaultPhone, checkoutEndpoint, onPaid }) {
  let selectedOperator = 'wave';

  openModal(
    `Payer ${plan.name} - ${formatXof(plan.priceXof)}`,
    `
    <form id="momo-checkout-form">
      <div class="field" style="margin-bottom:14px;">
        <label>1. Choisissez votre opérateur Mobile Money</label>
        <div class="operator-grid">
          ${operators
            .map(
              (op) => `
            <button type="button" class="operator-option ${op.id === selectedOperator ? 'selected' : ''}" data-op="${escapeHtml(op.id)}">
              <span class="op-dot" style="background:${escapeHtml(op.color)};">${escapeHtml(op.name.slice(0, 2).toUpperCase())}</span>
              <div>
                <div style="font-weight:800; font-size:13.5px;">${escapeHtml(op.name)}</div>
                <div style="font-size:11.5px; color:var(--text-muted);">${escapeHtml(op.feeNote)}</div>
              </div>
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="field" style="margin-bottom:16px;">
        <label for="momo-phone">2. Numéro Mobile Money Côte d’Ivoire</label>
        <input id="momo-phone" class="input" type="tel" value="${escapeHtml(defaultPhone || '')}" placeholder="07 08 11 22 33" required />
        <small id="momo-hint" style="color:var(--text-muted); font-size:12px;">${escapeHtml(operators[0]?.ussdHint || '')}</small>
      </div>

      <button type="submit" class="btn btn-primary btn-lg btn-block" id="btn-start-momo">
        Payer ${formatXof(plan.priceXof)} maintenant
      </button>
    </form>
  `
  );

  document.querySelectorAll('[data-op]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedOperator = btn.dataset.op;
      document.querySelectorAll('[data-op]').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      const op = operators.find((o) => o.id === selectedOperator);
      if (op) document.querySelector('#momo-hint').textContent = op.ussdHint;
    });
  });

  document.querySelector('#momo-checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.querySelector('#btn-start-momo');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Création de la session Mobile Money…';

    try {
      const phone = document.querySelector('#momo-phone').value;
      const result = await api(checkoutEndpoint, {
        method: 'POST',
        body: {
          plan_code: plan.code,
          operator: selectedOperator,
          phone_number: phone,
        },
      });

      if (result.checkout.direct) {
        const opName = result.operator.name;
        const recipient = result.checkout.recipientNumber || '07 78 63 98 67';

        openModal(
          `Transfert ${opName} - ${formatXof(result.payment.amount_xof)}`,
          `
          <div style="background:${escapeHtml(result.operator.bg)}; border:2px solid ${escapeHtml(result.operator.color)}; border-radius:14px; padding:16px; margin-bottom:16px;">
            <div style="font-size:12px; font-weight:800; text-transform:uppercase; color:#444;">Numéro ${escapeHtml(opName)} à créditer</div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin:6px 0;">
              <strong style="font-size:26px; letter-spacing:0.04em; color:#1E1A16;">${escapeHtml(recipient)}</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-number">Copier</button>
            </div>
            <div style="font-size:13px; color:#333;">
              Bénéficiaire : <strong>${escapeHtml(result.checkout.recipientName)}</strong><br/>
              Montant exact : <strong>${formatXof(result.payment.amount_xof)}</strong> • Réf : <code>${escapeHtml(result.payment.external_ref)}</code>
            </div>
          </div>

          <p style="font-size:13.5px; color:var(--text-muted); margin-top:0;">
            ${escapeHtml(result.checkout.instructions)}
          </p>

          <form id="direct-proof-form" style="display:flex; flex-direction:column; gap:12px;">
            <div class="field">
              <label for="direct-tx-ref">ID / Référence de transfert Wave ou SMS Orange Money</label>
              <input id="direct-tx-ref" class="input" type="text" placeholder="Ex. T261216.1432.A9821 ou derniers chiffres du reçu" required />
            </div>
            <button type="submit" class="btn btn-lagoon btn-lg btn-block" id="btn-submit-proof">
              ✓ J’ai envoyé ${formatXof(result.payment.amount_xof)} - Soumettre pour activation
            </button>
          </form>

          <div style="margin-top:12px; display:flex; flex-direction:column; gap:8px;">
            <a href="${escapeHtml(result.checkout.whatsappProofUrl)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-block">
              Envoyer ma capture sur WhatsApp (${escapeHtml(recipient)})
            </a>
          </div>
        `
        );

        document.querySelector('#btn-copy-number')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(recipient.replace(/\s+/g, ''));
            showToast(`Numéro ${recipient} copié !`, 'success');
          } catch {
            showToast(recipient, 'info');
          }
        });

        document.querySelector('#direct-proof-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const proofBtn = document.querySelector('#btn-submit-proof');
          proofBtn.disabled = true;
          proofBtn.textContent = 'Enregistrement…';
          try {
            await api('/api/billing/direct/submit-proof', {
              method: 'POST',
              body: {
                external_ref: result.payment.external_ref,
                transfer_ref: document.querySelector('#direct-tx-ref').value,
              },
            });
            showToast('Preuve envoyée ! Votre abonnement sera activé dès vérification sur le 07 78 63 98 67.', 'success');
            closeModal();
            if (onPaid) onPaid();
          } catch (err) {
            showToast(err.message, 'error');
            proofBtn.disabled = false;
            proofBtn.textContent = `✓ J’ai envoyé ${formatXof(result.payment.amount_xof)} - Soumettre pour activation`;
          }
        });
        return;
      }

      if (!result.checkout.sandbox && result.checkout.checkoutUrl) {
        window.open(result.checkout.checkoutUrl, '_blank', 'noopener');
        showToast('Page de paiement Mobile Money ouverte.', 'success');
        closeModal();
        return;
      }

      // Sandbox Mobile Money confirmation step
      openModal(
        `Confirmation ${result.operator.name} (Sandbox)`,
        `
        <div style="background:${escapeHtml(result.operator.bg)}; border:1px solid ${escapeHtml(result.operator.color)}; border-radius:12px; padding:14px; margin-bottom:14px;">
          <div style="font-weight:800; color:#1E1A16;">${escapeHtml(result.operator.name)} • ${formatXof(result.payment.amount_xof)}</div>
          <div style="font-size:13px; color:#333; margin-top:4px;">${escapeHtml(result.checkout.instructions)}</div>
          <div style="font-size:12px; color:#555; margin-top:6px;">
            Réf : <code>${escapeHtml(result.payment.external_ref)}</code> • Facture : <code>${escapeHtml(result.payment.invoice_number)}</code><br/>
            Numéro : <strong>${escapeHtml(result.payment.phone_number)}</strong>
          </div>
        </div>

        <p style="font-size:13.5px; color:var(--text-muted); margin-top:0;">
          En mode test, simulez la réponse du réseau Mobile Money ci-dessous (cela exécute le vrai flux <strong>webhook HMAC-SHA256 signé + activation idempotente</strong>) :
        </p>

        <div style="display:flex; flex-direction:column; gap:10px;">
          <button type="button" class="btn btn-lagoon btn-lg btn-block" id="btn-sim-paid">
            ✓ Confirmer avec code PIN (Paiement réussi)
          </button>
          <button type="button" class="btn btn-danger btn-block" id="btn-sim-failed">
            ✕ Simuler échec (Solde insuffisant)
          </button>
          <button type="button" class="btn btn-secondary btn-block" id="btn-sim-cancel">
            Annuler le paiement
          </button>
        </div>
      `
      );

      const triggerOutcome = async (outcome, reason = '') => {
        try {
          const res = await api('/api/billing/sandbox/simulate', {
            method: 'POST',
            body: { external_ref: result.payment.external_ref, outcome, reason },
          });
          if (outcome === 'paid') {
            showToast(`Paiement ${result.operator.name} validé ! Abonnement actif jusqu’au ${formatDate(res.subscription.current_period_end)}.`, 'success');
          } else {
            showToast(`Paiement marqué : ${outcome}.`, 'error');
          }
          closeModal();
          if (onPaid) onPaid();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      document.querySelector('#btn-sim-paid').addEventListener('click', () => triggerOutcome('paid'));
      document.querySelector('#btn-sim-failed').addEventListener('click', () => triggerOutcome('failed', 'Solde Mobile Money insuffisant'));
      document.querySelector('#btn-sim-cancel').addEventListener('click', () => triggerOutcome('canceled', 'Annulé sur le téléphone'));
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = `Payer ${formatXof(plan.priceXof)} maintenant`;
    }
  });
}
