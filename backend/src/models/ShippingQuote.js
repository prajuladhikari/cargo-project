import mongoose from 'mongoose';
import { DELIVERY_SPEEDS, QUOTE_STATUSES, SHIPPING_SERVICES } from '../utils/pricingConstants.js';

const quoteChargeSchema = new mongoose.Schema({
  code: { type: String, required: true, uppercase: true, trim: true },
  label: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, min: 0 },
}, { _id: false });

const shippingQuoteSchema = new mongoose.Schema({
  shipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Shipment', default: null, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  destinationCountry: { type: String, required: true, trim: true },
  destinationCountryCode: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z]{2}$/ },
  serviceType: { type: String, enum: SHIPPING_SERVICES, required: true },
  deliverySpeed: { type: String, enum: DELIVERY_SPEEDS, required: true },
  actualWeightKg: { type: Number, required: true, min: 0 },
  volumetricWeightKg: { type: Number, default: null, min: 0 },
  chargeableWeightKg: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z]{3}$/ },
  baseCharge: { type: Number, required: true, min: 0 },
  additionalCharges: { type: [quoteChargeSchema], default: [] },
  totalAmount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: QUOTE_STATUSES, default: 'requested', index: true },
  isConfirmed: { type: Boolean, default: false, index: true },
  validUntil: { type: Date, default: null },
  adminNotes: { type: String, default: '', trim: true, maxlength: 2000 },
  customerNotes: { type: String, default: '', trim: true, maxlength: 2000 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  confirmedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

shippingQuoteSchema.index({ user: 1, createdAt: -1 });

shippingQuoteSchema.pre('validate', function validateQuote() {
  const chargeCodes = this.additionalCharges.map((charge) => charge.code);
  if (new Set(chargeCodes).size !== chargeCodes.length) throw new Error('Quotation charge codes must be unique');
  const calculated = this.baseCharge + this.additionalCharges.reduce((sum, charge) => sum + charge.amount, 0);
  if (Math.abs(calculated - this.totalAmount) > 0.009) throw new Error('Quotation total must equal its itemized charges');
  if (this.isConfirmed && (!this.confirmedBy || !this.confirmedAt))
    throw new Error('Confirmed quotations require the administrator and confirmation timestamp');
});

export const ShippingQuote = mongoose.model('ShippingQuote', shippingQuoteSchema);

