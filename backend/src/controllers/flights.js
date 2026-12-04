import { Flight } from '../models/Flight.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { syncFlights } from '../services/flightSyncService.js';
import { fetchLiveFlight, fetchDepartureOptions } from '../services/flightApiService.js';
import { Shipment } from '../models/Shipment.js';
import { testAirLabsConnection } from '../services/airLabsService.js';

export const testAirLabs = asyncHandler(async (_req, res) => {
  if (!process.env.AIRLABS_API_KEY?.trim()) {
    return res.status(503).json({ provider: 'AirLabs', configured: false, success: false, message: 'AIRLABS_API_KEY is not configured' });
  }
  try { return res.json(await testAirLabsConnection()); }
  catch (error) {
    const message = String(error.message || 'AirLabs request failed').replace(/api_key=[^&\s]+/gi, 'api_key=[redacted]');
    return res.status(502).json({ provider: 'AirLabs', configured: true, success: false, message });
  }
});

export const list = asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const query = {};
  if (req.query.date) query.flightDate = String(req.query.date);
  res.json(await Flight.find(query).sort({ scheduledDeparture: 1 }).limit(limit));
});

export const liveOptions = asyncHandler(async (req, res) => {
  const airportIata = String(req.query.dep_iata || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(airportIata)) throw new HttpError(400, 'A valid departure IATA code is required');
  const arrivalIata = String(req.query.arr_iata || '').trim().toUpperCase();
  if (arrivalIata && !/^[A-Z]{3}$/.test(arrivalIata)) throw new HttpError(400, 'A valid arrival IATA code is required');
  try { res.json(await fetchDepartureOptions({ airportIata, arrivalIata, flightDate: String(req.query.date || '') })); }
  catch (error) { throw new HttpError(502, `Could not load live flight options: ${error.message}`); }
});

export const assignToShipment = asyncHandler(async (req, res) => {
  const shipment = await Shipment.findById(req.params.id);
  if (!shipment) throw new HttpError(404, 'Shipment not found');
  if (shipment.shipmentType === 'International' && !shipment.route?.some((stop) => stop.inboundFlight?.flightNumber))
    throw new HttpError(400, `No planned flight itinerary exists for ${shipment.destinationCity}, ${shipment.destinationCountry}. Refresh the shipment route before confirming a flight.`);
  const flightNumber = String(req.body.flightNumber || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2,3}\s?-?\s?[A-Z0-9]{1,5}$/.test(flightNumber)) throw new HttpError(400, 'Enter a valid flight number, for example SQ441');
  const flightDate = String(req.body.flightDate || '').trim();
  if (flightDate && !/^\d{4}-\d{2}-\d{2}$/.test(flightDate)) throw new HttpError(400, 'flightDate must use YYYY-MM-DD');
  const departureAirportIata = String(req.body.departureAirportIata || '').trim().toUpperCase();
  const arrivalAirportIata = String(req.body.arrivalAirportIata || '').trim().toUpperCase();
  const plannedDestination = shipment.route?.slice().reverse().find((stop) => stop.airport?.iataCode)?.airport?.iataCode;
  const plannedFlights = shipment.route?.map((stop) => stop.inboundFlight).filter((flight) => flight?.flightNumber) || [];
  const plannedFlight = plannedFlights.find((flight) =>
    flight.flightNumber.replace(/\s+/g, '').toUpperCase() === flightNumber.replace(/\s+/g, '') &&
    String(flight.departureAirportIata || '').toUpperCase() === departureAirportIata &&
    String(flight.arrivalAirportIata || '').toUpperCase() === arrivalAirportIata);
  const hasPlannedFlights = Boolean(shipment.route?.some((stop) => stop.inboundFlight?.flightNumber));
  if (plannedDestination && arrivalAirportIata !== plannedDestination && !plannedFlight)
    throw new HttpError(400, `Select a flight arriving at the planned destination gateway (${plannedDestination})`);
  if (plannedFlights.length) {
    if (!plannedFlight) throw new HttpError(400, 'Select the first flight leg in the planned itinerary. The remaining legs follow automatically.');
    if (plannedFlights[0] !== plannedFlight) throw new HttpError(400, `Select the first flight leg (${plannedFlights[0].departureAirportIata} → ${plannedFlights[0].arrivalAirportIata}). The remaining legs follow automatically.`);
    shipment.assignedFlight = { flightNumber: plannedFlight.flightNumber, airlineName: plannedFlight.airlineName,
      departureAirportIata, arrivalAirportIata,
      scheduledDeparture: plannedFlight.scheduledDeparture, scheduledArrival: plannedFlight.scheduledArrival,
      flightDate: plannedFlight.scheduledDeparture ? new Date(plannedFlight.scheduledDeparture).toISOString().slice(0, 10) : '',
      status: plannedFlight.status || 'scheduled', assignedAt: new Date() };
    await shipment.save();
    return res.json({ message: 'Planned flight itinerary confirmed', assignedFlight: shipment.assignedFlight });
  }
  if (hasPlannedFlights) throw new HttpError(400, 'Select one of the planned flight legs shown for this shipment.');
  let options;
  try { options = await fetchDepartureOptions({ airportIata: departureAirportIata, arrivalIata: arrivalAirportIata, flightDate }); }
  catch (error) { throw new HttpError(502, `Could not verify selected flight: ${error.message}`); }
  const selected = options.find((f) => f.flightNumber.toUpperCase() === flightNumber.replace(/\s+/g, '') && (!flightDate || f.flightDate === flightDate));
  if (!selected) throw new HttpError(400, 'That flight is no longer available in the live flight list. Refresh the options and select again.');
  shipment.assignedFlight = { ...selected, scheduledDeparture: selected.scheduledDeparture ? new Date(selected.scheduledDeparture) : null,
    scheduledArrival: selected.scheduledArrival ? new Date(selected.scheduledArrival) : null, assignedAt: new Date() };
  await shipment.save();
  res.json({ message: 'Flight assigned to shipment', assignedFlight: shipment.assignedFlight });
});

export const liveForShipment = asyncHandler(async (req, res) => {
  const trackingId = String(req.params.trackingId || '').trim().toUpperCase();
  const shipment = await Shipment.findOne({ trackingId, user: req.user._id }).select('assignedFlight route');
  if (!shipment) throw new HttpError(404, `No shipment found with tracking ID: ${req.params.trackingId}`);
  if (!shipment.assignedFlight?.flightNumber) throw new HttpError(404, 'No flight has been assigned to this shipment yet');
  try {
    const flights = (shipment.route || []).map((stop) => stop.inboundFlight).filter((flight) => flight?.flightNumber);
    const nextFlight = flights.find((flight) => !flight.scheduledArrival || new Date(flight.scheduledArrival) >= new Date()) || shipment.assignedFlight;
    const liveFlight = await fetchLiveFlight({ flightNumber: nextFlight.flightNumber,
      flightDate: nextFlight.scheduledDeparture ? new Date(nextFlight.scheduledDeparture).toISOString().slice(0, 10) : shipment.assignedFlight.flightDate,
      departureAirportIata: nextFlight.departureAirportIata, arrivalAirportIata: nextFlight.arrivalAirportIata });
    res.json({ assignedFlight: shipment.assignedFlight, flights, liveFlight, liveFlightNumber: nextFlight.flightNumber });
  } catch (error) { throw new HttpError(502, `Live flight lookup failed: ${error.message}`); }
});

export const sync = asyncHandler(async (req, res) => {
  const date = String(req.body.date || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'date must use YYYY-MM-DD');
  const iataCodes = Array.isArray(req.body.iataCodes) ? req.body.iataCodes.filter((x) => typeof x === 'string') : undefined;
  try { res.json({ message: 'Flight schedules synchronized', ...await syncFlights({ date, iataCodes }) }); }
  catch (error) { throw new HttpError(502, `Flight schedule provider unavailable: ${error.message}`); }
});
