import { Flight } from '../models/Flight.js';
import { LogisticsNode } from '../models/LogisticsNode.js';
import { FALLBACK_FLIGHT_TEMPLATES } from '../data/fallbackFlights.js';
import { fetchFlightSchedules } from './flightApiService.js';

const dateOnly = (date) => date.toISOString().slice(0, 10);

export async function seedFallbackFlights(start = new Date()) {
  const airports = await LogisticsNode.find({ type: 'airport', active: true }).lean();
  const byIata = new Map(airports.filter((x) => x.iataCode).map((x) => [x.iataCode, x]));
  const operations = [];
  for (let day = 0; day < 7; day += 1) {
    const base = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + day));
    for (const [flightNumber, airlineName, airlineIata, dep, arr, time, minutes] of FALLBACK_FLIGHT_TEMPLATES) {
      if (!byIata.has(dep) || !byIata.has(arr)) continue;
      const [hours, mins] = time.split(':').map(Number);
      const scheduledDeparture = new Date(base); scheduledDeparture.setUTCHours(hours, mins, 0, 0);
      const scheduledArrival = new Date(+scheduledDeparture + minutes * 60000);
      const depNode = byIata.get(dep); const arrNode = byIata.get(arr);
      const doc = { departureNode: depNode._id, arrivalNode: arrNode._id,
        provider: 'sample', flightNumber, airline: { name: airlineName, iataCode: airlineIata },
        departureAirport: { nodeId: depNode.nodeId, iataCode: dep, name: depNode.name, timezone: depNode.timezone },
        arrivalAirport: { nodeId: arrNode.nodeId, iataCode: arr, name: arrNode.name, timezone: arrNode.timezone },
        scheduledDeparture, scheduledArrival, departureTimezone: depNode.timezone, arrivalTimezone: arrNode.timezone,
        flightDate: dateOnly(scheduledDeparture), status: 'scheduled', lastSyncedAt: new Date(), isFallback: true };
      operations.push({ updateOne: { filter: { provider: 'sample', flightNumber,
        'departureAirport.iataCode': dep, 'arrivalAirport.iataCode': arr, scheduledDeparture },
        update: { $set: doc }, upsert: true } });
    }
  }
  if (operations.length) await Flight.bulkWrite(operations, { ordered: false });
  return operations.length;
}

export async function syncFlights({ date = dateOnly(new Date()), iataCodes } = {}) {
  const airports = await LogisticsNode.find({ type: 'airport', active: true, iataCode: { $exists: true, $ne: '' } }).lean();
  const airportsByIata = new Map(airports.map((x) => [x.iataCode, x]));
  // A provider call is billed per airport. Start with the route's origin airport
  // by default; admins can explicitly request other airports when needed.
  const requested = iataCodes?.length ? [...new Set(iataCodes.map((x) => String(x).toUpperCase()))] : ['KTM'];
  const unknown = requested.filter((code) => !airportsByIata.has(code));
  if (unknown.length) throw new Error(`No active airport configured for IATA code(s): ${unknown.join(', ')}`);
  const flights = await fetchFlightSchedules({ date, iataCodes: requested, airportsByIata });
  if (flights.length) await Flight.bulkWrite(flights.map((doc) => ({ updateOne: { filter: {
    provider: doc.provider, flightNumber: doc.flightNumber,
    'departureAirport.iataCode': doc.departureAirport.iataCode,
    'arrivalAirport.iataCode': doc.arrivalAirport.iataCode, scheduledDeparture: doc.scheduledDeparture,
  }, update: { $set: doc }, upsert: true } })), { ordered: false });
  return { date, requestedAirports: requested.length, flightsUpserted: flights.length };
}
