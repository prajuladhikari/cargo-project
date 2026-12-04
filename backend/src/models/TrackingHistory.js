import mongoose from 'mongoose';

const historySchema = new mongoose.Schema(
  {
    shipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Shipment', required: true, index: true },
    status: { type: String, required: true },
    location: { type: String, default: '' },
    remarks: { type: String, default: '' },
    occurredAt: { type: Date, default: Date.now, index: true },
    source: { type: String, enum: ['admin', 'system', 'carrier'], default: 'admin' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

export const TrackingHistory = mongoose.model('TrackingHistory', historySchema);
