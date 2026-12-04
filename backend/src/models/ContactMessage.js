import mongoose from 'mongoose';
import { MESSAGE_STATUSES } from '../utils/constants.js';

const messageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, enum: MESSAGE_STATUSES, default: 'new' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

export const ContactMessage = mongoose.model('ContactMessage', messageSchema);
