import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

// Minimal .env loader (no external dependency required)
function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  appUrl:
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
    process.env.RENDER_EXTERNAL_URL ||
    `http://localhost:${process.env.PORT || 3000}`,
  // Base de données SQLite locale (utilisée si SUPABASE_URL n'est pas configuré)
  dbPath: path.resolve(ROOT_DIR, process.env.DB_PATH || './data/toutpres.db'),
  supabase: {
    url: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, ''),
    secretKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    storageBucket: process.env.SUPABASE_STORAGE_BUCKET || 'product-images',
  },
  uploadsDir: path.join(ROOT_DIR, 'data', 'uploads'),
  publicDir: path.join(ROOT_DIR, 'public'),
  sessionSecret: process.env.SESSION_SECRET || 'tout-pres-abidjan-dev-session-secret-2026',
  webhookSecret: process.env.WEBHOOK_SECRET || 'tout-pres-abidjan-dev-webhook-secret-2026',
  paymentMode: (process.env.PAYMENT_MODE || 'direct').toLowerCase(),
  directPayment: {
    ownerName: process.env.DIRECT_OWNER_NAME || 'Donald - Tout Près Côte d’Ivoire',
    waveNumber: process.env.DIRECT_WAVE_NUMBER || '07 78 63 98 67',
    orangeNumber: process.env.DIRECT_ORANGE_NUMBER || '07 78 63 98 67',
    whatsappNumber: process.env.DIRECT_WHATSAPP_NUMBER || '+2250778639867',
  },
  gracePeriodDays: 4,
  trialDays: 14,
  cinetpay: {
    apiKey: process.env.CINETPAY_API_KEY || '',
    siteId: process.env.CINETPAY_SITE_ID || '',
    secretKey: process.env.CINETPAY_SECRET_KEY || '',
    endpoint: 'https://api-checkout.cinetpay.com/v2/payment',
    verifyEndpoint: 'https://api-checkout.cinetpay.com/v2/payment/check',
  },
  wave: {
    apiKey: process.env.WAVE_API_KEY || '',
    webhookSecret: process.env.WAVE_WEBHOOK_SECRET || '',
    endpoint: 'https://api.wave.com/v1/checkout/sessions',
  },
};

export const ABIDJAN_COMMUNES = [
  'Deux-Plateaux',
  'Cocody',
  'Angré',
  'Riviera',
  'Plateau',
  'Marcory',
  'Treichville',
  'Adjamé',
  'Yopougon',
  'Koumassi',
  'Abobo',
  'Port-Bouët',
  'Bingerville',
];

export const INTERIOR_CITIES = [
  'Toumodi',
  'Yamoussoukro',
  'Bouaké',
  'Grand-Bassam',
  'San-Pédro',
  'Daloa',
  'Korhogo',
  'Assinie',
  'Tiassalé',
  'N’Douci',
  'Dabou',
  'Gagnoa',
  'Man',
  'Abengourou',
  'Aboisso',
  'Adzopé',
  'Agboville',
  'Divo',
  'Soubré',
  'Bondoukou',
  'Dimbokro',
  'Bouaflé',
  'Ferkessédougou',
  'Séguéla',
  'Odienné',
  'Sassandra',
  'Jacqueville',
  'Bonoua',
  'Sinfra',
  'Issia',
  'Katiola',
  'Guiglo',
  'Duékoué',
];

export const ALL_CI_LOCATIONS = [...ABIDJAN_COMMUNES, ...INTERIOR_CITIES];

export const MOBILE_MONEY_OPERATORS = {
  wave: {
    id: 'wave',
    name: 'Wave',
    shortName: 'Wave CI',
    color: '#1DC8F2',
    bg: '#E8F9FE',
    prefixes: ['07', '05', '01'],
    feeNote: 'Frais réduits (~1 %)',
    ussdHint: 'Validation instantanée dans l’app Wave',
  },
  orange_money: {
    id: 'orange_money',
    name: 'Orange Money',
    shortName: 'Orange Money',
    color: '#FF6600',
    bg: '#FFF1E6',
    prefixes: ['07'],
    feeNote: 'Confirmation #144*82# ou app Max it',
    ussdHint: 'Composez #144*82# pour obtenir votre code OTP',
  },
  mtn_momo: {
    id: 'mtn_momo',
    name: 'MTN MoMo',
    shortName: 'MTN MoMo',
    color: '#D4A000',
    bg: '#FFF9DF',
    prefixes: ['05'],
    feeNote: 'Validation push *133#',
    ussdHint: 'Validez la notification *133# avec votre code PIN',
  },
  moov_money: {
    id: 'moov_money',
    name: 'Moov Money',
    shortName: 'Moov Money',
    color: '#005BAC',
    bg: '#EAF3FC',
    prefixes: ['01'],
    feeNote: 'Validation push *155#',
    ussdHint: 'Confirmez la demande Moov Money sur votre téléphone',
  },
};

export const SUBSCRIPTION_PLANS = {
  trial: {
    code: 'trial',
    name: 'Essai Gratuit 14 jours',
    priceXof: 0,
    durationDays: 14,
    maxListings: 5,
    featured: false,
    badge: 'Découverte',
    description: 'Publiez jusqu’à 5 plats gratuitement pendant 14 jours.',
    features: [
      'Jusqu’à 5 plats actifs au menu',
      'Réservations clients illimitées',
      'Lien WhatsApp direct sur chaque plat',
    ],
  },
  starter_monthly: {
    code: 'starter_monthly',
    name: 'Starter Mensuel',
    priceXof: 5000,
    durationDays: 30,
    maxListings: 15,
    featured: false,
    badge: 'Idéal Maquis',
    description: 'Parfait pour un maquis, restaurant ou garbadrome qui sert chaque jour.',
    features: [
      'Jusqu’à 15 plats en ligne',
      'Confirmation disponibilité du matin en 1 clic',
      'Codes de retrait et suivi des portions vendues',
      'Badge Restaurateur Vérifié Côte d’Ivoire',
    ],
  },
  pro_monthly: {
    code: 'pro_monthly',
    name: 'Pro Croissance',
    priceXof: 9900,
    durationDays: 30,
    maxListings: 100,
    featured: true,
    badge: 'Populaire',
    description: 'Visibilité prioritaire dans votre ville et carte complète illimitée.',
    features: [
      'Menu complet (jusqu’à 100 plats actifs)',
      'Mise en avant en tête des résultats de la ville',
      'Visibilité auprès des voyageurs & bureaux',
      'Statistiques de réservations et chiffre d’affaires',
    ],
  },
  pro_quarterly: {
    code: 'pro_quarterly',
    name: 'Pack Pro Trimestriel',
    priceXof: 25000,
    durationDays: 90,
    maxListings: 100,
    featured: true,
    badge: '-15 % • Recommandé',
    description: 'Payez une fois par trimestre en Mobile Money et oubliez les renouvellements mensuels.',
    features: [
      'Tous les avantages Pro Croissance',
      'Économisez 4 700 F CFA sur 3 mois',
      'Rappel WhatsApp 3 jours avant échéance',
    ],
  },
  pro_annual: {
    code: 'pro_annual',
    name: 'Pack Pro Annuel',
    priceXof: 89000,
    durationDays: 365,
    maxListings: 200,
    featured: true,
    badge: '-25 % • Meilleure offre',
    description: 'Un an complet de visibilité prioritaire partout en Côte d’Ivoire à tarif préférentiel.',
    features: [
      'Tous les avantages Pro Croissance',
      'Économisez 29 800 F CFA sur l’année',
      'Support prioritaire & accompagnement photos',
    ],
  },
};

export function formatXof(amount) {
  return `${Number(amount || 0).toLocaleString('fr-FR')} F CFA`;
}
