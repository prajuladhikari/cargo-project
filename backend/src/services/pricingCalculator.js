export class PricingCalculationError extends Error {
  constructor(code, message) { super(message); this.name = 'PricingCalculationError'; this.code = code; }
}

const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const weight = (value) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const finitePositive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;

function selectBand(bands, chargeableWeightKg) {
  const sorted = [...bands].sort((a, b) => a.minKg - b.minKg);
  return sorted.find((band, index) => {
    const aboveMinimum = index === 0 ? chargeableWeightKg >= band.minKg : chargeableWeightKg > band.minKg;
    return aboveMinimum && (band.maxKg == null || chargeableWeightKg <= band.maxKg);
  });
}

export function calculateVolumetricWeight({ lengthCm, widthCm, heightCm, divisor }) {
  if (![lengthCm, widthCm, heightCm, divisor].every(finitePositive))
    throw new PricingCalculationError('INVALID_DIMENSIONS', 'Positive length, width, height and volumetric divisor are required');
  return weight(Number(lengthCm) * Number(widthCm) * Number(heightCm) / Number(divisor));
}

export function roundChargeableWeight(value, increment = 0.5) {
  if (!finitePositive(value) || !finitePositive(increment))
    throw new PricingCalculationError('INVALID_WEIGHT_ROUNDING', 'Weight and rounding increment must be positive');
  return weight(Math.ceil((Number(value) - 1e-10) / Number(increment)) * Number(increment));
}

function progressiveCharge(tiers, chargeableWeightKg) {
  const sorted = [...tiers].sort((a, b) => a.minKg - b.minKg);
  let total = 0;
  let lowerBoundary = 0;
  for (const tier of sorted) {
    if (chargeableWeightKg <= lowerBoundary) break;
    const upperBoundary = tier.maxKg == null ? chargeableWeightKg : Math.min(chargeableWeightKg, tier.maxKg);
    const billable = Math.max(0, upperBoundary - lowerBoundary);
    total += billable * tier.ratePerKg;
    lowerBoundary = tier.maxKg ?? chargeableWeightKg;
  }
  const containingTier = selectBand(sorted, chargeableWeightKg);
  return { total: Math.max(total, containingTier?.minimumCharge || 0), tier: containingTier };
}

function calculateBase(rate, chargeableWeightKg) {
  if (rate.pricingMethod === 'exact_weight_points') {
    const point = (rate.exactWeightPoints || []).find((item) => Math.abs(item.weightKg - chargeableWeightKg) < 1e-9);
    if (!point) throw new PricingCalculationError('NO_WEIGHT_POINT', 'No published price exists for this exact weight');
    return { baseCharge: point.price, appliedBand: { exactWeightKg: point.weightKg, fixedPrice: point.price } };
  }
  if (rate.pricingMethod === 'fixed_slabs') {
    const slab = selectBand(rate.fixedSlabs || [], chargeableWeightKg);
    if (!slab) throw new PricingCalculationError('NO_WEIGHT_BAND', 'No fixed price slab covers this weight');
    return { baseCharge: slab.price, appliedBand: { minKg: slab.minKg, maxKg: slab.maxKg, fixedPrice: slab.price } };
  }
  if (rate.pricingMethod === 'per_kg_tiers') {
    const tier = selectBand(rate.perKgTiers || [], chargeableWeightKg);
    if (!tier) throw new PricingCalculationError('NO_WEIGHT_BAND', 'No per-kg tier covers this weight');
    return { baseCharge: Math.max(chargeableWeightKg * tier.ratePerKg, tier.minimumCharge || 0),
      appliedBand: { minKg: tier.minKg, maxKg: tier.maxKg, ratePerKg: tier.ratePerKg, minimumCharge: tier.minimumCharge || 0 } };
  }
  if (rate.pricingMethod === 'progressive_tiers') {
    const result = progressiveCharge(rate.perKgTiers || [], chargeableWeightKg);
    if (!result.tier) throw new PricingCalculationError('NO_WEIGHT_BAND', 'No progressive tier covers this weight');
    return { baseCharge: result.total, appliedBand: { minKg: result.tier.minKg, maxKg: result.tier.maxKg,
      ratePerKg: result.tier.ratePerKg, minimumCharge: result.tier.minimumCharge || 0 } };
  }
  throw new PricingCalculationError('INVALID_PRICING_METHOD', 'Unsupported pricing method');
}

function calculateCharges(rate, selectedCodes, chargeableWeightKg, baseCharge) {
  const selected = new Set((selectedCodes || []).map((code) => String(code).trim().toUpperCase()));
  const configured = new Map();
  for (const charge of rate.additionalCharges || []) {
    const code = String(charge.code).toUpperCase();
    if (configured.has(code)) throw new PricingCalculationError('DUPLICATE_CHARGE', `Charge ${code} is configured more than once`);
    configured.set(code, charge);
  }
  for (const code of selected) if (!configured.has(code) || !configured.get(code).optional || !configured.get(code).active)
    throw new PricingCalculationError('INVALID_OPTIONAL_CHARGE', `Optional charge ${code} is not available`);
  const applied = [];
  for (const [code, charge] of configured) {
    if (!charge.active || (charge.optional && !selected.has(code))) continue;
    let calculatedAmount;
    if (charge.calculationType === 'fixed') calculatedAmount = charge.amount;
    else if (charge.calculationType === 'per_kg') calculatedAmount = charge.amount * chargeableWeightKg;
    else if (charge.calculationType === 'per_box') calculatedAmount = charge.amount * Math.ceil(chargeableWeightKg / charge.unitWeightKg);
    else if (charge.calculationType === 'percentage') calculatedAmount = baseCharge * charge.amount / 100;
    else throw new PricingCalculationError('INVALID_CHARGE_TYPE', `Unsupported charge type for ${code}`);
    applied.push({ code, label: charge.label, calculationType: charge.calculationType,
      configuredValue: charge.amount, calculatedAmount: money(calculatedAmount) });
  }
  return applied;
}

export function calculateShippingEstimate(rate, input) {
  if (!rate || !rate.weightRules) throw new PricingCalculationError('INVALID_RATE', 'A complete shipping rate is required');
  if (!finitePositive(input.actualWeightKg)) throw new PricingCalculationError('INVALID_WEIGHT', 'Actual weight must be positive');
  const actualWeightKg = weight(Number(input.actualWeightKg));
  let volumetricWeightKg = null;
  if (rate.weightRules.useChargeableWeight) {
    volumetricWeightKg = calculateVolumetricWeight({ lengthCm: input.lengthCm, widthCm: input.widthCm,
      heightCm: input.heightCm, divisor: rate.weightRules.volumetricDivisor });
  }
  const rawChargeableWeight = rate.weightRules.useChargeableWeight
    ? Math.max(actualWeightKg, volumetricWeightKg) : actualWeightKg;
  // Published exact points must match the submitted weight itself; rounding
  // must never turn an unsupported weight into a listed point.
  const chargeableWeightKg = rate.pricingMethod === 'exact_weight_points'
    ? actualWeightKg : roundChargeableWeight(rawChargeableWeight, rate.weightRules.roundingIncrementKg);
  if (chargeableWeightKg < rate.weightRules.minimumKg ||
      (rate.weightRules.maximumKg != null && chargeableWeightKg > rate.weightRules.maximumKg))
    throw new PricingCalculationError('WEIGHT_OUT_OF_RANGE', 'Weight is outside the selected service rate');
  const { baseCharge: rawBase, appliedBand } = calculateBase(rate, chargeableWeightKg);
  const baseCharge = money(rawBase);
  const additionalCharges = calculateCharges(rate, input.selectedAdditionalChargeCodes, chargeableWeightKg, baseCharge);
  const estimatedTotal = money(baseCharge + additionalCharges.reduce((sum, charge) => sum + charge.calculatedAmount, 0));
  const reference = rate.rateSourceType === 'reference';
  return {
    classification: reference ? 'reference_estimate' : 'official_estimate',
    requiresAdministratorQuotation: reference,
    requiresAdministratorConfirmation: true,
    confirmedPayableAmount: null,
    rateId: rate._id ? String(rate._id) : null,
    rateVersion: rate.version || 1,
    rateSourceType: rate.rateSourceType,
    rateSourceName: rate.rateSourceName,
    destinationCountry: rate.countryName,
    destinationCountryCode: rate.countryCode,
    serviceType: rate.serviceType,
    deliverySpeed: rate.deliverySpeed,
    currency: rate.currency,
    pricingMethod: rate.pricingMethod,
    actualWeightKg,
    volumetricWeightKg,
    chargeableWeightKg,
    volumetricDivisor: rate.weightRules.useChargeableWeight ? rate.weightRules.volumetricDivisor : null,
    roundingIncrementKg: rate.weightRules.roundingIncrementKg,
    appliedBand,
    baseCharge,
    additionalCharges,
    availableOptionalCharges: (rate.additionalCharges || []).filter((charge) => charge.active && charge.optional)
      .map((charge) => ({ code: charge.code, label: charge.label, calculationType: charge.calculationType, amount: charge.amount })),
    estimatedTotal,
    calculatedAt: new Date(),
    disclaimer: reference
      ? 'Indicative reference rate only. An administrator quotation is required.'
      : 'Estimated Friendship Export shipping price. Administrator confirmation is required before payment.',
  };
}

