import mongoose from 'mongoose';

const airportSchema = new mongoose.Schema({
  nodeId: { type: String, required: true, uppercase: true, trim: true },
  iataCode: { type: String, required: true, uppercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  timezone: { type: String, default: '', trim: true },
}, { _id: false });

const flightSchema = new mongoose.Schema({
  departureNode: { type: mongoose.Schema.Types.ObjectId, ref: 'LogisticsNode', required: true, index: true },
  arrivalNode: { type: mongoose.Schema.Types.ObjectId, ref: 'LogisticsNode', required: true, index: true },
  provider: { type: String, required: true, trim: true, index: true },
  providerFlightId: { type: String, default: '', trim: true },
  flightNumber: { type: String, required: true, trim: true, uppercase: true },
  airline: {
    _id: false,
    name: { type: String, required: true, trim: true },
    iataCode: { type: String, default: '', trim: true, uppercase: true },
    icaoCode: { type: String, default: '', trim: true, uppercase: true },
  },
  departureAirport: { type: airportSchema, required: true },
  arrivalAirport: { type: airportSchema, required: true },
  scheduledDeparture: { type: Date, required: true, index: true },
  scheduledArrival: { type: Date, required: true, index: true },
  estimatedDeparture: { type: Date, default: null },
  actualDeparture: { type: Date, default: null },
  estimatedArrival: { type: Date, default: null },
  actualArrival: { type: Date, default: null },
  livePosition: {
    latitude: { type: Number, default: null }, longitude: { type: Number, default: null },
    altitudeMeters: { type: Number, default: null }, directionDegrees: { type: Number, default: null }, speedKph: { type: Number, default: null },
  },
  departureTimezone: { type: String, default: '', trim: true },
  arrivalTimezone: { type: String, default: '', trim: true },
  departureUtcOffset: { type: String, default: '', trim: true },
  arrivalUtcOffset: { type: String, default: '', trim: true },
  flightDate: { type: String, required: true, index: true },
  status: { type: String, required: true, default: 'scheduled', lowercase: true, trim: true },
  rawProviderStatus: { type: String, default: '', trim: true },
  sourceUpdatedAt: { type: Date, default: null },
  lastSyncedAt: { type: Date, required: true, default: Date.now },
  isFallback: { type: Boolean, default: false, index: true },
}, { timestamps: true, versionKey: false });

flightSchema.index({ 'departureAirport.iataCode': 1, flightDate: 1, scheduledDeparture: 1 });
flightSchema.index({ 'arrivalAirport.iataCode': 1, flightDate: 1 });
flightSchema.index({
  provider: 1, flightNumber: 1, 'departureAirport.iataCode': 1,
  'arrivalAirport.iataCode': 1, scheduledDeparture: 1,
}, { unique: true });

flightSchema.pre('validate', function validateTimes(next) {
  if (this.scheduledArrival <= this.scheduledDeparture)
    return next(new Error('scheduledArrival must be after scheduledDeparture'));
  return next();
});

export const Flight = mongoose.model('Flight', flightSchema);
