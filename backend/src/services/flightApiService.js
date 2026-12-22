import { getAirLabsFlight, getDepartureSchedules } from './airLabsService.js';

// Compatibility interface used by the existing controllers and sync flow. All provider
// calls now go to AirLabs; keep this adapter so route and shipment code stays unchanged.
export async function fetchDepartureOptions({ airportIata, arrivalIata, flightDate }) {
  const flights = await getDepartureSchedules({ airportIata, arrivalIata, limit: 50 });
  return flights.filter((flight) => !flightDate || flight.flightDate === flightDate).map((flight) => ({
    flightNumber: flight.flightNumber,
    airlineName: flight.airline.name,
    departureAirportIata: flight.departureAirport,
    arrivalAirportIata: flight.arrivalAirport,
    scheduledDeparture: flight.scheduledDeparture,
    scheduledArrival: flight.scheduledArrival,
    estimatedDeparture: flight.estimatedDeparture,
    estimatedArrival: flight.estimatedArrival,
    actualDeparture: flight.actualDeparture,
    actualArrival: flight.actualArrival,
    flightDate: flight.flightDate,
    status: flight.status,
    source: flight.source,
    lastUpdatedAt: flight.lastUpdatedAt,
  }));
}

export async function fetchLiveFlight({ flightNumber, flightDate, departureAirportIata, arrivalAirportIata }) {
  // AirLabs' single-flight endpoint can return a different day's instance for
  // recurring flight numbers. Match all itinerary identifiers before using it.
  const flights = await getDepartureSchedules({
    airportIata: departureAirportIata,
    arrivalIata: arrivalAirportIata,
    limit: 100,
  });
  const normalizedNumber = String(flightNumber || '').replace(/\s+/g, '').toUpperCase();
  const flight = flights.find((item) =>
    item.flightNumber.replace(/\s+/g, '').toUpperCase() === normalizedNumber &&
    (!flightDate || item.flightDate === flightDate));
  if (!flight) return null;
  return {
    flightNumber: flight.flightNumber,
    airlineName: flight.airline.name,
    status: flight.status,
    departure: { iata: flight.departureAirport, scheduled: flight.scheduledDeparture,
      estimated: flight.estimatedDeparture, actual: flight.actualDeparture },
    arrival: { iata: flight.arrivalAirport, scheduled: flight.scheduledArrival,
      estimated: flight.estimatedArrival, actual: flight.actualArrival },
    live: flight.livePosition ? { latitude: flight.livePosition.latitude, longitude: flight.livePosition.longitude,
      altitude: flight.livePosition.altitudeMeters, direction: flight.livePosition.directionDegrees,
      speed: flight.livePosition.speedKph } : null,
    updatedAt: flight.lastUpdatedAt,
    source: flight.source,
  };
}

export async function fetchFlightSchedules({ date, iataCodes, airportsByIata }) {
  const results = [];
  for (const iataCode of iataCodes) {
    const schedules = await getDepartureSchedules({ airportIata: iataCode, limit: 50 });
    for (const flight of schedules) {
      const dep = airportsByIata.get(flight.departureAirport);
      const arr = airportsByIata.get(flight.arrivalAirport);
      if (!dep || !arr || flight.flightDate !== date) continue;
      results.push({
        departureNode: dep._id, arrivalNode: arr._id,
        provider: 'airlabs', providerFlightId: flight.providerFlightId, flightNumber: flight.flightNumber,
        airline: flight.airline,
        departureAirport: { nodeId: dep.nodeId, iataCode: flight.departureAirport, name: dep.name, timezone: dep.timezone || '' },
        arrivalAirport: { nodeId: arr.nodeId, iataCode: flight.arrivalAirport, name: arr.name, timezone: arr.timezone || '' },
        scheduledDeparture: flight.scheduledDeparture, scheduledArrival: flight.scheduledArrival,
        estimatedDeparture: flight.estimatedDeparture, actualDeparture: flight.actualDeparture,
        estimatedArrival: flight.estimatedArrival, actualArrival: flight.actualArrival,
        livePosition: flight.livePosition,
        departureTimezone: dep.timezone || '', arrivalTimezone: arr.timezone || '',
        flightDate: date, status: flight.status, rawProviderStatus: flight.status,
        sourceUpdatedAt: flight.lastUpdatedAt, lastSyncedAt: new Date(), isFallback: false,
      });
    }
  }
  return results;
}
