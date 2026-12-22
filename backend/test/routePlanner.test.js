import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { aStar, haversineDistance } from '../src/services/aStar.js';
import { planShipmentRoute } from '../src/services/routePlanner.js';
import { Flight } from '../src/models/Flight.js';
import { LogisticsNode } from '../src/models/LogisticsNode.js';

const ROUTE_TEST_URI = process.env.MONGODB_URI_ROUTE_TEST || 'mongodb://127.0.0.1:27017/cargo_route_test';
before(async () => {
  await connectDB(ROUTE_TEST_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

const node = (id, latitude, longitude) => ({ id, latitude, longitude });

describe('A* algorithm', () => {
  it('finds the globally cheapest path instead of the first path discovered', () => {
    const nodes = new Map([
      ['A', node('A', 0, 0)], ['B', node('B', 0, 1)],
      ['C', node('C', 1, 0)], ['D', node('D', 1, 1)],
    ]);
    const edges = new Map([
      ['A', [{ to: 'B', cost: 2 }, { to: 'C', cost: 1 }]],
      ['B', [{ to: 'D', cost: 2 }]],
      ['C', [{ to: 'D', cost: 10 }]],
      ['D', []],
    ]);
    const result = aStar({ nodes, edges }, 'A', 'D');
    assert.deepEqual(result.nodeIds, ['A', 'B', 'D']);
    assert.equal(result.totalCost, 4);
  });

  it('reopens a node when a cheaper route is found', () => {
    const nodes = new Map('SABG'.split('').map((id, i) => [id, node(id, 0, i)]));
    const edges = new Map([
      ['S', [{ to: 'A', cost: 5 }, { to: 'B', cost: 1 }]],
      ['A', [{ to: 'G', cost: 1 }]],
      ['B', [{ to: 'A', cost: 1 }, { to: 'G', cost: 20 }]],
      ['G', []],
    ]);
    const result = aStar({ nodes, edges }, 'S', 'G');
    assert.deepEqual(result.nodeIds, ['S', 'B', 'A', 'G']);
    assert.equal(result.totalCost, 3);
  });

  it('returns null for an unreachable destination and rejects invalid edges', () => {
    const nodes = new Map([['A', node('A', 0, 0)], ['B', node('B', 0, 1)]]);
    assert.equal(aStar({ nodes, edges: new Map([['A', []], ['B', []]]) }, 'A', 'B'), null);
    assert.throws(
      () => aStar({ nodes, edges: new Map([['A', [{ to: 'B', cost: -1 }]], ['B', []]]) }, 'A', 'B'),
      /non-negative/
    );
  });

  it('calculates Haversine distance correctly, including across the date line', () => {
    const kathmanduToPokhara = haversineDistance(node('KTM', 27.7172, 85.3240), node('PKR', 28.2096, 83.9856));
    assert.ok(kathmanduToPokhara > 140 && kathmanduToPokhara < 150);
    const dateLine = haversineDistance(node('W', 0, 179.5), node('E', 0, -179.5));
    assert.ok(dateLine > 110 && dateLine < 112);
  });
});

describe('shipment route planner', () => {
  it('plans a domestic road route through connected Nepal hubs', async () => {
    const plan = await planShipmentRoute({
      shipmentType: 'Domestic', senderAddress: 'Thamel, Kathmandu',
      destinationCity: 'Pokhara', destinationCountry: 'Nepal',
    });
    assert.equal(plan.route[0].nodeId, 'KATHMANDU');
    assert.equal(plan.route.at(-1).nodeId, 'POKHARA');
    assert.ok(plan.route.every((stop, i) => i === 0 || stop.mode === 'road'));
    assert.ok(plan.routeDistanceKm > 0);
  });

  it('plans an international multimodal route using air gateways', async () => {
    const plan = await planShipmentRoute({
      shipmentType: 'International', senderAddress: 'Pokhara-8',
      destinationCity: 'San Francisco', destinationCountry: 'United States',
    });
    assert.equal(plan.route[0].nodeId, 'POKHARA');
    assert.match(plan.route.at(-1).name, /San Francisco via/);
    assert.ok(plan.route.some((stop) => stop.mode === 'air'));
    assert.ok(plan.routeDistanceKm > 1000);
    assert.equal(plan.routeCalculatedBy, 'Fallback sample flight schedule');
    assert.equal(plan.flightDataSource, 'fallback-sample');
    assert.ok(plan.route.some((stop) => stop.inboundFlight?.flightNumber));
    assert.ok(plan.routeNodesExplored > 0);
    assert.ok(plan.route.every((stop) => Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)));
  });

  it('uses a directional stored flight and returns its schedule metadata', async () => {
    await planShipmentRoute({ shipmentType: 'Domestic', senderAddress: 'Kathmandu', destinationCity: 'Pokhara', destinationCountry: 'Nepal' });
    const airports = await LogisticsNode.find({ nodeId: { $in: ['KTM_AIR', 'JFK'] } }).select('_id nodeId').lean();
    const nodeIds = new Map(airports.map((airport) => [airport.nodeId, airport._id]));
    await Flight.create({
      departureNode: nodeIds.get('KTM_AIR'), arrivalNode: nodeIds.get('JFK'),
      provider: 'test-provider', flightNumber: 'TP101', airline: { name: 'Test Air', iataCode: 'TP' },
      departureAirport: { nodeId: 'KTM_AIR', iataCode: 'KTM', name: 'Tribhuvan International Airport', timezone: 'Asia/Kathmandu' },
      arrivalAirport: { nodeId: 'JFK', iataCode: 'JFK', name: 'John F. Kennedy International Airport', timezone: 'America/New_York' },
      scheduledDeparture: new Date('2030-01-01T06:00:00Z'), scheduledArrival: new Date('2030-01-01T20:00:00Z'),
      departureTimezone: 'Asia/Kathmandu', arrivalTimezone: 'America/New_York', flightDate: '2030-01-01',
      status: 'scheduled', isFallback: false,
    });
    const plan = await planShipmentRoute({ shipmentType: 'International', senderAddress: 'Kathmandu',
      destinationCity: 'New York', destinationCountry: 'United States', routePlanningDate: new Date('2030-01-01T00:00:00Z') });
    const airStop = plan.route.find((stop) => stop.inboundFlight);
    assert.equal(plan.flightDataSource, 'test-provider');
    assert.equal(airStop.inboundFlight.flightNumber, 'TP101');
    assert.equal(airStop.airport.iataCode, 'JFK');
  });
});
