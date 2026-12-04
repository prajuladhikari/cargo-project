import mongoose from 'mongoose';

const logisticsNodeSchema = new mongoose.Schema({
  nodeId: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  city: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true },
  type: { type: String, enum: ['hub', 'airport', 'seaport'], required: true },
  latitude: { type: Number, required: true, min: -90, max: 90 },
  longitude: { type: Number, required: true, min: -180, max: 180 },
  iataCode: { type: String, trim: true, uppercase: true },
  icaoCode: { type: String, trim: true, uppercase: true, default: '' },
  timezone: { type: String, trim: true, default: '' },
  active: { type: Boolean, default: true, index: true },
}, { timestamps: true, versionKey: false });

logisticsNodeSchema.index({ iataCode: 1 }, { unique: true, sparse: true });

export const LogisticsNode = mongoose.model('LogisticsNode', logisticsNodeSchema);
