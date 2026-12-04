import { Counter } from '../models/Counter.js';

/**
 * Tracking IDs look like NCM-2026-001. The old PHP code read the last row and added 1, which can hand
 * the same number to two people ordering at the same moment. An atomic counter per year cannot.
 */
export async function nextTrackingId(date = new Date()) {
  const year = date.getFullYear();
  const counter = await Counter.findOneAndUpdate(
    { _id: `tracking-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );
  return `NCM-${year}-${String(counter.seq).padStart(3, '0')}`;
}

export function estimatedDelivery(shipmentType, deliveryType, from = new Date()) {
  let days;
  if (deliveryType === 'Same Day') days = 0;
  else if (deliveryType === 'Express') days = shipmentType === 'International' ? 3 : 2;
  else days = shipmentType === 'International' ? 7 : 5;
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}
