import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';

export const signToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

/** Requires a valid "Authorization: Bearer <token>" header and loads the user from the database. */
export const protect = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Please login to continue.');

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new HttpError(401, 'Your session has expired. Please login again.');
  }

  // Looking the user up each time means deleted accounts lose access immediately.
  const user = await User.findById(payload.id);
  if (!user) throw new HttpError(401, 'Account no longer exists.');
  req.user = user;
  next();
});

export const adminOnly = (req, _res, next) => {
  if (req.user?.role !== 'admin') return next(new HttpError(403, 'Access denied'));
  next();
};
