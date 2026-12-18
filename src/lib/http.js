export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

export async function readRawBody(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new HttpError(413, 'Fichier ou requête trop volumineux (max 6 Mo).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      const raw = req.body;
      if (!raw.trim()) return { raw: '', data: {} };
      try {
        return { raw, data: JSON.parse(raw) };
      } catch {
        throw new HttpError(400, 'Corps JSON invalide.');
      }
    }
    if (Buffer.isBuffer(req.body)) {
      const raw = req.body.toString('utf8');
      if (!raw.trim()) return { raw: '', data: {} };
      try {
        return { raw, data: JSON.parse(raw) };
      } catch {
        throw new HttpError(400, 'Corps JSON invalide.');
      }
    }
    if (typeof req.body === 'object' && req.body !== null) {
      const raw = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body);
      return { raw, data: req.body };
    }
  }
  const raw = await readRawBody(req, maxBytes);
  if (!raw.trim()) return { raw: '', data: {} };
  try {
    return { raw, data: JSON.parse(raw) };
  } catch {
    throw new HttpError(400, 'Corps JSON invalide.');
  }
}

export function normalizeIvorianPhone(input) {
  const digits = String(input || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('225') && digits.length === 13) return `+${digits}`;
  if (digits.length === 10 && /^(01|05|07)/.test(digits)) return `+225${digits}`;
  if (digits.startsWith('00225') && digits.length === 15) return `+${digits.slice(2)}`;
  if (digits.length >= 8) return `+${digits}`;
  return digits;
}

export function isValidIvorianMobile(input) {
  const normalized = normalizeIvorianPhone(input);
  return /^\+225(01|05|07)\d{8}$/.test(normalized);
}

export function formatWhatsAppUrl(phone, message) {
  const digits = normalizeIvorianPhone(phone).replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
