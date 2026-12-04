import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { HttpError } from '../utils/httpError.js';

export const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
export const SERVICE_DIR = path.join(UPLOAD_ROOT, 'services');
fs.mkdirSync(SERVICE_DIR, { recursive: true });

const ALLOWED = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, SERVICE_DIR),
  // The extension comes from the verified MIME type, never from the user's file name.
  filename: (_req, file, cb) => {
    const base = path.parse(file.originalname).name.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'service';
    cb(null, `${Date.now()}_${base}${ALLOWED[file.mimetype]}`);
  },
});

export const uploadServiceImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    ALLOWED[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Only PNG, JPG, WEBP or GIF images are allowed')),
}).single('service_image');

/** Deletes a service image, but only if it lives inside uploads/services (never anywhere else). */
export function removeServiceImage(imagePath) {
  if (!imagePath) return;
  const full = path.resolve(process.cwd(), imagePath);
  if (!full.startsWith(SERVICE_DIR + path.sep)) return;
  fs.promises.unlink(full).catch(() => {});
}
