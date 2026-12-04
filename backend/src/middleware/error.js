import mongoose from 'mongoose';
import multer from 'multer';

export const notFound = (req, res) => res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.status || 500;
  let message = err.message || 'Something went wrong';

  if (err.code === 11000) {
    status = 409;
    message = err.keyPattern?.email ? 'Email already registered. Please login.' : 'That record already exists.';
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = Object.values(err.errors)[0]?.message || 'Invalid data';
  } else if (err instanceof mongoose.Error.CastError) {
    status = 404;
    message = 'Not found';
  } else if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller' : 'Invalid upload';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON in request body';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Request body too large';
  }

  if (status >= 500) {
    console.error(err);
    // Preserve explicit upstream-provider errors so admins can diagnose API configuration,
    // quota, and coverage problems. Keep unexpected internal failures generic.
    if (!(status === 502 && /(?:AirLabs|Flight schedule provider|Live flight lookup|Could not load live flight options|Could not verify selected flight|Could not refresh flight itinerary)/i.test(message))) {
      message = 'Something went wrong on the server';
    }
  }
  res.status(status).json({ message });
}
