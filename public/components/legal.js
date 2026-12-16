export function renderLegalView(root, pageType) {
  const sections = {
    confidentialite: {
      title: 'Politique de confidentialité (Côte d’Ivoire - Loi 2013-450)',
      subtitle: 'Dernière mise à jour : décembre 2026 - Protection des données personnelles (ARTCI)',
      body: `
        <div class="panel">
          <h2>1. Cadre légal</h2>
          <p>Tout Près Côte d’Ivoire s’engage à traiter vos données personnelles dans le respect de la <strong>Loi n° 2013-450 du 19 juin 2013</strong> relative à la protection des données à caractère personnel en République de Côte d’Ivoire, sous le contrôle de l’<strong>ARTCI</strong> (Autorité de Régulation des Télécommunications/TIC de Côte d’Ivoire).</p>

          <h2>2. Données collectées</h2>
          <ul>
            <li><strong>Clients (réservation de plats)</strong> : nom ou prénom, numéro WhatsApp / téléphone ivoirien, heure de passage prévue et note éventuelle au restaurateur. Aucune création de compte ni donnée bancaire n’est demandée aux clients.</li>
            <li><strong>Restaurateurs & maquis</strong> : nom complet du gérant, nom de l’établissement, ville/commune, repère d’adresse, email de connexion, numéro WhatsApp / Mobile Money et références de paiement d’abonnement.</li>
          </ul>

          <h2>3. Finalité et non-revente</h2>
          <p>Vos données servent exclusivement à transmettre votre réservation au maquis ou restaurant choisi, générer votre code de retrait, gérer les comptes restaurateurs et assurer le suivi des abonnements Mobile Money. <strong>Nous ne vendons ni ne louons jamais vos données ou numéros WhatsApp à des tiers.</strong></p>

          <h2>4. Durée de conservation</h2>
          <p>Les données liées aux réservations ponctuelles sont conservées pendant une durée maximale de <strong>90 jours</strong> à des fins de suivi et de statistiques pour le restaurateur. Les données de compte restaurateur sont conservées pendant la durée d’activité du compte et supprimées sous 30 jours après demande de clôture.</p>

          <h2>5. Vos droits (accès, rectification, suppression)</h2>
          <p>Conformément à la loi 2013-450, vous disposez d’un droit d’accès, de rectification, d’opposition et de suppression de vos données personnelles. Pour exercer ce droit gratuitement, contactez-nous directement :</p>
          <ul>
            <li>Email : <strong>admin@toutpres.ci</strong></li>
            <li>WhatsApp : <strong>+225 07 78 63 98 67</strong></li>
          </ul>
        </div>
      `,
    },
    cgu: {
      title: 'Conditions Générales d’Utilisation (CGU)',
      subtitle: 'Règles d’utilisation de la plateforme Tout Près Côte d’Ivoire',
      body: `
        <div class="panel">
          <h2>1. Rôle de Tout Près</h2>
          <p>Tout Près est une plateforme numérique de mise en relation permettant aux utilisateurs en Côte d’Ivoire de découvrir les plats du jour publiés par des maquis et restaurants partenaires selon leur ville et leur budget en F CFA, et de réserver une portion à régler directement sur place.</p>

          <h2>2. Accès gratuit pour les clients</h2>
          <p>La recherche de plats et la réservation de portions sont <strong>100 % gratuites</strong> pour les clients. Le règlement du repas s’effectue directement auprès du maquis ou restaurant au moment du retrait ou de la consommation sur place.</p>

          <h2>3. Responsabilité des restaurateurs</h2>
          <p>Chaque restaurateur inscrit est seul responsable de l’exactitude des prix affichés, de la fraîcheur et de la disponibilité réelle de ses plats, ainsi que du respect des règles d’hygiène et de la réglementation ivoirienne en vigueur. Tout Près se réserve le droit de suspendre tout établissement publiant de fausses informations.</p>

          <h2>4. Abonnements restaurateurs Mobile Money</h2>
          <p>Chaque nouvel établissement bénéficie d’une période d’essai gratuite de 14 jours. Au-delà, l’accès est soumis à un abonnement prépayé en F CFA (Wave, Orange Money, MTN MoMo ou Moov Money), <strong>sans prélèvement automatique et sans engagement</strong>. Une période de grâce de 4 jours est accordée à chaque échéance avant masquage temporaire des plats.</p>
        </div>
      `,
    },
    mentions: {
      title: 'Mentions légales',
      subtitle: 'Informations sur l’éditeur et l’hébergement de Tout Près Côte d’Ivoire',
      body: `
        <div class="panel">
          <h2>1. Éditeur de la plateforme</h2>
          <p><strong>Tout Près Côte d’Ivoire</strong><br/>
          Responsable de publication : Donald Kouassi<br/>
          Localisation : Abidjan, République de Côte d’Ivoire<br/>
          Contact email : <strong>admin@toutpres.ci</strong><br/>
          Contact WhatsApp : <strong>+225 07 78 63 98 67</strong></p>

          <h2>2. Hébergement & infrastructure</h2>
          <p>Application web hébergée sur <strong>Render</strong> (région Europe - Francfort). Base de données PostgreSQL et stockage des photos hébergés sur <strong>Supabase</strong> (région ` + 'eu-central-1' + ` - Francfort).</p>

          <h2>3. Propriété intellectuelle</h2>
          <p>La marque, le logo Tout Près et les éléments graphiques de la plateforme sont protégés. Les photographies publiées par les restaurateurs restent leur propriété ; ils garantissent disposer des droits nécessaires pour les afficher sur Tout Près.</p>
        </div>
      `,
    },
  };

  const page = sections[pageType] || sections.confidentialite;

  root.innerHTML = `
    <div class="container section-page" style="max-width:820px;">
      <div class="page-header">
        <div>
          <h1>${page.title}</h1>
          <p>${page.subtitle}</p>
        </div>
        <a href="#/" class="btn btn-secondary btn-sm">Retour à l’accueil</a>
      </div>
      ${page.body}
      <div style="display:flex; gap:12px; flex-wrap:wrap; font-size:13px; color:var(--ink-muted);">
        <a href="#/confidentialite" style="text-decoration:underline;">Politique de confidentialité (ARTCI)</a>
        <a href="#/cgu" style="text-decoration:underline;">Conditions d’utilisation (CGU)</a>
        <a href="#/mentions-legales" style="text-decoration:underline;">Mentions légales</a>
      </div>
    </div>
  `;
}
