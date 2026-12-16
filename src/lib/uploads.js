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

export function saveBase64Image(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new HttpError(400, 'Image manquante.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new HttpError(400, 'Format image non supporté. Utilisez JPG, PNG ou WebP.');
  }
  const mime = match[1];
  const ext = ALLOWED_MIME[mime];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

  if (buffer.length > 4 * 1024 * 1024) {
    throw new HttpError(413, 'Image trop lourde (maximum 4 Mo).');
  }

  if (!fs.existsSync(CONFIG.uploadsDir)) {
    fs.mkdirSync(CONFIG.uploadsDir, { recursive: true });
  }

  const filename = `img-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const fullPath = path.join(CONFIG.uploadsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}
