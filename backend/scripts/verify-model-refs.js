/** Check that stored logistics and flight references resolve to node documents.
 * Run with: npm run db:verify-refs
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { LogisticsConnection } from '../src/models/LogisticsConnection.js';
import { LogisticsNode } from '../src/models/LogisticsNode.js';
import { Flight } from '../src/models/Flight.js';
import { Shipment } from '../src/models/Shipment.js';
import { TrackingHistory } from '../src/models/TrackingHistory.js';
import { ShippingQuote } from '../src/models/ShippingQuote.js';
import { ShippingDestination } from '../src/models/ShippingDestination.js';
import { ShippingRate } from '../src/models/ShippingRate.js';
import { ShippingRateAudit } from '../src/models/ShippingRateAudit.js';
import { User } from '../src/models/User.js';

if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing.');

try {
  await connectDB(process.env.MONGODB_URI);
  const relations = [
    [LogisticsConnection, ['fromNode', 'toNode']], [Flight, ['departureNode', 'arrivalNode']],
    [Shipment, ['user', 'activeQuote']], [TrackingHistory, ['shipment']],
    [ShippingQuote, ['shipment', 'user', 'createdBy', 'confirmedBy']],
    [ShippingDestination, ['createdBy', 'updatedBy']],
    [ShippingRate, ['destination', 'replacesRate', 'createdBy', 'updatedBy']],
    [ShippingRateAudit, ['rate', 'administrator']],
  ];
  let broken = 0;
  for (const [Model, paths] of relations) {
    const [raw, populated] = await Promise.all([
      Model.find().lean(), Model.find().populate(paths.join(' ')).lean(),
    ]);
    for (const path of paths) {
      let expected = 0;
      let linked = 0;
      for (let index = 0; index < raw.length; index += 1) {
        const before = raw[index][path];
        if (before == null) continue; // unset optional reference
        expected += 1;
        if (populated[index][path]) linked += 1;
      }
      const missing = expected - linked;
      broken += missing;
      console.log(`${Model.collection.collectionName}.${path}: ${linked}/${expected} linked${missing ? ` (${missing} unresolved)` : ''}`);
    }
  }
  if (!broken) console.log('All stored references resolve to existing documents.');
  else process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
