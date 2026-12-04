import mongoose from 'mongoose';
import {
  CHARGE_TYPES, DELIVERY_SPEEDS, PRICING_METHODS, RATE_SOURCE_TYPES, SHIPPING_SERVICES,
} from '../utils/pricingConstants.js';

const fixedSlabSchema = new mongoose.Schema({
  minKg: { type: Number, required: true, min: 0 },
  maxKg: { type: Number, required: true, min: 0 },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const perKgTierSchema = new mongoose.Schema({
  minKg: { type: Number, required: true, min: 0 },
  maxKg: { type: Number, default: null, min: 0 },
  ratePerKg: { type: Number, required: true, min: 0 },
  minimumCharge: { type: Number, default: 0, min: 0 },
}, { _id: false });

const exactWeightPointSchema = new mongoose.Schema({
  weightKg: { type: Number, required: true, min: 0.001 },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const additionalChargeSchema = new mongoose.Schema({
  code: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z0-9_]{2,40}$/ },
  label: { type: String, required: true, trim: true, maxlength: 100 },
  calculationType: { type: String, enum: CHARGE_TYPES, required: true },
  amount: { type: Number, required: true, min: 0 },
  unitWeightKg: { type: Number, default: null, min: 0.001 },
  optional: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
}, { _id: false });

const shippingRateSchema = new mongoose.Schema({
  destination: { type: mongoose.Schema.Types.ObjectId, ref: 'ShippingDestination', required: true, index: true },
  countryCode: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z]{2}$/ },
  countryName: { type: String, required: true, trim: true },
  serviceType: { type: String, enum: SHIPPING_SERVICES, required: true, index: true },
  deliverySpeed: { type: String, enum: DELIVERY_SPEEDS, required: true, index: true },
  currency: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z]{3}$/ },
  rateSourceType: { type: String, enum: RATE_SOURCE_TYPES, required: true, index: true },
  rateSourceName: { type: String, required: true, trim: true, maxlength: 200 },
  sourceReference: { type: String, default: '', trim: true, maxlength: 500 },
  sourceCapturedAt: { type: Date, default: null },
  // Undefined keeps non-imported rates out of the sparse idempotency index.
  importKey: { type: String, trim: true, maxlength: 200 },
  notes: { type: String, default: '', trim: true, maxlength: 2000 },
  effectiveFrom: { type: Date, default: null, index: true },
  effectiveTo: { type: Date, default: null, index: true },
  active: { type: Boolean, default: false, index: true },
  weightRules: {
    _id: false,
    minimumKg: { type: Number, required: true, min: 0 },
    maximumKg: { type: Number, default: null, min: 0 },
    useChargeableWeight: { type: Boolean, default: true },
    volumetricDivisor: { type: Number, default: null, min: 0 },
    roundingIncrementKg: { type: Number, default: 0.5, min: 0.001 },
  },
  pricingMethod: { type: String, enum: PRICING_METHODS, required: true },
  fixedSlabs: { type: [fixedSlabSchema], default: [] },
  exactWeightPoints: { type: [exactWeightPointSchema], default: [] },
  perKgTiers: { type: [perKgTierSchema], default: [] },
  additionalCharges: { type: [additionalChargeSchema], default: [] },
  version: { type: Number, required: true, default: 1, min: 1 },
  replacesRate: { type: mongoose.Schema.Types.ObjectId, ref: 'ShippingRate', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true, versionKey: false });

shippingRateSchema.index({
  destination: 1, serviceType: 1, deliverySpeed: 1, rateSourceType: 1, active: 1,
  effectiveFrom: -1,
});
shippingRateSchema.index({ importKey: 1 }, { unique: true, sparse: true });

function validateBands(bands, label) {
  const sorted = [...bands].sort((a, b) => a.minKg - b.minKg);
  for (let index = 0; index < sorted.length; index += 1) {
    const band = sorted[index];
    if (band.maxKg != null && band.maxKg <= band.minKg)
      throw new Error(`${label} maximum weight must be greater than minimum weight`);
    if (index && sorted[index - 1].maxKg == null)
      throw new Error(`Only the final ${label} may be open-ended`);
    if (index && band.minKg < sorted[index - 1].maxKg)
      throw new Error(`${label} weight ranges must not overlap`);
  }
}

shippingRateSchema.pre('validate', function validateRate() {
  if ((this.active || this.rateSourceType === 'friendship_official') && !this.effectiveFrom)
    throw new Error('Active and official rates require an effective start date');
  if (this.effectiveTo && this.effectiveTo <= this.effectiveFrom)
    throw new Error('effectiveTo must be after effectiveFrom');
  if (this.weightRules.maximumKg != null && this.weightRules.maximumKg < this.weightRules.minimumKg)
    throw new Error('maximumKg must be greater than or equal to minimumKg');
  if (this.weightRules.useChargeableWeight && !(this.weightRules.volumetricDivisor > 0))
    throw new Error('A positive volumetric divisor is required when chargeable weight is enabled');
  if (this.serviceType === 'international_parcel' &&
      (this.weightRules.minimumKg < 0.5 || this.weightRules.maximumKg == null || this.weightRules.maximumKg > 20))
    throw new Error('International parcel rates must remain within 0.5 kg to 20 kg');
  if (this.serviceType === 'commercial_cargo' && this.weightRules.minimumKg < 20)
    throw new Error('Commercial cargo rates must start at 20 kg or above');
  if (this.pricingMethod === 'fixed_slabs') {
    if (!this.fixedSlabs.length || this.perKgTiers.length || this.exactWeightPoints.length) throw new Error('Fixed-slab rates require slabs only');
    validateBands(this.fixedSlabs, 'slab');
  } else if (this.pricingMethod === 'exact_weight_points') {
    if (!this.exactWeightPoints.length || this.fixedSlabs.length || this.perKgTiers.length)
      throw new Error('Exact-point rates require weight points only');
    const weights = this.exactWeightPoints.map((point) => point.weightKg);
    if (new Set(weights).size !== weights.length) throw new Error('Exact weight points must be unique');
  } else {
    if (!this.perKgTiers.length || this.fixedSlabs.length || this.exactWeightPoints.length) throw new Error('Per-kg rates require tiers only');
    validateBands(this.perKgTiers, 'tier');
  }
  for (const charge of this.additionalCharges)
    if (charge.calculationType === 'per_box' && !(charge.unitWeightKg > 0)) throw new Error('Per-box charges require a positive box capacity');
  const codes = this.additionalCharges.map((charge) => charge.code);
  if (new Set(codes).size !== codes.length) throw new Error('Additional charge codes must be unique within a rate');
});

export const ShippingRate = mongoose.model('ShippingRate', shippingRateSchema);

