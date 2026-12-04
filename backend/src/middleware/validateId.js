import mongoose from 'mongoose';
import { HttpError } from '../utils/httpError.js';

/** Rejects malformed ids with 404 before they reach the database. Usage: router.get('/:id', validateId(), …) */
export const validateId = (param = 'id') => (req, _res, next) =>
  mongoose.isValidObjectId(req.params[param]) ? next() : next(new HttpError(404, 'Not found'));
