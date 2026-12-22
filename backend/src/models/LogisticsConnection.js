import mongoose from 'mongoose';

const logisticsConnectionSchema = new mongoose.Schema({
  // ObjectId links make the network graph navigable in MongoDB; `from`/`to`
  // remain stable node codes used by the route planner and API.
  fromNode: { type: mongoose.Schema.Types.ObjectId, ref: 'LogisticsNode', required: true, index: true },
  toNode: { type: mongoose.Schema.Types.ObjectId, ref: 'LogisticsNode', required: true, index: true },
  from: { type: String, required: true, trim: true, uppercase: true, index: true },
  to: { type: String, required: true, trim: true, uppercase: true, index: true },
  mode: { type: String, enum: ['road', 'air', 'sea'], required: true },
  distanceKm: { type: Number, required: true, min: 0 },
  durationHours: { type: Number, required: true, min: 0 },
  active: { type: Boolean, default: true, index: true },
}, { timestamps: true, versionKey: false });

logisticsConnectionSchema.index({ from: 1, to: 1, mode: 1 }, { unique: true });
export const LogisticsConnection = mongoose.model('LogisticsConnection', logisticsConnectionSchema);
