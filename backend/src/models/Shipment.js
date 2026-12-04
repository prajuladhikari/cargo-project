import mongoose from 'mongoose';
import {
  DELIVERY_TYPES, PACKAGE_TYPES, PAYMENT_METHODS, SHIPMENT_TYPES, STATUSES,
} from '../utils/constants.js';

const shipmentSchema = new mongoose.Schema(
  {
    trackingId: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shipmentType: { type: String, enum: SHIPMENT_TYPES, required: true },

    senderName: { type: String, required: true },
    senderPhone: { type: String, required: true },
    senderAddress: { type: String, required: true },
    senderDistrict: { type: String, default: '' },
    senderBranch: { type: String, default: '' },
    senderArea: { type: String, default: '' },
    originCountry: { type: String, default: 'Nepal' },

    recipientName: { type: String, required: true },
    recipientPhone: { type: String, required: true },
    recipientAddress: { type: String, required: true },
    destinationCity: { type: String, required: true },
    destinationCountry: { type: String, required: true },
    destinationPostalCode: { type: String, default: '' },

    packageType: { type: String, enum: PACKAGE_TYPES, required: true },
    packageWeight: { type: Number, required: true, min: 0 },
    packageDescription: { type: String, required: true },
    packageLength: { type: Number, min: 0, default: null },
    packageWidth: { type: Number, min: 0, default: null },
    packageHeight: { type: Number, min: 0, default: null },
    deliveryType: { type: String, enum: DELIVERY_TYPES, required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },

    customsValue: { type: Number, default: null },
    customsDeclaration: { type: String, default: null },

    shippingService: { type: String, enum: ['international_parcel', 'commercial_cargo'], default: null },
    pricingStatus: { type: String, enum: ['not_applicable', 'quotation_required', 'reference_estimate', 'official_estimate', 'quote_sent', 'confirmed'], default: 'not_applicable', index: true },
    pricingEstimateSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    confirmedPricingSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    activeQuote: { type: mongoose.Schema.Types.ObjectId, ref: 'ShippingQuote', default: null },

    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    estimatedDelivery: { type: Date, required: true },
    route: [{
      _id: false,
      nodeId: { type: String, required: true },
      name: { type: String, required: true },
      country: { type: String, required: true },
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      mode: { type: String, enum: ['origin', 'road', 'air', 'sea'], required: true },
      city: { type: String, default: '' },
      airport: {
        _id: false,
        iataCode: { type: String, default: '' }, name: { type: String, default: '' },
        city: { type: String, default: '' }, timezone: { type: String, default: '' },
      },
      inboundFlight: {
        _id: false,
        flightId: { type: String, default: '' }, flightNumber: { type: String, default: '' },
        airlineName: { type: String, default: '' }, airlineIataCode: { type: String, default: '' },
        departureAirportIata: { type: String, default: '' }, arrivalAirportIata: { type: String, default: '' },
        scheduledDeparture: { type: Date, default: null }, scheduledArrival: { type: Date, default: null },
        departureTimezone: { type: String, default: '' }, arrivalTimezone: { type: String, default: '' },
        status: { type: String, default: '' }, source: { type: String, default: '' },
        isFallback: { type: Boolean, default: false },
      },
    }],
    routeDistanceKm: { type: Number, min: 0 },
    routeDurationHours: { type: Number, min: 0 },
    routeCalculatedBy: { type: String },
    flightDataSource: { type: String, default: 'none' },
    assignedFlight: {
      flightNumber: { type: String, default: '' }, airlineName: { type: String, default: '' },
      departureAirportIata: { type: String, default: '' }, arrivalAirportIata: { type: String, default: '' },
      scheduledDeparture: { type: Date, default: null }, scheduledArrival: { type: Date, default: null },
      estimatedDeparture: { type: Date, default: null }, estimatedArrival: { type: Date, default: null },
      flightDate: { type: String, default: '' }, status: { type: String, default: '' }, assignedAt: { type: Date, default: null },
    },
    routeOriginFallback: { type: Boolean, default: false },
    routeNodesExplored: { type: Number, min: 0 },
    routeComputationMs: { type: Number, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

export const Shipment = mongoose.model('Shipment', shipmentSchema);
