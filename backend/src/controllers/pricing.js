import { ShippingDestination } from '../models/ShippingDestination.js';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { parseEstimateRequest } from '../utils/pricingValidators.js';
import { estimateShipping } from '../services/pricingService.js';

export const listDestinations = asyncHandler(async (_req, res) => {
  res.json(await ShippingDestination.find({ active: true }, 'countryCode countryName services').sort({ countryName: 1 }).lean());
});

export const estimate = asyncHandler(async (req, res) => {
  const { error, value } = parseEstimateRequest(req.body);
  if (error) throw new HttpError(400, error);
  try { res.json(await estimateShipping(value)); }
  catch (calculationError) {
    if (calculationError.status) throw new HttpError(calculationError.status, calculationError.message);
    if (calculationError.code) throw new HttpError(400, calculationError.message);
    throw calculationError;
  }
});

