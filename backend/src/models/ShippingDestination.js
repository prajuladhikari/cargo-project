import mongoose from 'mongoose';

const shippingDestinationSchema = new mongoose.Schema({
  countryCode: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z]{2}$/ },
  countryName: { type: String, required: true, unique: true, trim: true },
  services: {
    _id: false,
    internationalParcel: { type: Boolean, default: false },
    commercialCargo: { type: Boolean, default: false },
    domesticDelivery: { type: Boolean, default: false },
  },
  active: { type: Boolean, default: true, index: true },
  notes: { type: String, default: '', trim: true, maxlength: 1000 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true, versionKey: false });

shippingDestinationSchema.index({ active: 1, countryName: 1 });

export const ShippingDestination = mongoose.model('ShippingDestination', shippingDestinationSchema);

