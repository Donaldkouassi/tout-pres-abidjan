import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { HttpError } from './http.js';

const ALLOWED_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export async function saveBase64Image(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new HttpError(400, 'Image manquante.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new HttpError(400, 'Format image non supporté. Utilisez JPG, PNG ou WebP.');
  }
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = ALLOWED_MIME[match[1]];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

  if (buffer.length > 4 * 1024 * 1024) {
    throw new HttpError(413, 'Image trop lourde (maximum 4 Mo).');
  }

  const filename = `img-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  // Persistent cloud storage when Supabase is configured
  if (CONFIG.supabase.url && CONFIG.supabase.secretKey) {
    const bucket = CONFIG.supabase.storageBucket;
    const uploadUrl = `${CONFIG.supabase.url}/storage/v1/object/${bucket}/${filename}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.supabase.secretKey}`,
        apikey: CONFIG.supabase.secretKey,
        'Content-Type': mime,
        'x-upsert': 'false',
      },
      body: buffer,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new HttpError(502, `Erreur upload image Supabase Storage : ${errText || response.status}`);
    }

    return `${CONFIG.supabase.url}/storage/v1/object/public/${bucket}/${filename}`;
  }

  // Local disk storage fallback
  if (!fs.existsSync(CONFIG.uploadsDir)) {
    fs.mkdirSync(CONFIG.uploadsDir, { recursive: true });
  }
  const fullPath = path.join(CONFIG.uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}
