/** Backfill ObjectId relationships for existing logistics connections and flights.
 * Run with: npm run db:backfill-refs
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { LogisticsNode } from '../src/models/LogisticsNode.js';
import { LogisticsConnection } from '../src/models/LogisticsConnection.js';
import { Flight } from '../src/models/Flight.js';

if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing.');

try {
  await connectDB(process.env.MONGODB_URI);
  const nodes = await LogisticsNode.find().select('_id nodeId iataCode').lean();
  const byNodeId = new Map(nodes.map((node) => [node.nodeId, node._id]));
  const byIata = new Map(nodes.filter((node) => node.iataCode).map((node) => [node.iataCode, node._id]));

  const connections = await LogisticsConnection.find().select('_id from to').lean();
  const connectionOps = connections.flatMap((edge) => {
    const fromNode = byNodeId.get(edge.from);
    const toNode = byNodeId.get(edge.to);
    return fromNode && toNode ? [{ updateOne: { filter: { _id: edge._id }, update: { $set: { fromNode, toNode } } } }] : [];
  });
  if (connectionOps.length) await LogisticsConnection.bulkWrite(connectionOps);

  const flights = await Flight.find().select('_id departureAirport arrivalAirport').lean();
  const flightOps = flights.flatMap((flight) => {
    const departureNode = byNodeId.get(flight.departureAirport?.nodeId) || byIata.get(flight.departureAirport?.iataCode);
    const arrivalNode = byNodeId.get(flight.arrivalAirport?.nodeId) || byIata.get(flight.arrivalAirport?.iataCode);
    return departureNode && arrivalNode ? [{ updateOne: { filter: { _id: flight._id }, update: { $set: { departureNode, arrivalNode } } } }] : [];
  });
  if (flightOps.length) await Flight.bulkWrite(flightOps);

  console.log(`Backfilled ${connectionOps.length}/${connections.length} logistics connections and ${flightOps.length}/${flights.length} flights.`);
  console.log(`Skipped ${connections.length - connectionOps.length} connections and ${flights.length - flightOps.length} flights with missing matching nodes.`);
} finally {
  await mongoose.disconnect();
}
