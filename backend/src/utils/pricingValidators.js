import {
  CHARGE_TYPES, DELIVERY_SPEEDS, PRICING_METHODS, RATE_SOURCE_TYPES, SHIPPING_SERVICES,
} from './pricingConstants.js';

const text = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const number = (value) => value === '' || value == null ? NaN : Number(value);
const boolean = (value, fallback = false) => value === undefined ? fallback : value === true;
const date = (value) => { const parsed = new Date(value); return Number.isNaN(+parsed) ? null : parsed; };

export function parseEstimateRequest(body = {}) {
  const value = {
    countryCode: text(body.countryCode, 2).toUpperCase(),
    serviceType: text(body.serviceType, 40), deliverySpeed: text(body.deliverySpeed, 30),
    actualWeightKg: number(body.actualWeightKg),
    lengthCm: body.lengthCm == null || body.lengthCm === '' ? null : number(body.lengthCm),
    widthCm: body.widthCm == null || body.widthCm === '' ? null : number(body.widthCm),
    heightCm: body.heightCm == null || body.heightCm === '' ? null : number(body.heightCm),
    selectedAdditionalChargeCodes: Array.isArray(body.selectedAdditionalChargeCodes)
      ? [...new Set(body.selectedAdditionalChargeCodes.filter((x) => typeof x === 'string').map((x) => x.trim().toUpperCase()))].slice(0, 30) : [],
  };
  if (!/^[A-Z]{2}$/.test(value.countryCode)) return { error: 'Invalid destination country code' };
  if (!SHIPPING_SERVICES.includes(value.serviceType)) return { error: 'Invalid shipping service' };
  if (!DELIVERY_SPEEDS.includes(value.deliverySpeed)) return { error: 'Invalid delivery speed' };
  if (!Number.isFinite(value.actualWeightKg) || value.actualWeightKg <= 0 || value.actualWeightKg > 100000)
    return { error: 'Invalid actual weight' };
  const dimensions = [value.lengthCm, value.widthCm, value.heightCm];
  if (dimensions.some((x) => x != null) && dimensions.some((x) => !Number.isFinite(x) || x <= 0 || x > 1000))
    return { error: 'Provide all three dimensions between 0.1 and 1000 cm, or leave all three blank' };
  return { value };
}

export function parseDestination(body = {}, partial = false) {
  const value = {};
  if (!partial || body.countryCode !== undefined) value.countryCode = text(body.countryCode, 2).toUpperCase();
  if (!partial || body.countryName !== undefined) value.countryName = text(body.countryName, 100);
  if (!partial || body.services !== undefined) value.services = {
    internationalParcel: body.services?.internationalParcel === true,
    commercialCargo: body.services?.commercialCargo === true,
    domesticDelivery: body.services?.domesticDelivery === true,
  };
  if (!partial || body.active !== undefined) value.active = boolean(body.active, true);
  if (!partial || body.notes !== undefined) value.notes = text(body.notes, 1000);
  if ('countryCode' in value && !/^[A-Z]{2}$/.test(value.countryCode)) return { error: 'Country code must contain two letters' };
  if ('countryName' in value && !value.countryName) return { error: 'Country name is required' };
  if (partial && !Object.keys(value).length) return { error: 'No destination changes supplied' };
  return { value };
}

const parseCharges = (charges) => Array.isArray(charges) ? charges.slice(0, 50).map((item) => ({
  code: text(item?.code, 40).toUpperCase(), label: text(item?.label, 100),
  calculationType: text(item?.calculationType, 30), amount: number(item?.amount),
  unitWeightKg: item?.unitWeightKg == null || item.unitWeightKg === '' ? null : number(item.unitWeightKg),
  optional: item?.optional === true, active: item?.active !== false,
})) : [];
const parseSlabs = (slabs) => Array.isArray(slabs) ? slabs.slice(0, 100).map((item) => ({
  minKg: number(item?.minKg), maxKg: number(item?.maxKg), price: number(item?.price),
})) : [];
const parseTiers = (tiers) => Array.isArray(tiers) ? tiers.slice(0, 100).map((item) => ({
  minKg: number(item?.minKg), maxKg: item?.maxKg == null || item.maxKg === '' ? null : number(item.maxKg),
  ratePerKg: number(item?.ratePerKg), minimumCharge: item?.minimumCharge == null || item.minimumCharge === '' ? 0 : number(item.minimumCharge),
})) : [];
const parsePoints = (points) => Array.isArray(points) ? points.slice(0, 100).map((item) => ({
  weightKg: number(item?.weightKg), price: number(item?.price),
})) : [];

export function parseRate(body = {}, { replacement = false } = {}) {
  const value = {
    destination: text(body.destination, 30), serviceType: text(body.serviceType, 40),
    deliverySpeed: text(body.deliverySpeed, 30), currency: text(body.currency, 3).toUpperCase(),
    rateSourceType: text(body.rateSourceType, 40), rateSourceName: text(body.rateSourceName, 200),
    sourceReference: text(body.sourceReference, 500), sourceCapturedAt: body.sourceCapturedAt ? date(body.sourceCapturedAt) : null,
    notes: text(body.notes, 2000),
    effectiveFrom: date(body.effectiveFrom), effectiveTo: body.effectiveTo ? date(body.effectiveTo) : null,
    active: body.active === true,
    weightRules: {
      minimumKg: number(body.weightRules?.minimumKg),
      maximumKg: body.weightRules?.maximumKg == null || body.weightRules.maximumKg === '' ? null : number(body.weightRules.maximumKg),
      useChargeableWeight: body.weightRules?.useChargeableWeight === true,
      volumetricDivisor: body.weightRules?.volumetricDivisor == null || body.weightRules.volumetricDivisor === '' ? null : number(body.weightRules.volumetricDivisor),
      roundingIncrementKg: number(body.weightRules?.roundingIncrementKg),
    },
    pricingMethod: text(body.pricingMethod, 40), fixedSlabs: parseSlabs(body.fixedSlabs), exactWeightPoints: parsePoints(body.exactWeightPoints),
    perKgTiers: parseTiers(body.perKgTiers), additionalCharges: parseCharges(body.additionalCharges),
    replacementReason: replacement ? text(body.replacementReason, 1000) : undefined,
  };
  if (!value.destination) return { error: 'Destination is required' };
  if (!SHIPPING_SERVICES.includes(value.serviceType)) return { error: 'Invalid shipping service' };
  if (!DELIVERY_SPEEDS.includes(value.deliverySpeed)) return { error: 'Invalid delivery speed' };
  if (!/^[A-Z]{3}$/.test(value.currency)) return { error: 'Currency must use a three-letter code' };
  if (!RATE_SOURCE_TYPES.includes(value.rateSourceType) || !value.rateSourceName) return { error: 'Valid rate source details are required' };
  if ((value.active || value.rateSourceType === 'friendship_official') && !value.effectiveFrom || body.effectiveTo && !value.effectiveTo) return { error: 'Invalid effective date' };
  if (body.sourceCapturedAt && !value.sourceCapturedAt) return { error: 'Invalid source capture date' };
  if (!PRICING_METHODS.includes(value.pricingMethod)) return { error: 'Invalid pricing method' };
  const numeric = [value.weightRules.minimumKg, value.weightRules.roundingIncrementKg];
  if (numeric.some((x) => !Number.isFinite(x)) || value.weightRules.maximumKg !== null && !Number.isFinite(value.weightRules.maximumKg))
    return { error: 'Invalid weight rules' };
  if (value.weightRules.useChargeableWeight && !(value.weightRules.volumetricDivisor > 0)) return { error: 'A volumetric divisor is required' };
  if (value.fixedSlabs.some((x) => ![x.minKg, x.maxKg, x.price].every(Number.isFinite)) ||
      value.perKgTiers.some((x) => ![x.minKg, x.ratePerKg, x.minimumCharge].every(Number.isFinite) || x.maxKg !== null && !Number.isFinite(x.maxKg)))
    return { error: 'Invalid slab or tier values' };
  if (value.exactWeightPoints.some((x) => ![x.weightKg, x.price].every(Number.isFinite))) return { error: 'Invalid exact weight point' };
  if (value.additionalCharges.some((x) => !x.code || !x.label || !CHARGE_TYPES.includes(x.calculationType) || !Number.isFinite(x.amount)
      || x.calculationType === 'per_box' && !(x.unitWeightKg > 0)))
    return { error: 'Invalid additional charge' };
  return { value };
}

export function parseRatePatch(body = {}) {
  const allowed = ['active', 'effectiveTo', 'notes', 'sourceReference'];
  const value = {};
  for (const key of allowed) if (body[key] !== undefined) {
    if (key === 'active') value.active = body.active === true;
    else if (key === 'effectiveTo') { value.effectiveTo = body.effectiveTo ? date(body.effectiveTo) : null; if (body.effectiveTo && !value.effectiveTo) return { error: 'Invalid effective end date' }; }
    else value[key] = text(body[key], key === 'notes' ? 2000 : 500);
  }
  value.changeReason = text(body.changeReason, 1000);
  if (!Object.keys(value).some((x) => x !== 'changeReason')) return { error: 'No supported rate changes supplied' };
  return { value };
}

