import mongoose from 'mongoose';

// One document per year, e.g. { _id: 'tracking-2026', seq: 12 }
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
export const Counter = mongoose.model('Counter', counterSchema);
