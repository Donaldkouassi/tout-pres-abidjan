import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CONFIG } from '../config.js';

let dbInstance = null;

export function createDatabase(dbPath = CONFIG.dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  initSchema(db);
  return db;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = createDatabase(CONFIG.dbPath);
  }
  return dbInstance;
}

export function setDb(customDb) {
  dbInstance = customDb;
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('merchant', 'admin')) DEFAULT 'merchant',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS merchants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      vertical TEXT NOT NULL CHECK(vertical IN ('repas', 'chaussures', 'mixte')) DEFAULT 'repas',
      commune TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      landmark TEXT NOT NULL DEFAULT '',
      whatsapp_phone TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL UNIQUE REFERENCES merchants(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL DEFAULT 'trial',
      status TEXT NOT NULL CHECK(status IN ('trial', 'active', 'past_due', 'suspended', 'canceled')) DEFAULT 'trial',
      current_period_start TEXT NOT NULL,
      current_period_end TEXT NOT NULL,
      grace_period_end TEXT NOT NULL,
      renewal_token TEXT NOT NULL UNIQUE,
      auto_remind INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
      subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL,
      amount_xof INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'XOF',
      operator TEXT NOT NULL CHECK(operator IN ('wave', 'orange_money', 'mtn_momo', 'moov_money')),
      provider TEXT NOT NULL CHECK(provider IN ('sandbox', 'cinetpay', 'wave', 'manual', 'direct')) DEFAULT 'direct',
      phone_number TEXT NOT NULL,
      external_ref TEXT NOT NULL UNIQUE,
      provider_tx_id TEXT,
      invoice_number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL CHECK(status IN ('pending', 'paid', 'failed', 'canceled')) DEFAULT 'pending',
      checkout_url TEXT,
      webhook_verified INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('repas', 'chaussures')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_xof INTEGER NOT NULL CHECK(price_xof > 0),
      commune TEXT NOT NULL,
      landmark TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      stock_total INTEGER NOT NULL DEFAULT 0 CHECK(stock_total >= 0),
      sizes_json TEXT NOT NULL DEFAULT '{}',
      pickup_until TEXT NOT NULL DEFAULT '15h00',
      is_available INTEGER NOT NULL DEFAULT 1,
      confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
      pickup_code TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity >= 1),
      selected_size TEXT NOT NULL DEFAULT '',
      total_xof INTEGER NOT NULL,
      pickup_time TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('reserved', 'picked_up', 'canceled')) DEFAULT 'reserved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_listings_search ON listings(category, commune, is_available, price_xof);
    CREATE INDEX IF NOT EXISTS idx_listings_merchant ON listings(merchant_id);
    CREATE INDEX IF NOT EXISTS idx_reservations_merchant ON reservations(merchant_id, status);
    CREATE INDEX IF NOT EXISTS idx_payments_merchant ON payments(merchant_id, status);
    CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status, current_period_end);
  `);
}
