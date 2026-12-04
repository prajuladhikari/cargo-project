import mongoose from 'mongoose';
import { ShippingDestination } from '../models/ShippingDestination.js';
import { ShippingRate } from '../models/ShippingRate.js';
import { ShippingRateAudit } from '../models/ShippingRateAudit.js';
import { ShippingQuote } from '../models/ShippingQuote.js';
import { User } from '../models/User.js';
import { Shipment } from '../models/Shipment.js';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { parseDestination, parseRate, parseRatePatch } from '../utils/pricingValidators.js';

const duplicate = (error, message) => { if (error?.code === 11000) throw new HttpError(409, message); throw error; };
const snapshot = (doc) => { const value = doc.toObject ? doc.toObject() : doc; delete value.updatedAt; return value; };
const changedFields = (before, after) => Object.keys(after).filter((key) => JSON.stringify(before?.[key]) !== JSON.stringify(after[key]));
async function audit(rate, action, previousRate, newRate, req, reason = '') {
  await ShippingRateAudit.create({ rate: rate._id, action, previousRate, newRate,
    changedFields: changedFields(previousRate, newRate), administrator: req.user._id,
    administratorSnapshot: { name: req.user.name, email: req.user.email }, reason });
}

export const listDestinations = asyncHandler(async (_req, res) => res.json(await ShippingDestination.find().sort({ countryName: 1 })));
export const addDestination = asyncHandler(async (req, res) => {
  const { error, value } = parseDestination(req.body); if (error) throw new HttpError(400, error);
  try { const item = await ShippingDestination.create({ ...value, createdBy: req.user._id, updatedBy: req.user._id }); res.status(201).json(item); }
  catch (failure) { duplicate(failure, 'Destination country already exists'); }
});
export const updateDestination = asyncHandler(async (req, res) => {
  const { error, value } = parseDestination(req.body, true); if (error) throw new HttpError(400, error);
  const item = await ShippingDestination.findByIdAndUpdate(req.params.id, { ...value, updatedBy: req.user._id }, { new: true, runValidators: true });
  if (!item) throw new HttpError(404, 'Shipping destination not found'); res.json(item);
});

export const listRates = asyncHandler(async (req, res) => {
  const query = {}; for (const key of ['destination', 'serviceType', 'deliverySpeed', 'rateSourceType'])
    if (typeof req.query[key] === 'string' && req.query[key]) query[key] = req.query[key];
  if (req.query.active === 'true' || req.query.active === 'false') query.active = req.query.active === 'true';
  res.json(await ShippingRate.find(query).populate('destination', 'countryCode countryName').sort({ createdAt: -1 }));
});
export const addRate = asyncHandler(async (req, res) => {
  const { error, value } = parseRate(req.body); if (error) throw new HttpError(400, error);
  const destination = await ShippingDestination.findById(value.destination); if (!destination) throw new HttpError(400, 'Shipping destination not found');
  delete value.replacementReason;
  const item = await ShippingRate.create({ ...value, countryCode: destination.countryCode, countryName: destination.countryName,
    createdBy: req.user._id, updatedBy: req.user._id });
  await audit(item, 'created', null, snapshot(item), req, req.body.changeReason); res.status(201).json(item);
});
export const updateRate = asyncHandler(async (req, res) => {
  const { error, value } = parseRatePatch(req.body); if (error) throw new HttpError(400, error);
  const item = await ShippingRate.findById(req.params.id); if (!item) throw new HttpError(404, 'Shipping rate not found');
  const before = snapshot(item); const reason = value.changeReason; delete value.changeReason;
  Object.assign(item, value, { updatedBy: req.user._id }); await item.save();
  const after = snapshot(item); let action = 'updated'; if ('active' in value) action = value.active ? 'activated' : 'deactivated';
  await audit(item, action, before, after, req, reason); res.json(item);
});
export const replaceRate = asyncHandler(async (req, res) => {
  const { error, value } = parseRate(req.body, { replacement: true }); if (error) throw new HttpError(400, error);
  const previous = await ShippingRate.findById(req.params.id); if (!previous) throw new HttpError(404, 'Shipping rate not found');
  if (String(previous.destination) !== value.destination) throw new HttpError(400, 'Replacement must use the same destination');
  const destination = await ShippingDestination.findById(value.destination); if (!destination) throw new HttpError(400, 'Shipping destination not found');
  const reason = value.replacementReason; delete value.replacementReason;
  const priorSnapshot = snapshot(previous); previous.active = false; previous.effectiveTo = new Date(); previous.updatedBy = req.user._id; await previous.save();
  const replacement = await ShippingRate.create({ ...value, countryCode: destination.countryCode, countryName: destination.countryName,
    version: previous.version + 1, replacesRate: previous._id, createdBy: req.user._id, updatedBy: req.user._id });
  await audit(previous, 'replaced', priorSnapshot, snapshot(previous), req, reason);
  await audit(replacement, 'created', null, snapshot(replacement), req, reason); res.status(201).json(replacement);
});
export const rateHistory = asyncHandler(async (req, res) => {
  res.json(await ShippingRateAudit.find({ rate: req.params.id }).populate('administrator', 'name email').sort({ changedAt: -1 }));
});

const quotePayload = async (body, req, existing = null) => {
  const shipment = body.shipment ? await Shipment.findById(body.shipment) : null;
  if (body.shipment && !shipment) throw new HttpError(400, 'Shipment not found');
  const userId = shipment?.user || body.user; if (!mongoose.isValidObjectId(userId) || !await User.exists({ _id: userId })) throw new HttpError(400, 'Customer not found');
  const charges = Array.isArray(body.additionalCharges) ? body.additionalCharges.map((x) => ({ code: String(x.code || '').trim().toUpperCase(), label: String(x.label || '').trim(), amount: Number(x.amount) })) : [];
  const baseCharge = Number(body.baseCharge); const totalAmount = baseCharge + charges.reduce((sum, x) => sum + x.amount, 0);
  if (!Number.isFinite(baseCharge) || baseCharge < 0 || charges.some((x) => !x.code || !x.label || !Number.isFinite(x.amount) || x.amount < 0)) throw new HttpError(400, 'Invalid quotation charges');
  return { ...(existing || {}), shipment: shipment?._id || null, user: userId, destinationCountry: String(body.destinationCountry || shipment?.destinationCountry || '').trim(), destinationCountryCode: String(body.destinationCountryCode || '').trim().toUpperCase(), serviceType: body.serviceType,
    deliverySpeed: body.deliverySpeed, actualWeightKg: Number(body.actualWeightKg ?? shipment?.packageWeight), volumetricWeightKg: body.volumetricWeightKg == null ? null : Number(body.volumetricWeightKg), chargeableWeightKg: Number(body.chargeableWeightKg), currency: String(body.currency || '').trim().toUpperCase(), baseCharge, additionalCharges: charges, totalAmount,
    status: body.status || 'draft', isConfirmed: body.isConfirmed === true, validUntil: body.validUntil ? new Date(body.validUntil) : null,
    adminNotes: String(body.adminNotes || '').trim(), customerNotes: String(body.customerNotes || '').trim(), createdBy: req.user._id,
    ...(body.isConfirmed === true ? { confirmedBy: req.user._id, confirmedAt: new Date() } : {}) };
};
export const listQuotes = asyncHandler(async (_req, res) => res.json(await ShippingQuote.find().populate('user', 'name email').sort({ createdAt: -1 })));
export const addQuote = asyncHandler(async (req, res) => {
  const quote = await ShippingQuote.create(await quotePayload(req.body, req));
  if (quote.shipment) await Shipment.findByIdAndUpdate(quote.shipment, { activeQuote: quote._id, pricingStatus: 'quote_sent' });
  res.status(201).json(quote);
});
export const updateQuote = asyncHandler(async (req, res) => {
  const item = await ShippingQuote.findById(req.params.id); if (!item) throw new HttpError(404, 'Quotation not found');
  if (item.isConfirmed) throw new HttpError(409, 'Confirmed quotations are immutable');
  Object.assign(item, await quotePayload(req.body, req)); await item.save(); res.json(item);
});
export const confirmQuote = asyncHandler(async (req, res) => {
  const quote = await ShippingQuote.findById(req.params.id); if (!quote) throw new HttpError(404, 'Quotation not found');
  if (quote.isConfirmed) throw new HttpError(409, 'Quotation is already confirmed');
  if (!quote.shipment) throw new HttpError(400, 'Quotation is not linked to a shipment');
  quote.isConfirmed = true; quote.status = 'accepted'; quote.confirmedBy = req.user._id; quote.confirmedAt = new Date();
  await quote.save();
  const shipment = await Shipment.findById(quote.shipment); if (!shipment) throw new HttpError(404, 'Shipment not found');
  shipment.activeQuote = quote._id; shipment.pricingStatus = 'confirmed';
  shipment.confirmedPricingSnapshot = { confirmationType: 'manual_quotation', quoteId: quote._id,
    currency: quote.currency, baseCharge: quote.baseCharge, additionalCharges: quote.additionalCharges,
    payableTotal: quote.totalAmount, confirmedBy: req.user._id, confirmedAt: quote.confirmedAt,
    validUntil: quote.validUntil, notes: quote.adminNotes };
  await shipment.save(); res.json({ message: 'Manual quotation confirmed as payable', quote, shipment });
});

