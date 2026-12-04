import { Shipment } from '../models/Shipment.js';
import { TrackingHistory } from '../models/TrackingHistory.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { parseShipment } from '../utils/validators.js';
import { estimatedDelivery, nextTrackingId } from '../utils/tracking.js';
import { planShipmentRoute } from '../services/routePlanner.js';
import { ShippingDestination } from '../models/ShippingDestination.js';
import { estimateShipping } from '../services/pricingService.js';

// ---- customer endpoints: every query is scoped to req.user so people only see their own shipments

export const listMine = asyncHandler(async (req, res) => {
  res.json(await Shipment.find({ user: req.user._id }).populate('activeQuote').sort({ createdAt: -1 }));
});

async function calculateBookingPricing(value) {
  const domestic = value.shipmentType === 'Domestic';
  if (!domestic && !value.shippingService) return { pricingStatus: 'quotation_required', pricingEstimateSnapshot: null };
  const destination = domestic
    ? await ShippingDestination.findOne({ countryCode: 'NP', active: true, 'services.domesticDelivery': true }).lean()
    : await ShippingDestination.findOne({ countryName: value.destinationCountry, active: true }).lean();
  if (!destination) return { pricingStatus: 'quotation_required', pricingEstimateSnapshot: null };
  const estimate = await estimateShipping({ countryCode: destination.countryCode, serviceType: domestic ? 'domestic_delivery' : value.shippingService,
    deliverySpeed: value.deliveryType, actualWeightKg: value.packageWeight, lengthCm: value.packageLength,
    widthCm: value.packageWidth, heightCm: value.packageHeight,
    selectedAdditionalChargeCodes: value.selectedAdditionalChargeCodes });
  if (!estimate.available) return { pricingStatus: 'quotation_required', pricingEstimateSnapshot: null };
  const immutableSnapshot = { ...estimate }; delete immutableSnapshot.availableOptionalCharges;
  return { pricingStatus: estimate.classification, pricingEstimateSnapshot: immutableSnapshot };
}

export const create = asyncHandler(async (req, res) => {
  const { error, value } = parseShipment(req.body);
  if (error) throw new HttpError(400, error);

  // status, trackingId and estimatedDelivery are decided here, never by the client
  // A shipment booking must not depend on optional route or flight-provider
  // availability. Save the booking and let an admin refresh its route later.
  const [routeResult, pricingPlan] = await Promise.allSettled([planShipmentRoute(value), calculateBookingPricing(value)]);
  const routePlan = routeResult.status === 'fulfilled' ? routeResult.value : {
    route: [], routeDistanceKm: 0, routeDurationHours: 0, routeCalculatedBy: '', flightDataSource: 'unavailable',
  };
  if (routeResult.status === 'rejected') console.error('Shipment route planning failed:', routeResult.reason);
  if (pricingPlan.status === 'rejected') throw pricingPlan.reason;
  const shipment = await Shipment.create({
    ...value,
    ...routePlan, ...pricingPlan.value,
    user: req.user._id,
    trackingId: await nextTrackingId(),
    status: 'Pending',
    estimatedDelivery: estimatedDelivery(value.shipmentType, value.deliveryType),
  });

  await TrackingHistory.create({
    shipment: shipment._id,
    status: 'Pending',
    location: `${value.senderAddress}, ${value.originCountry}`,
    remarks: 'Shipment record created. This does not mean the parcel has been physically received.',
    occurredAt: shipment.createdAt || new Date(),
    source: 'system',
  });
  res.status(201).json(shipment);
});

export const track = asyncHandler(async (req, res) => {
  const trackingId = String(req.params.trackingId || '').trim().toUpperCase();
  const shipment = await Shipment.findOne({ trackingId, user: req.user._id }).populate('activeQuote');
  if (!shipment) throw new HttpError(404, `No shipment found with tracking ID: ${req.params.trackingId}`);

  const history = await TrackingHistory.find({ shipment: shipment._id }).sort({ createdAt: 1, _id: 1 });
  res.json({ shipment, history });
});

export const cancel = asyncHandler(async (req, res) => {
  const filter = { _id: req.params.id };
  if (req.user.role !== 'admin') filter.user = req.user._id;

  const shipment = await Shipment.findOne(filter);
  if (!shipment) throw new HttpError(404, 'Shipment not found or no permission');
  if (shipment.status === 'Delivered' && req.user.role !== 'admin')
    throw new HttpError(400, 'Delivered shipments cannot be cancelled');

  await removeShipment(shipment._id);
  res.json({ message: 'Shipment cancelled' });
});

export async function removeShipment(id) {
  await TrackingHistory.deleteMany({ shipment: id });
  await Shipment.deleteOne({ _id: id });
}
