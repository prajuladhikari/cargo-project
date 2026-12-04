const API_BASE_URL = () => (process.env.AIRLABS_BASE_URL || 'https://airlabs.co/api/v9').replace(/\/+$/, '');
const API_TIMEOUT_MS = () => Number(process.env.FLIGHT_API_TIMEOUT_MS) || 10000;

function recordsFrom(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.response)) return body.response;
  if (body?.response && typeof body.response === 'object') return [body.response];
  if (body?.data && Array.isArray(body.data)) return body.data;
  return [];
}

async function request(endpoint, params = {}) {
  const apiKey = process.env.AIRLABS_API_KEY;
  if (!apiKey?.trim()) throw new Error('AIRLABS_API_KEY is not configured');
  const url = new URL(`${API_BASE_URL()}/${endpoint.replace(/^\//, '')}`);
  url.searchParams.set('api_key', apiKey.trim());
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value));
  }
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS()) }); }
  catch (error) { throw new Error(error.name === 'TimeoutError' ? 'AirLabs request timed out' : `AirLabs request failed: ${error.message}`); }
  let body;
  try { body = await response.json(); } catch { throw new Error(`AirLabs returned invalid JSON (HTTP ${response.status})`); }
  if (!response.ok || body?.error) {
    const code = body?.error?.code || `http_${response.status}`;
    const message = body?.error?.message || response.statusText || 'Request rejected';
    throw new Error(`AirLabs ${code}: ${message}`);
  }
  return body;
}

const dateFromUnix = (value) => Number.isFinite(Number(value)) && Number(value) > 0
  ? new Date(Number(value) * 1000) : null;
const dateFromUtc = (value) => {
  if (!value) return null;
  const normalized = String(value).includes('T') ? String(value) : String(value).replace(' ', 'T');
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`);
  return Number.isNaN(+date) ? null : date;
};
const timeValue = (row, prefix, kind) => dateFromUnix(row?.[`${prefix}_${kind}_ts`]) || dateFromUtc(row?.[`${prefix}_${kind}_utc`]) || dateFromUtc(row?.[`${prefix}_${kind}`]);

export function normalizeAirLabsFlight(row, now = new Date()) {
  const departure = timeValue(row, 'dep', 'time');
  const arrival = timeValue(row, 'arr', 'time');
  const flightNumber = String(row?.flight_iata || row?.flight_icao || '').trim().toUpperCase();
  const departureAirport = String(row?.dep_iata || row?.dep_icao || '').trim().toUpperCase();
  const arrivalAirport = String(row?.arr_iata || row?.arr_icao || '').trim().toUpperCase();
  if (!flightNumber || !departureAirport || !arrivalAirport) return null;
  const airlineIataCode = String(row?.airline_iata || '').toUpperCase();
  const airlineIcaoCode = String(row?.airline_icao || '').toUpperCase();
  const updated = dateFromUnix(row?.updated) || (row?.updated ? dateFromUtc(row.updated) : now);
  return {
    provider: 'airlabs', providerFlightId: String(row?.flight_icao || ''),
    airline: { name: String(row?.airline_name || airlineIataCode || airlineIcaoCode || 'Unknown airline'), iataCode: airlineIataCode, icaoCode: airlineIcaoCode },
    flightNumber, departureAirport, arrivalAirport,
    scheduledDeparture: departure, scheduledArrival: arrival,
    flightDate: String(row?.dep_time || row?.dep_time_utc || departure.toISOString()).slice(0, 10),
    estimatedDeparture: timeValue(row, 'dep', 'estimated'), actualDeparture: timeValue(row, 'dep', 'actual'),
    estimatedArrival: timeValue(row, 'arr', 'estimated'), actualArrival: timeValue(row, 'arr', 'actual'),
    status: String(row?.status || 'unknown').toLowerCase(), source: 'airlabs', lastUpdatedAt: updated,
    livePosition: Number.isFinite(Number(row?.lat)) && Number.isFinite(Number(row?.lng))
      ? { latitude: Number(row.lat), longitude: Number(row.lng), altitudeMeters: Number.isFinite(Number(row?.alt)) ? Number(row.alt) : null,
        directionDegrees: Number.isFinite(Number(row?.dir)) ? Number(row.dir) : null,
        speedKph: Number.isFinite(Number(row?.speed)) ? Number(row.speed) : null }
      : null,
    isFallback: false,
  };
}

export async function getKathmanduDepartureSchedules({ limit = 50, offset = 0 } = {}) {
  return getDepartureSchedules({ airportIata: 'KTM', limit, offset });
}

export async function getDepartureSchedules({ airportIata, arrivalIata, limit = 50, offset = 0 } = {}) {
  const dep = String(airportIata || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(dep)) throw new Error('A valid departure IATA code is required');
  const arr = String(arrivalIata || '').trim().toUpperCase();
  if (arr && !/^[A-Z]{3}$/.test(arr)) throw new Error('A valid arrival IATA code is required');
  const body = await request('schedules', { dep_iata: dep, ...(arr ? { arr_iata: arr } : {}),
    limit: Math.min(Math.max(Number(limit) || 50, 1), 50), offset: Math.max(Number(offset) || 0, 0) });
  return recordsFrom(body).map((row) => normalizeAirLabsFlight(row)).filter((flight) => flight?.scheduledDeparture && flight?.scheduledArrival);
}

export async function getLiveFlights(filters = {}) {
  const allowed = ['bbox', 'hex', 'reg_number', 'airline_icao', 'airline_iata', 'flag', 'flight_icao', 'flight_iata', 'flight_number', 'dep_icao', 'dep_iata', 'arr_icao', 'arr_iata', '_fields'];
  const params = Object.fromEntries(allowed.filter((key) => filters[key] !== undefined).map((key) => [key, filters[key]]));
  const body = await request('flights', params);
  return recordsFrom(body).map((row) => normalizeAirLabsFlight(row)).filter(Boolean);
}

export async function getAirLabsFlight({ flightIata, flightIcao }) {
  if (!flightIata && !flightIcao) throw new Error('flightIata or flightIcao is required');
  const body = await request('flight', { ...(flightIata ? { flight_iata: flightIata } : { flight_icao: flightIcao }) });
  const row = recordsFrom(body)[0];
  return row ? normalizeAirLabsFlight(row) || { ...row, source: 'airlabs', lastUpdatedAt: dateFromUnix(row.updated) || new Date() } : null;
}

export async function getAirLabsRoutes(filters = {}) {
  const allowed = ['dep_iata', 'dep_icao', 'arr_iata', 'arr_icao', 'airline_iata', 'airline_icao', 'flight_iata', 'flight_icao', 'flight_number', 'limit', 'offset', '_fields'];
  const params = Object.fromEntries(allowed.filter((key) => filters[key] !== undefined).map((key) => [key, filters[key]]));
  return recordsFrom(await request('routes', params));
}

export async function getAirLabsAirports({ iataCode, countryCode } = {}) {
  const body = await request('airports', {
    ...(iataCode ? { iata_code: String(iataCode).trim().toUpperCase() } : {}),
    ...(countryCode ? { country_code: String(countryCode).trim().toUpperCase() } : {}),
    _fields: 'name,iata_code,icao_code,lat,lng,city,country_code,timezone,is_major,is_international',
  });
  return recordsFrom(body).map((airport) => ({
    iataCode: String(airport.iata_code || '').toUpperCase(), icaoCode: String(airport.icao_code || '').toUpperCase(),
    name: airport.name || airport.iata_code || 'Airport', city: airport.city || '', countryCode: airport.country_code || '',
    latitude: airport.lat != null && Number.isFinite(Number(airport.lat)) ? Number(airport.lat) : null,
    longitude: airport.lng != null && Number.isFinite(Number(airport.lng)) ? Number(airport.lng) : null,
    timezone: airport.timezone || '', isMajor: Boolean(airport.is_major), isInternational: Boolean(airport.is_international),
  })).filter((airport) => airport.iataCode);
}

export async function testAirLabsConnection() {
  if (!process.env.AIRLABS_API_KEY?.trim()) return { configured: false, success: false, message: 'AIRLABS_API_KEY is not configured' };
  const schedules = await getKathmanduDepartureSchedules({ limit: 5 });
  return { configured: true, success: true, provider: 'AirLabs', airportIata: 'KTM', schedulesReturned: schedules.length,
    sampleFlights: schedules.slice(0, 5).map(({ flightNumber, airline, departureAirport, arrivalAirport, scheduledDeparture, scheduledArrival, status }) =>
      ({ flightNumber, airline, departureAirport, arrivalAirport, scheduledDeparture, scheduledArrival, status })) };
}
