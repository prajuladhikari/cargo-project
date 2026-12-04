import { ShippingDestination } from '../models/ShippingDestination.js';
import { ShippingRate } from '../models/ShippingRate.js';
import { calculateShippingEstimate, PricingCalculationError } from './pricingCalculator.js';

const serviceFlag = { international_parcel: 'internationalParcel', commercial_cargo: 'commercialCargo', domestic_delivery: 'domesticDelivery' };

async function matchingRates(destination, input, sourceType, at) {
  return ShippingRate.find({ destination: destination._id, serviceType: input.serviceType,
    deliverySpeed: input.deliverySpeed, rateSourceType: sourceType, active: true,
    effectiveFrom: { $lte: at }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: at } }] })
    .sort({ effectiveFrom: -1 }).lean();
}

function calculateFirstApplicable(rates, input) {
  const applicable = [];
  for (const rate of rates) {
    try { applicable.push(calculateShippingEstimate(rate, input)); }
    catch (error) {
      if (!(error instanceof PricingCalculationError) || !['WEIGHT_OUT_OF_RANGE', 'NO_WEIGHT_BAND', 'NO_WEIGHT_POINT'].includes(error.code)) throw error;
    }
  }
  if (applicable.length > 1) {
    const error = new Error('Multiple active rates apply to this shipment; an administrator must resolve the rate overlap');
    error.status = 409; throw error;
  }
  return applicable[0] || null;
}

export async function estimateShipping(input, at = new Date()) {
  const destination = await ShippingDestination.findOne({ countryCode: input.countryCode, active: true }).lean();
  if (!destination || !destination.services?.[serviceFlag[input.serviceType]])
    return { available: false, classification: 'quotation_required', requiresAdministratorQuotation: true,
      confirmedPayableAmount: null, reason: 'This destination or service requires an administrator quotation.' };
  const official = calculateFirstApplicable(await matchingRates(destination, input, 'friendship_official', at), input);
  if (official) return { available: true, ...official };
  const reference = calculateFirstApplicable(await matchingRates(destination, input, 'reference', at), input);
  if (reference) return { available: true, ...reference };
  return { available: false, classification: 'quotation_required', requiresAdministratorQuotation: true,
    confirmedPayableAmount: null, reason: 'No applicable official rate is available. An administrator quotation is required.' };
}

