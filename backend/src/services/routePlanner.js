import { LogisticsNode } from "../models/LogisticsNode.js";
import { LogisticsConnection } from "../models/LogisticsConnection.js";
import { aStar, haversineDistance } from "./aStar.js";
import { getAirLabsAirports, getDepartureSchedules } from "./airLabsService.js";

// Flight routing uses the supported-country list, independently of whether
// administrators have configured a price list for that destination.
const AIR_ROUTE_COUNTRY_CODES = {
  India: "IN",
  China: "CN",
  Bangladesh: "BD",
  Japan: "JP",
  "South Korea": "KR",
  Singapore: "SG",
  Malaysia: "MY",
  Thailand: "TH",
  UAE: "AE",
  "Saudi Arabia": "SA",
  Qatar: "QA",
  Kuwait: "KW",
  Turkey: "TR",
  Bhutan: "BT",
  "United Kingdom": "GB",
  "United States": "US",
  Canada: "CA",
  Australia: "AU",
};

const n = (
  nodeId,
  name,
  city,
  country,
  type,
  latitude,
  longitude,
  airport = {},
) => ({
  nodeId,
  name,
  city,
  country,
  type,
  latitude,
  longitude,
  ...airport,
  active: true,
});
export const DEFAULT_NODES = [
  n("KATHMANDU", "Kathmandu Hub", "Kathmandu", "Nepal", "hub", 27.7172, 85.324),
  n("LALITPUR", "Lalitpur Hub", "Lalitpur", "Nepal", "hub", 27.6644, 85.3188),
  n("BHAKTAPUR", "Bhaktapur Hub", "Bhaktapur", "Nepal", "hub", 27.671, 85.4298),
  n("HETAUDA", "Hetauda Hub", "Hetauda", "Nepal", "hub", 27.4284, 85.0322),
  n("CHITWAN", "Chitwan Hub", "Chitwan", "Nepal", "hub", 27.5291, 84.3542),
  n("POKHARA", "Pokhara Hub", "Pokhara", "Nepal", "hub", 28.2096, 83.9856),
  n("BUTWAL", "Butwal Hub", "Butwal", "Nepal", "hub", 27.6874, 83.4323),
  n("NEPALGUNJ", "Nepalgunj Hub", "Nepalgunj", "Nepal", "hub", 28.05, 81.6167),
  n(
    "DHANGADHI",
    "Dhangadhi Hub",
    "Dhangadhi",
    "Nepal",
    "hub",
    28.6958,
    80.5934,
  ),
  n("JANAKPUR", "Janakpur Hub", "Janakpur", "Nepal", "hub", 26.7271, 85.9407),
  n(
    "BIRATNAGAR",
    "Biratnagar Hub",
    "Biratnagar",
    "Nepal",
    "hub",
    26.4525,
    87.2718,
  ),
  n("DHARAN", "Dharan Hub", "Dharan", "Nepal", "hub", 26.8065, 87.2846),
  n(
    "KTM_AIR",
    "Tribhuvan International Airport",
    "Kathmandu",
    "Nepal",
    "airport",
    27.6966,
    85.3591,
    { iataCode: "KTM", icaoCode: "VNKT", timezone: "Asia/Kathmandu" },
  ),
  n(
    "DEL",
    "Indira Gandhi International Airport",
    "Delhi",
    "India",
    "airport",
    28.5562,
    77.1,
    { iataCode: "DEL", icaoCode: "VIDP", timezone: "Asia/Kolkata" },
  ),
  n(
    "DXB",
    "Dubai International Airport",
    "Dubai",
    "UAE",
    "airport",
    25.2532,
    55.3657,
    { iataCode: "DXB", icaoCode: "OMDB", timezone: "Asia/Dubai" },
  ),
  n(
    "SIN",
    "Singapore Changi Airport",
    "Singapore",
    "Singapore",
    "airport",
    1.3644,
    103.9915,
    { iataCode: "SIN", icaoCode: "WSSS", timezone: "Asia/Singapore" },
  ),
  n(
    "LHR",
    "London Heathrow Airport",
    "London",
    "United Kingdom",
    "airport",
    51.47,
    -0.4543,
    { iataCode: "LHR", icaoCode: "EGLL", timezone: "Europe/London" },
  ),
  n(
    "FRA",
    "Frankfurt Airport",
    "Frankfurt",
    "Germany",
    "airport",
    50.0379,
    8.5622,
    { iataCode: "FRA", icaoCode: "EDDF", timezone: "Europe/Berlin" },
  ),
  n(
    "JFK",
    "John F. Kennedy International Airport",
    "New York",
    "United States",
    "airport",
    40.6413,
    -73.7781,
    { iataCode: "JFK", icaoCode: "KJFK", timezone: "America/New_York" },
  ),
  n(
    "YYZ",
    "Toronto Pearson International Airport",
    "Toronto",
    "Canada",
    "airport",
    43.6777,
    -79.6248,
    { iataCode: "YYZ", icaoCode: "CYYZ", timezone: "America/Toronto" },
  ),
  n(
    "GRU",
    "São Paulo/Guarulhos International Airport",
    "Sao Paulo",
    "Brazil",
    "airport",
    -23.4356,
    -46.4731,
    { iataCode: "GRU", icaoCode: "SBGR", timezone: "America/Sao_Paulo" },
  ),
  n(
    "SYD",
    "Sydney Kingsford Smith Airport",
    "Sydney",
    "Australia",
    "airport",
    -33.9399,
    151.1753,
    { iataCode: "SYD", icaoCode: "YSSY", timezone: "Australia/Sydney" },
  ),
];
const ROAD_LINKS = [
  ["KATHMANDU", "LALITPUR"],
  ["KATHMANDU", "BHAKTAPUR"],
  ["KATHMANDU", "HETAUDA"],
  ["KATHMANDU", "CHITWAN"],
  ["HETAUDA", "CHITWAN"],
  ["HETAUDA", "JANAKPUR"],
  ["CHITWAN", "POKHARA"],
  ["CHITWAN", "BUTWAL"],
  ["BUTWAL", "NEPALGUNJ"],
  ["NEPALGUNJ", "DHANGADHI"],
  ["JANAKPUR", "BIRATNAGAR"],
  ["BIRATNAGAR", "DHARAN"],
  ["KATHMANDU", "KTM_AIR"],
];
const defaultsById = new Map(DEFAULT_NODES.map((x) => [x.nodeId, x]));
const connection = (from, to, mode, multiplier, speed) => {
  const distanceKm = Math.round(
    haversineDistance(defaultsById.get(from), defaultsById.get(to)) *
      multiplier,
  );
  return {
    from,
    to,
    mode,
    distanceKm,
    durationHours: Math.round((distanceKm / speed) * 10) / 10,
    active: true,
  };
};
export const DEFAULT_CONNECTIONS = ROAD_LINKS.map(([a, b]) =>
  connection(a, b, "road", 1.22, 50),
);

export async function ensureDefaultNetwork() {
  await Promise.all(
    DEFAULT_NODES.map((node) => {
      const insert = { ...node };
      delete insert.iataCode;
      delete insert.icaoCode;
      delete insert.timezone;
      if (node.type === "airport") delete insert.name;
      return LogisticsNode.updateOne(
        { nodeId: node.nodeId },
        {
          $setOnInsert: insert,
          ...(node.type === "airport"
            ? {
                $set: {
                  name: node.name,
                  iataCode: node.iataCode,
                  icaoCode: node.icaoCode,
                  timezone: node.timezone,
                },
              }
            : {}),
        },
        { upsert: true },
      );
    }),
  );
  if (!(await LogisticsConnection.countDocuments())) {
    const nodes = await LogisticsNode.find({
      nodeId: {
        $in: [
          ...new Set(DEFAULT_CONNECTIONS.flatMap(({ from, to }) => [from, to])),
        ],
      },
    })
      .select("_id nodeId")
      .lean();
    const idsByCode = new Map(nodes.map((node) => [node.nodeId, node._id]));
    await LogisticsConnection.insertMany(
      DEFAULT_CONNECTIONS.map((edge) => ({
        ...edge,
        fromNode: idsByCode.get(edge.from),
        toNode: idsByCode.get(edge.to),
      })),
      { ordered: false },
    );
  }
}
function detectOrigin(address, nodes) {
  const value = String(address || "").toLowerCase();
  return (
    nodes.find(
      (x) =>
        x.country === "Nepal" &&
        x.type === "hub" &&
        value.includes(x.city.toLowerCase()),
    ) || nodes.find((x) => x.nodeId === "KATHMANDU")
  );
}
function baseGraph(nodes, connections, modes) {
  const graph = { nodes: new Map(), edges: new Map() };
  nodes.forEach((node) => {
    graph.nodes.set(node.nodeId, node);
    graph.edges.set(node.nodeId, []);
  });
  connections
    .filter((edge) => modes.has(edge.mode))
    .forEach((edge) => {
      if (!graph.nodes.has(edge.from) || !graph.nodes.has(edge.to)) return;
      const value = {
        to: edge.to,
        cost: edge.distanceKm,
        distanceKm: edge.distanceKm,
        durationHours: edge.durationHours,
        mode: edge.mode,
      };
      graph.edges.get(edge.from).push(value);
      graph.edges.get(edge.to).push({ ...value, to: edge.from });
    });
  return graph;
}
function stop(node, id, mode, flight, last, type, city) {
  return {
    nodeId: id,
    name:
      last && type === "International" ? `${city} via ${node.name}` : node.name,
    city: node.city,
    country: node.country,
    latitude: node.latitude,
    longitude: node.longitude,
    mode,
    ...(node.type === "airport"
      ? {
          airport: {
            iataCode: node.iataCode,
            name: node.name,
            city: node.city,
            timezone: node.timezone,
          },
        }
      : {}),
    ...(flight ? { inboundFlight: flight } : {}),
  };
}
function routeFrom(result, graph, type, city) {
  const route = [];
  const first = graph.nodes.get(result.nodeIds[0]);
  route.push(
    stop(
      first,
      first.nodeId || result.nodeIds[0],
      "origin",
      null,
      false,
      type,
      city,
    ),
  );
  result.edges.forEach((edge, i) => {
    if (!["road", "sea", "air"].includes(edge.mode)) return;
    const node = graph.nodes.get(edge.to);
    const last = !result.edges
      .slice(i + 1)
      .some((x) => ["road", "sea", "air"].includes(x.mode));
    route.push(
      stop(
        node,
        node.nodeId || edge.to,
        edge.mode,
        edge.flight,
        last,
        type,
        city,
      ),
    );
  });
  return route;
}
const sum = (edges, key) =>
  edges.reduce((n, e) => n + (Number(e[key]) || 0), 0);
const resultFields = (
  route,
  edges,
  calculatedBy,
  source,
  originFallback,
  explored,
  ms,
) => ({
  route,
  routeDistanceKm: Math.round(sum(edges, "distanceKm")),
  routeDurationHours: Math.round(sum(edges, "durationHours") * 10) / 10,
  routeCalculatedBy: calculatedBy,
  flightDataSource: source,
  routeOriginFallback: originFallback,
  routeNodesExplored: explored,
  routeComputationMs: Math.round(ms * 1000) / 1000,
});

const airportId = (iata) => `AIR_${iata}`;
const airportDisplay = (airport, iata) => ({
  nodeId: airportId(iata),
  iataCode: iata,
  name: airport?.name || `${iata} Airport`,
  city: airport?.city || iata,
  country: airport?.countryName || airport?.countryCode || "",
  latitude: airport?.latitude ?? 0,
  longitude: airport?.longitude ?? 0,
  timezone: airport?.timezone || "",
  type: "airport",
});

async function planInternationalAirRoute({
  destinationCity,
  destinationCountry,
  readyAt,
}) {
  const countryCode = AIR_ROUTE_COUNTRY_CODES[destinationCountry];
  if (!countryCode)
    throw new Error(
      `Flight routing is not configured for ${destinationCountry}`,
    );
  const normalizePlace = (value) =>
    String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const requestedCity = normalizePlace(destinationCity);
  const destinationAirports = (
    await getAirLabsAirports({ countryCode })
  ).filter((airport) => {
    const city = normalizePlace(airport.city);
    const name = normalizePlace(airport.name);
    return (
      city === requestedCity ||
      city.includes(requestedCity) ||
      requestedCity.includes(city) ||
      name.includes(requestedCity)
    );
  });
  if (!destinationAirports.length)
    throw new Error(
      `AirLabs has no airport listed for ${destinationCity}, ${destinationCountry}`,
    );
  const targetCodes = new Set(
    destinationAirports.map((airport) => airport.iataCode),
  );
  const airportRecords = new Map();
  const flights = [];
  const queried = new Set();
  const queue = [{ iata: "KTM", depth: 0 }];
  const maxAirports = Math.max(
    2,
    Number(process.env.AIRLABS_ROUTE_MAX_AIRPORTS) || 10,
  );
  const maxLegs = Math.max(1, Number(process.env.AIRLABS_ROUTE_MAX_LEGS) || 4);
  const minimumConnectionMs =
    (Number(process.env.MIN_FLIGHT_CONNECTION_MINUTES) || 90) * 60000;

  while (queue.length && queried.size < maxAirports) {
    const { iata, depth } = queue.shift();
    if (queried.has(iata)) continue;
    queried.add(iata);
    const schedules = await getDepartureSchedules({
      airportIata: iata,
      limit: 50,
    });
    for (const flight of schedules) {
      if (
        !flight.scheduledDeparture ||
        !flight.scheduledArrival ||
        +flight.scheduledDeparture < +readyAt
      )
        continue;
      if (["cancelled", "incident", "diverted"].includes(flight.status))
        continue;
      const from = flight.departureAirport;
      const to = flight.arrivalAirport;
      if (from !== iata || !to) continue;
      flights.push(flight);
      if (
        !targetCodes.has(to) &&
        depth + 1 < maxLegs &&
        !queried.has(to) &&
        !queue.some((entry) => entry.iata === to)
      ) {
        queue.push({ iata: to, depth: depth + 1 });
      }
    }
  }

  const routeGraph = { nodes: new Map(), edges: new Map() };
  const startId = airportId("KTM");
  const goalId = "DESTINATION";
  const addNode = (id, value) => {
    if (!routeGraph.nodes.has(id)) {
      routeGraph.nodes.set(id, value);
      routeGraph.edges.set(id, []);
    }
  };
  // Seed KTM as the fixed shipment origin; provider airport-directory
  // responses are not guaranteed to include origin airports in the results.
  airportRecords.set("KTM", {
    iataCode: "KTM",
    name: "Tribhuvan International Airport",
    city: "Kathmandu",
    countryCode: "NP",
    latitude: 27.6966,
    longitude: 85.3591,
    timezone: "Asia/Kathmandu",
  });
  for (const [iata, airport] of airportRecords)
    addNode(airportId(iata), airportDisplay(airport, iata));
  for (const airport of destinationAirports) {
    airportRecords.set(airport.iataCode, airport);
    addNode(
      airportId(airport.iataCode),
      airportDisplay(airport, airport.iataCode),
    );
  }
  addNode(goalId, {
    latitude: 0,
    longitude: 0,
    city: destinationCity,
    country: destinationCountry,
  });
  const events = [];
  flights.forEach((flight, index) => {
    const dep = +flight.scheduledDeparture;
    const arr = +flight.scheduledArrival;
    if (!Number.isFinite(dep) || !Number.isFinite(arr) || arr <= dep) return;
    const depId = `FLIGHT_${index}_DEP`;
    const arrId = `FLIGHT_${index}_ARR`;
    const fromId = airportId(flight.departureAirport);
    const toId = airportId(flight.arrivalAirport);
    if (!routeGraph.nodes.has(fromId))
      addNode(fromId, airportDisplay(null, flight.departureAirport));
    if (!routeGraph.nodes.has(toId))
      addNode(toId, airportDisplay(null, flight.arrivalAirport));
    addNode(depId, routeGraph.nodes.get(fromId));
    addNode(arrId, routeGraph.nodes.get(toId));
    const distanceKm = Math.round(
      haversineDistance(
        routeGraph.nodes.get(fromId),
        routeGraph.nodes.get(toId),
      ),
    );
    const flightSnapshot = {
      flightId: flight.providerFlightId || flight.flightNumber,
      flightNumber: flight.flightNumber,
      airlineName: flight.airline.name,
      airlineIataCode: flight.airline.iataCode || "",
      departureAirportIata: flight.departureAirport,
      arrivalAirportIata: flight.arrivalAirport,
      scheduledDeparture: flight.scheduledDeparture,
      scheduledArrival: flight.scheduledArrival,
      status: flight.status,
      source: "airlabs",
      isFallback: false,
    };
    routeGraph.edges
      .get(fromId)
      .push({
        to: depId,
        cost: Math.max(0, (dep - +readyAt) / 3600000),
        distanceKm: 0,
        durationHours: Math.max(0, (dep - +readyAt) / 3600000),
        mode: "schedule-wait",
      });
    routeGraph.edges
      .get(depId)
      .push({
        to: arrId,
        cost: (arr - dep) / 3600000,
        distanceKm,
        durationHours: (arr - dep) / 3600000,
        mode: "air",
        flight: flightSnapshot,
      });
    if (targetCodes.has(flight.arrivalAirport))
      routeGraph.edges
        .get(arrId)
        .push({
          to: goalId,
          cost: 0,
          distanceKm: 0,
          durationHours: 0,
          mode: "destination",
        });
    events.push({
      depId,
      arrId,
      departureAirport: flight.departureAirport,
      arrivalAirport: flight.arrivalAirport,
      departure: dep,
      arrival: arr,
    });
  });
  for (const arrived of events)
    for (const departing of events) {
      if (
        arrived.arrivalAirport === departing.departureAirport &&
        departing.departure >= arrived.arrival + minimumConnectionMs
      ) {
        routeGraph.edges
          .get(arrived.arrId)
          .push({
            to: departing.depId,
            cost: (departing.departure - arrived.arrival) / 3600000,
            distanceKm: 0,
            durationHours: (departing.departure - arrived.arrival) / 3600000,
            mode: "schedule-wait",
          });
      }
    }
  const found = aStar(routeGraph, startId, goalId, { heuristicScale: 0 });
  if (!found)
    throw new Error(
      `AirLabs has no connected KTM to ${destinationCity} itinerary in its available schedule window. Try again when the airline schedules are published.`,
    );
  const originAirport = airportRecords.get("KTM");
  const route = [
    {
      ...routeGraph.nodes.get(startId),
      nodeId: startId,
      mode: "origin",
      airport: {
        iataCode: "KTM",
        name: originAirport?.name || "Kathmandu Airport",
        city: originAirport?.city || "Kathmandu",
        timezone: originAirport?.timezone || "",
      },
    },
  ];
  for (const edge of found.edges.filter((item) => item.mode === "air")) {
    const airport = routeGraph.nodes.get(edge.to);
    route.push({
      nodeId: airportId(edge.flight.arrivalAirportIata),
      name: airport.name,
      city: airport.city,
      country: airport.country,
      latitude: airport.latitude,
      longitude: airport.longitude,
      mode: "air",
      airport: {
        iataCode: edge.flight.arrivalAirportIata,
        name: airport.name,
        city: airport.city,
        timezone: airport.timezone,
      },
      inboundFlight: edge.flight,
    });
  }
  // Fill coordinates and labels for all stops from AirLabs airport records.
  const codes = [
    ...new Set(route.map((stop) => stop.airport?.iataCode || "KTM")),
  ];
  const missing = codes.filter((code) => !airportRecords.has(code));
  const fetched = await Promise.all(
    missing.map((code) => getAirLabsAirports({ iataCode: code })),
  );
  fetched
    .flat()
    .forEach((airport) => airportRecords.set(airport.iataCode, airport));
  const airportsWithoutCoordinates = codes.filter((code) => {
    const airport = airportRecords.get(code);
    return (
      !airport ||
      !Number.isFinite(airport.latitude) ||
      !Number.isFinite(airport.longitude)
    );
  });
  if (airportsWithoutCoordinates.length)
    throw new Error(
      `AirLabs did not return airport coordinates for ${airportsWithoutCoordinates.join(", ")}`,
    );
  for (const stop of route) {
    const code = stop.airport?.iataCode || "KTM";
    const airport = airportRecords.get(code);
    if (airport)
      Object.assign(stop, {
        name: airport.name,
        city: airport.city,
        country: airport.countryCode,
        latitude: airport.latitude ?? 0,
        longitude: airport.longitude ?? 0,
        airport: {
          iataCode: code,
          name: airport.name,
          city: airport.city,
          timezone: airport.timezone,
        },
      });
  }
  const distanceKm = route
    .slice(1)
    .reduce(
      (total, stop, index) => total + haversineDistance(route[index], stop),
      0,
    );
  return {
    route,
    edges: found.edges,
    explored: found.nodesExplored,
    ms: found.computationMs,
    distanceKm,
    durationHours: sum(found.edges, "durationHours"),
  };
}

export async function planShipmentRoute({
  shipmentType,
  senderAddress,
  destinationCity,
  destinationCountry,
  routePlanningDate = new Date(),
}) {
  if (shipmentType === "International") {
    const planned = await planInternationalAirRoute({
      destinationCity,
      destinationCountry,
      readyAt: new Date(routePlanningDate),
    });
    return {
      route: planned.route,
      routeDistanceKm: Math.round(planned.distanceKm),
      routeDurationHours: Math.round(planned.durationHours * 10) / 10,
      routeCalculatedBy: "AirLabs flight schedule A*",
      flightDataSource: "airlabs",
      routeOriginFallback: false,
      routeNodesExplored: planned.explored,
      routeComputationMs: planned.ms,
    };
  }
  await ensureDefaultNetwork();
  const [nodes, connections] = await Promise.all([
    LogisticsNode.find({ active: true }).lean(),
    LogisticsConnection.find({ active: true }).lean(),
  ]);
  const origin = detectOrigin(senderAddress, nodes);
  const goal = nodes.find(
    (x) =>
      x.country === "Nepal" &&
      x.city.toLowerCase() === destinationCity.toLowerCase(),
  );
  if (!origin) throw new Error("No active origin hub is available");
  if (!goal)
    throw new Error(
      `No active domestic destination is configured for ${destinationCity}`,
    );
  const originFallback = !String(senderAddress)
    .toLowerCase()
    .includes(origin.city.toLowerCase());
  const graph = baseGraph(nodes, connections, new Set(["road", "sea"]));
  const found = aStar(graph, origin.nodeId, goal.nodeId, { heuristicScale: 1 });
  if (!found)
    throw new Error(
      `No active route is available from ${origin.city} to ${destinationCity}`,
    );
  return resultFields(
    routeFrom(found, graph, shipmentType, destinationCity),
    found.edges,
    "Automatic route planner",
    "none",
    originFallback,
    found.nodesExplored,
    found.computationMs,
  );
}
