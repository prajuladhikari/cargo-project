import mongoose from 'mongoose';

const serviceSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    imagePath: { type: String, required: true }, // e.g. "uploads/services/1700000000_air.png"
  },
  { timestamps: true, versionKey: false }
);

export const Service = mongoose.model('Service', serviceSchema);
