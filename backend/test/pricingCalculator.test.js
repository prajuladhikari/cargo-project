import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateShippingEstimate, calculateVolumetricWeight, PricingCalculationError, roundChargeableWeight,
} from '../src/services/pricingCalculator.js';

const parcelRate = (overrides = {}) => ({
  _id: 'rate-1', version: 1, countryName: 'Testland', countryCode: 'TL',
  serviceType: 'international_parcel', deliverySpeed: 'Standard', currency: 'USD',
  rateSourceType: 'friendship_official', rateSourceName: 'Official test rate', pricingMethod: 'fixed_slabs',
  weightRules: { minimumKg: 0.5, maximumKg: 20, useChargeableWeight: false, volumetricDivisor: null, roundingIncrementKg: 0.5 },
  fixedSlabs: [{ minKg: 0.5, maxKg: 1, price: 10 }, { minKg: 1, maxKg: 20, price: 50 }],
  perKgTiers: [], additionalCharges: [], ...overrides,
});

describe('shipping pricing calculator', () => {
  it('preserves both parcel boundary weights and never changes the selected service', () => {
    const low = calculateShippingEstimate(parcelRate(), { actualWeightKg: 0.5 });
    const high = calculateShippingEstimate(parcelRate(), { actualWeightKg: 20 });
    assert.equal(low.baseCharge, 10); assert.equal(high.baseCharge, 50);
    assert.equal(high.serviceType, 'international_parcel');
  });

  it('uses volumetric weight only when enabled and rounds upward', () => {
    assert.equal(calculateVolumetricWeight({ lengthCm: 50, widthCm: 40, heightCm: 30, divisor: 5000 }), 12);
    assert.equal(roundChargeableWeight(12.01, 0.5), 12.5);
    const enabled = calculateShippingEstimate(parcelRate({
      weightRules: { minimumKg: 0.5, maximumKg: 20, useChargeableWeight: true, volumetricDivisor: 5000, roundingIncrementKg: 0.5 },
    }), { actualWeightKg: 2, lengthCm: 50, widthCm: 40, heightCm: 30 });
    const disabled = calculateShippingEstimate(parcelRate(), { actualWeightKg: 2, lengthCm: 100, widthCm: 100, heightCm: 100 });
    assert.equal(enabled.volumetricWeightKg, 12); assert.equal(enabled.chargeableWeightKg, 12);
    assert.equal(disabled.volumetricWeightKg, null); assert.equal(disabled.chargeableWeightKg, 2);
  });

  it('supports open-ended cargo tiers above 500 kg', () => {
    const result = calculateShippingEstimate(parcelRate({ serviceType: 'commercial_cargo', pricingMethod: 'per_kg_tiers',
      weightRules: { minimumKg: 20, maximumKg: null, useChargeableWeight: false, roundingIncrementKg: 1 }, fixedSlabs: [],
      perKgTiers: [{ minKg: 20, maxKg: 500, ratePerKg: 4, minimumCharge: 100 }, { minKg: 500, maxKg: null, ratePerKg: 3, minimumCharge: 0 }],
    }), { actualWeightKg: 750 });
    assert.equal(result.chargeableWeightKg, 750); assert.equal(result.baseCharge, 2250);
  });

  it('deduplicates selected charges and refuses duplicate configured charge codes', () => {
    const rate = parcelRate({ additionalCharges: [{ code: 'PACK', label: 'Packaging', calculationType: 'fixed', amount: 5, optional: true, active: true }] });
    const result = calculateShippingEstimate(rate, { actualWeightKg: 2, selectedAdditionalChargeCodes: ['PACK', 'PACK'] });
    assert.equal(result.additionalCharges.length, 1); assert.equal(result.estimatedTotal, 55);
    assert.throws(() => calculateShippingEstimate({ ...rate, additionalCharges: [...rate.additionalCharges, ...rate.additionalCharges] }, { actualWeightKg: 2, selectedAdditionalChargeCodes: ['PACK'] }), (error) => error instanceof PricingCalculationError && error.code === 'DUPLICATE_CHARGE');
  });

  it('keeps reference estimates non-payable and quotation-required', () => {
    const result = calculateShippingEstimate(parcelRate({ rateSourceType: 'reference' }), { actualWeightKg: 2 });
    assert.equal(result.classification, 'reference_estimate');
    assert.equal(result.requiresAdministratorQuotation, true);
    assert.equal(result.confirmedPayableAmount, null);
  });

  it('prices only published exact weight points without interpolation', () => {
    const rate = parcelRate({ rateSourceType: 'reference', pricingMethod: 'exact_weight_points', fixedSlabs: [],
      exactWeightPoints: [{ weightKg: 1, price: 2500 }, { weightKg: 5, price: 5000 }] });
    assert.equal(calculateShippingEstimate(rate, { actualWeightKg: 5 }).baseCharge, 5000);
    assert.throws(() => calculateShippingEstimate(rate, { actualWeightKg: 3 }),
      (error) => error instanceof PricingCalculationError && error.code === 'NO_WEIGHT_POINT');
  });

  it('applies per-box charges using ceiling of weight divided by capacity', () => {
    const rate = parcelRate({ serviceType: 'commercial_cargo', rateSourceType: 'reference', pricingMethod: 'per_kg_tiers',
      weightRules: { minimumKg: 20, maximumKg: null, useChargeableWeight: false, roundingIncrementKg: 0.001 }, fixedSlabs: [],
      perKgTiers: [{ minKg: 20, maxKg: null, ratePerKg: 500, minimumCharge: 0 }],
      additionalCharges: [{ code: 'BOX_CHARGE', label: 'Box', calculationType: 'per_box', amount: 1100,
        unitWeightKg: 20, optional: false, active: true }] });
    const result = calculateShippingEstimate(rate, { actualWeightKg: 21 });
    assert.equal(result.baseCharge, 10500);
    assert.equal(result.additionalCharges[0].calculatedAmount, 2200);
    assert.equal(result.estimatedTotal, 12700);
  });
});

