# Tout Près Abidjan — SaaS Local (Repas Maquis & Chaussures) + Mobile Money

Application SaaS complète conçue pour **Abidjan (Côte d'Ivoire — XOF / F CFA)** :
- **Repas & Maquis** : recherche par plat (*foutou banane sauce graine, garba, attiéké poisson braisé…*), filtre par commune et budget max en F CFA, horodatage de disponibilité confirmée, réservation avec code retrait (`TP-XXXX`) et confirmation WhatsApp.
- **Chaussures par pointure** : recherche par modèle, filtre par **pointure exacte (37–45)**, commune et budget, réservation d'essayage en boutique avec décrémentation atomique par pointure.
- **Espace Commerçant** : essai gratuit 14 jours, publication avec photo, bouton « Confirmer tout dispo ce matin », gestion stock / épuisé en 1 clic, validation des retraits et annulations (qui remettent le stock automatiquement).
- **Abonnements Mobile Money (Wave, Orange Money, MTN MoMo, Moov Money)** : forfaits en F CFA (5 000 F/mois, 9 900 F/mois, 25 000 F/trimestre, 89 000 F/an), cycle de vie complet (`trial` → `active` → `past_due` grâce 4 jours → `suspended`), webhooks signés HMAC-SHA256 idempotents, factures numérotées et **liens de renouvellement en 1 clic** prêts à envoyer sur WhatsApp.
- **Cockpit Fondateur (Admin)** : suivi du MRR en F CFA, encaissements par opérateur Mobile Money, file des relances WhatsApp prioritaires et actions rapides.

## Démarrage rapide (zéro dépendance externe)

Prérequis : **Node.js 22.13+** (Node 24 recommandé).

```bash
npm start
```

Ou sur Mac : double-cliquez sur `Ouvrir-sur-Mac.command`.  
L'application s'ouvre sur `http://127.0.0.1:3000`.

## Comptes de démonstration inclus

| Rôle | Email | Mot de passe | État |
| --- | --- | --- | --- |
| **Fondateur / Admin** | `admin@toutpres.ci` | `AdminAbidjan2026!` | Cockpit MRR & relances |
| **Maquis (Deux-Plateaux)** | `awa@maquis.ci` | `Demo2026!` | Pro Mensuel Actif (Wave) |
| **Boutique (Angré)** | `cocody@boutique.ci` | `Demo2026!` | Pro Trimestriel Actif (MTN MoMo) |
| **Boutique (Adjamé)** | `adjame@boutique.ci` | `Demo2026!` | Période de grâce (idéal pour tester le renouvellement) |

## Passer en paiement Mobile Money réel (Abidjan)

1. Copiez `.env.example` vers `.env`.
2. Pour activer **CinetPay** (Wave, Orange Money, MTN MoMo, Moov Money en une seule intégration) :
   ```env
   PAYMENT_MODE=cinetpay
   APP_URL=https://votre-domaine.ci
   CINETPAY_API_KEY=...
   CINETPAY_SITE_ID=...
   CINETPAY_SECRET_KEY=...
   ```
3. Pour activer **Wave Business en direct** (frais réduits sur Wave CI) :
   ```env
   PAYMENT_MODE=wave
   WAVE_API_KEY=...
   WAVE_WEBHOOK_SECRET=...
   ```
   *(En mode `cinetpay`, si `WAVE_API_KEY` est également renseigné, les paiements Wave passent automatiquement en direct via Wave Business et les autres opérateurs via CinetPay.)*

## Déploiement en ligne (Railway, Render, Fly.io ou VPS)

Le projet inclut un `Dockerfile` prêt pour la production :
- Montez un volume persistant sur `/app/data` (pour conserver la base SQLite `toutpres.db` et les photos dans `uploads/`).
- Définissez `APP_URL`, `SESSION_SECRET`, `WEBHOOK_SECRET` et vos clés `CINETPAY_*` / `WAVE_*`.

## Tests automatisés

```bash
npm test
```

## Textes de lancement prêts pour Abidjan (Facebook / WhatsApp / TikTok)

### Pub 1 — Repas du midi (Deux-Plateaux / Plateau / Cocody)
> **Midi approche à Abidjan et tu as 2 000 F CFA ?**  
> Ne tourne plus dans le quartier pour rien : tape *« foutou banane sauce graine »* ou *« attiéké poisson braisé »* sur **Tout Près Abidjan**, choisis ta commune et ton budget, vois les maquis qui ont encore des portions disponibles maintenant et fais mettre ton plat de côté en 1 clic !  
> Gratuit pour les clients • Paiement sur place au retrait.

### Pub 2 — Chaussures à ta pointure (Angré / Cocody / Adjamé)
> **Marre d'aller en boutique pour entendre « il n'y a plus votre pointure » ?**  
> Sur **Tout Près Abidjan**, choisis ta pointure (37 à 45), ta commune et ton budget en F CFA. Tu vois uniquement les paires vraiment en stock aujourd'hui et tu réserves ta paire avant de te déplacer pour essayer.
