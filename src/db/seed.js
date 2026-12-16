import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../config.js';
import { createDatabase, withTransaction } from './database.js';
import { hashPassword } from '../lib/auth.js';

function isoOffsetDays(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function isoOffsetMinutes(minutes) {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

export function seedDatabase(db) {
  const existingUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existingUsers.count > 0) {
    return false;
  }

  withTransaction(db, () => {
    const insertUser = db.prepare(
      `INSERT INTO users (email, phone, password_hash, full_name, role)
       VALUES (?, ?, ?, ?, ?)`
    );
    const insertMerchant = db.prepare(
      `INSERT INTO merchants (user_id, business_name, vertical, commune, address, landmark, whatsapp_phone, description, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertSub = db.prepare(
      `INSERT INTO subscriptions (merchant_id, plan_code, status, current_period_start, current_period_end, grace_period_end, renewal_token)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPayment = db.prepare(
      `INSERT INTO payments (merchant_id, subscription_id, plan_code, amount_xof, currency, operator, provider, phone_number, external_ref, provider_tx_id, invoice_number, status, webhook_verified, metadata_json, paid_at)
       VALUES (?, ?, ?, ?, 'XOF', ?, 'sandbox', ?, ?, ?, ?, 'paid', 1, ?, ?)`
    );
    const insertListing = db.prepare(
      `INSERT INTO listings (merchant_id, category, title, description, price_xof, commune, landmark, image_url, details_json, stock_total, sizes_json, pickup_until, is_available, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const insertReservation = db.prepare(
      `INSERT INTO reservations (listing_id, merchant_id, pickup_code, customer_name, customer_phone, quantity, selected_size, total_xof, pickup_time, note, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // 1. Admin account (Donald)
    insertUser.run(
      'admin@toutpres.ci',
      '+2250778639867',
      hashPassword('AdminAbidjan2026!'),
      'Donald - Fondateur Tout Près',
      'admin'
    );

    const demoPass = hashPassword('Demo2026!');

    // 2. Merchant 1: Maquis Chez Tantie Awa (Pro Monthly - Active - Wave)
    const u1 = insertUser.run('awa@maquis.ci', '+2250708112233', demoPass, 'Tantie Awa Kouassi', 'merchant').lastInsertRowid;
    const m1 = insertMerchant.run(
      u1,
      'Maquis Chez Tantie Awa',
      'repas',
      'Deux-Plateaux',
      'Rue des Jardins, Vallon',
      'Face Pharmacie Val Doyen',
      '+2250708112233',
      'Plats ivoiriens mijotés chaque matin dès 11h. Foutou, sauce graine, poisson braisé.',
      1
    ).lastInsertRowid;
    const s1 = insertSub.run(m1, 'pro_monthly', 'active', isoOffsetDays(-12), isoOffsetDays(18), isoOffsetDays(22), 'ren-awa-' + crypto.randomBytes(6).toString('hex')).lastInsertRowid;
    insertPayment.run(m1, s1, 'pro_monthly', 9900, 'wave', '+2250708112233', 'TX-SEED-WAVE-001', 'WV-992817', 'FAC-2026-1001', JSON.stringify({ note: 'Abonnement Pro Mensuel' }), isoOffsetDays(-12));

    // 3. Merchant 2: Garba & Braise Plateau (Starter Monthly - Active - Orange Money)
    const u2 = insertUser.run('garba@maquis.ci', '+2250759223344', demoPass, 'Moussa Traoré', 'merchant').lastInsertRowid;
    const m2 = insertMerchant.run(
      u2,
      'Espace Garba Express Plateau',
      'repas',
      'Plateau',
      'Avenue Chardy',
      'Derrière l’Immeuble CCIA',
      '+2250759223344',
      'Garba chaud servi vite entre 11h30 et 15h pour les travailleurs du Plateau.',
      1
    ).lastInsertRowid;
    const s2 = insertSub.run(m2, 'starter_monthly', 'active', isoOffsetDays(-28), isoOffsetDays(2), isoOffsetDays(6), 'ren-garba-' + crypto.randomBytes(6).toString('hex')).lastInsertRowid;
    insertPayment.run(m2, s2, 'starter_monthly', 5000, 'orange_money', '+2250759223344', 'TX-SEED-OM-002', 'OM-774512', 'FAC-2026-1002', JSON.stringify({ note: 'Expire bientôt (J-2)' }), isoOffsetDays(-28));

    // 4. Merchant 3: Restaurant Escale de Toumodi (Pro Quarterly - Active - MTN MoMo)
    const u3 = insertUser.run('toumodi@maquis.ci', '+2250504334455', demoPass, 'Jean-Marc Bamba', 'merchant').lastInsertRowid;
    const m3 = insertMerchant.run(
      u3,
      'Restaurant Escale de Toumodi',
      'repas',
      'Toumodi',
      'Route Nationale A3',
      'Carrefour Gare Routière',
      '+2250504334455',
      'Halte gourmande pour les voyageurs et habitants de Toumodi. Foutou igname, sauce claire, poulet bicyclette.',
      1
    ).lastInsertRowid;
    const s3 = insertSub.run(m3, 'pro_quarterly', 'active', isoOffsetDays(-15), isoOffsetDays(75), isoOffsetDays(79), 'ren-toumodi-' + crypto.randomBytes(6).toString('hex')).lastInsertRowid;
    insertPayment.run(m3, s3, 'pro_quarterly', 25000, 'mtn_momo', '+2250504334455', 'TX-SEED-MTN-003', 'MOMO-338901', 'FAC-2026-1003', JSON.stringify({ note: 'Pack Trimestriel Pro' }), isoOffsetDays(-15));

    // 5. Merchant 4: Grillades & Braise Yamoussoukro (Past Due - Grace period)
    const u4 = insertUser.run('yakro@maquis.ci', '+2250141556677', demoPass, 'Mariam Diallo', 'merchant').lastInsertRowid;
    const m4 = insertMerchant.run(
      u4,
      'Grillades & Braise Yamoussoukro',
      'repas',
      'Yamoussoukro',
      'Quartier Habitat',
      'Près des Lacs, carrefour Assabou',
      '+2250141556677',
      'Poissons braisés frais, attiéké chaud et alloco servis toute la journée.',
      1
    ).lastInsertRowid;
    const s4 = insertSub.run(m4, 'starter_monthly', 'past_due', isoOffsetDays(-31), isoOffsetDays(-1), isoOffsetDays(3), 'ren-yakro-' + crypto.randomBytes(6).toString('hex')).lastInsertRowid;
    insertPayment.run(m4, s4, 'starter_monthly', 5000, 'moov_money', '+2250141556677', 'TX-SEED-MOOV-004', 'MOOV-881204', 'FAC-2026-1004', JSON.stringify({ note: 'Cycle précédent' }), isoOffsetDays(-31));

    // 6. Merchant 5: Maquis Saveurs de Marcory (Trial 14 jours)
    const u5 = insertUser.run('marcory@maquis.ci', '+2250778667788', demoPass, 'Clarisse Yao', 'merchant').lastInsertRowid;
    const m5 = insertMerchant.run(
      u5,
      'Maquis Saveurs de Marcory',
      'repas',
      'Marcory',
      'Zone 4, Rue Paul Langevin',
      'Près de la station Shell',
      '+2250778667788',
      'Cuisine ivoirienne généreuse, foutou banane et poissons braisés frais.',
      1
    ).lastInsertRowid;
    insertSub.run(m5, 'trial', 'trial', isoOffsetDays(-4), isoOffsetDays(10), isoOffsetDays(14), 'ren-marcory-' + crypto.randomBytes(6).toString('hex'));

    // --- Seed Listings: Repas ---
    const l1 = insertListing.run(
      m1,
      'repas',
      'Foutou banane sauce graine + poisson thon',
      'Foutou pilé frais du matin, sauce graine onctueuse avec gros morceau de poisson thon braisé et aubergines.',
      1800,
      'Deux-Plateaux',
      'Face Pharmacie Val Doyen',
      '/uploads/seed-foutou.jpg',
      JSON.stringify({ included: 'Poisson thon + piment inclus', isDemo: true }),
      9,
      '{}',
      '14h30',
      isoOffsetMinutes(-14)
    ).lastInsertRowid;

    insertListing.run(
      m1,
      'repas',
      'Attiéké poisson braisé (carpe) + alloco',
      'Carpe fraîche braisée au charbon, attiéké chaud, alloco doré, oignons, tomates et piment maison.',
      2500,
      'Deux-Plateaux',
      'Face Pharmacie Val Doyen',
      '/uploads/seed-attieke.jpg',
      JSON.stringify({ included: 'Carpe entière + alloco + crudités', isDemo: true }),
      7,
      '{}',
      '15h30',
      isoOffsetMinutes(-22)
    );

    const l3 = insertListing.run(
      m2,
      'repas',
      'Garba complet thon doré',
      'Attiéké chaud bien égrené avec thon frit croustillant, oignons frais, tomates et piment vert.',
      1000,
      'Plateau',
      'Derrière l’Immeuble CCIA',
      '/uploads/seed-garba.jpg',
      JSON.stringify({ included: 'Thon frit + crudités + piment', isDemo: true }),
      18,
      '{}',
      '14h00',
      isoOffsetMinutes(-8)
    ).lastInsertRowid;

    insertListing.run(
      m2,
      'repas',
      'Garba royal double thon + alloco',
      'Portion généreuse avec double morceau de thon croustillant et supplément alloco chaud.',
      1500,
      'Plateau',
      'Derrière l’Immeuble CCIA',
      '/uploads/seed-garba.jpg',
      JSON.stringify({ included: 'Double thon + alloco inclus', isDemo: true }),
      11,
      '{}',
      '14h30',
      isoOffsetMinutes(-19)
    );

    insertListing.run(
      m5,
      'repas',
      'Foutou banane sauce graine + viande de bœuf',
      'Sauce graine parfumée avec viande de bœuf tendre et deux boules de foutou banane.',
      2000,
      'Marcory',
      'Zone 4, près station Shell',
      '/uploads/seed-foutou.jpg',
      JSON.stringify({ included: 'Viande de bœuf + 2 boules de foutou', isDemo: true }),
      6,
      '{}',
      '15h00',
      isoOffsetMinutes(-35)
    );

    insertListing.run(
      m5,
      'repas',
      'Attiéké poisson braisé XL',
      'Grande carpe braisée pour gros appétit ou à partager, accompagnée d’attiéké et alloco.',
      3500,
      'Marcory',
      'Zone 4, près station Shell',
      '/uploads/seed-attieke.jpg',
      JSON.stringify({ included: 'Grande carpe + double attiéké + alloco', isDemo: true }),
      4,
      '{}',
      '16h00',
      isoOffsetMinutes(-41)
    );

    // --- Seed Listings: Interior Cities (Toumodi & Yamoussoukro) ---
    const l7 = insertListing.run(
      m3,
      'repas',
      'Foutou igname sauce graine + poulet bicyclette',
      'Plat traditionnel chaud servi vite pour les voyageurs sur l’axe Abidjan-Yamoussoukro.',
      2200,
      'Toumodi',
      'Carrefour Gare Routière',
      '/uploads/seed-foutou.jpg',
      JSON.stringify({ subcategory: 'restaurant', included: 'Poulet local + piment frais', isDemo: true }),
      12,
      '{}',
      '16h00',
      isoOffsetMinutes(-10)
    ).lastInsertRowid;

    insertListing.run(
      m4,
      'repas',
      'Attiéké carpe braisée + alloco chaud',
      'Carpe fraîche braisée au feu de bois, accompagnée d’attiéké, alloco doré et crudités.',
      2500,
      'Yamoussoukro',
      'Près des Lacs, carrefour Assabou',
      '/uploads/seed-attieke.jpg',
      JSON.stringify({ subcategory: 'garba_grillades', included: 'Carpe entière + alloco + piment', isDemo: true }),
      8,
      '{}',
      '18h30',
      isoOffsetMinutes(-15)
    );

    // --- Sample Reservations ---
    insertReservation.run(l1, m1, 'TP-4821', 'Kouadio Serge', '+2250709445566', 1, '', 1800, '12h45', 'Bien chaud SVP', 'reserved');
    insertReservation.run(l3, m2, 'TP-3190', 'Aïcha Koné', '+2250554332211', 2, '', 2000, '12h30', 'Peu de piment', 'picked_up');
    insertReservation.run(l7, m3, 'TP-7712', 'Fabrice N’Guessan', '+2250747889900', 1, '', 2200, '13h15', 'Je m’arrête en route vers Yakro', 'reserved');
  });

  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = createDatabase(CONFIG.dbPath);
  const seeded = seedDatabase(db);
  console.log(seeded ? 'Base de données Abidjan initialisée avec succès.' : 'Base de données déjà peuplée.');
}
