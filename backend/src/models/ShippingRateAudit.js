import mongoose from 'mongoose';
import { RATE_AUDIT_ACTIONS } from '../utils/pricingConstants.js';

const shippingRateAuditSchema = new mongoose.Schema({
  rate: { type: mongoose.Schema.Types.ObjectId, ref: 'ShippingRate', required: true, index: true },
  action: { type: String, enum: RATE_AUDIT_ACTIONS, required: true, index: true },
  previousRate: { type: mongoose.Schema.Types.Mixed, default: null },
  newRate: { type: mongoose.Schema.Types.Mixed, default: null },
  changedFields: { type: [String], default: [] },
  administrator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  administratorSnapshot: {
    _id: false,
    name: { type: String, required: true },
    email: { type: String, required: true },
  },
  reason: { type: String, default: '', trim: true, maxlength: 1000 },
  changedAt: { type: Date, required: true, default: Date.now, immutable: true, index: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

shippingRateAuditSchema.index({ rate: 1, changedAt: -1 });

export const ShippingRateAudit = mongoose.model('ShippingRateAudit', shippingRateAuditSchema);

