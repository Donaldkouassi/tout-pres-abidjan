import { CONFIG } from '../config.js';
import { createSqliteStore } from './sqliteStore.js';
import { createSupabaseStore } from './supabaseStore.js';

export function createStore({ dbPath = CONFIG.dbPath, autoSeed = true, forceSqlite = false } = {}) {
  if (!forceSqlite && CONFIG.supabase.url && CONFIG.supabase.secretKey) {
    return createSupabaseStore({
      url: CONFIG.supabase.url,
      secretKey: CONFIG.supabase.secretKey,
    });
  }
  return createSqliteStore({ dbPath, autoSeed });
}
