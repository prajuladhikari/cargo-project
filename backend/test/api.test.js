/**
 * Integration tests: they start the real app against a real MongoDB and call it over HTTP.
 * They use a SEPARATE database (cargo_system_test) that is wiped at the start, so your data is safe.
 *
 *   npm test
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
const TEST_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/cargo_system_test';
if (!/_test(\?|$)/.test(TEST_URI)) throw new Error('Refusing to run: test database name must end with _test');

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Shipment } from '../src/models/Shipment.js';
import { TrackingHistory } from '../src/models/TrackingHistory.js';

let server, base;
const year = new Date().getFullYear();

async function call(method, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined && method !== 'GET' && method !== 'HEAD') { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers, body: payload });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data };
}

const reg = (o = {}) => ({ name: 'Test Person', email: 'tester@gmail.com', phone: '9801234567', address: 'Kathmandu', password: 'abc123', ...o });
async function registerAndLogin(o) {
  const body = reg(o);
  await call('POST', '/api/auth/register', { body });
  const r = await call('POST', '/api/auth/login', { body: { email: body.email, password: body.password } });
  return { token: r.data.token, user: r.data.user };
}
const domestic = (o = {}) => ({
  shipmentType: 'Domestic', senderName: 'Sender One', senderPhone: '9801234567', senderAddress: 'Kathmandu',
  recipientName: 'Receiver Two', recipientPhone: '9812345678', recipientAddress: 'Pokhara', destinationCity: 'Pokhara',
  packageType: 'Parcel', packageWeight: 2.5, packageDescription: 'Crafts', deliveryType: 'Standard', paymentMethod: 'Prepaid', ...o,
});
const international = (o = {}) => ({
  ...domestic(), shipmentType: 'International', senderPhone: '+9779812345678', recipientPhone: '+14155552671',
  destinationCity: 'San Francisco', destinationCountry: 'United States', customsValue: 25, customsDeclaration: 'Cotton clothing',
  deliveryType: 'Express', ...o,
});

before(async () => {
  await connectDB(TEST_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).init()));
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
  server.close();
});

describe('registration & login', () => {
  it('rejects bad input with a clear message', async () => {
    const cases = [
      [{ email: 'x@example.com' }, 'domain not allowed'],
      [{ name: 'Bob 123' }, 'letters and spaces'],
      [{ phone: '12345' }, '10 digits'],
      [{ password: 'abcdef' }, 'letters and numbers'],
      [{ password: 'ab1' }, 'at least 6'],
      [{ address: '' }, 'required'],
    ];
    for (const [override, text] of cases) {
      const r = await call('POST', '/api/auth/register', { body: reg(override) });
      assert.equal(r.status, 400, JSON.stringify(override));
      assert.match(r.data.message, new RegExp(text, 'i'));
    }
  });

  it('registers, then refuses a duplicate email (case-insensitive)', async () => {
    assert.equal((await call('POST', '/api/auth/register', { body: reg() })).status, 201);
    const dup = await call('POST', '/api/auth/register', { body: reg({ email: 'TESTER@gmail.com' }) });
    assert.equal(dup.status, 409);
  });

  it('never lets a client make themselves admin', async () => {
    await call('POST', '/api/auth/register', { body: { ...reg({ email: 'sneaky@gmail.com' }), role: 'admin' } });
    assert.equal((await User.findOne({ email: 'sneaky@gmail.com' })).role, 'user');
  });

  it('stores a bcrypt hash, never the password, and never returns it', async () => {
    const u = await User.findOne({ email: 'tester@gmail.com' }).select('+password');
    assert.match(u.password, /^\$2[aby]\$/);
    const r = await call('POST', '/api/auth/login', { body: { email: 'tester@gmail.com', password: 'abc123' } });
    assert.equal(r.status, 200);
    assert.ok(r.data.token);
    assert.equal(r.data.user.password, undefined);
    assert.equal(r.data.user.role, 'user');
  });

  it('rejects wrong password and unknown email with the same message', async () => {
    const a = await call('POST', '/api/auth/login', { body: { email: 'tester@gmail.com', password: 'wrong123' } });
    const b = await call('POST', '/api/auth/login', { body: { email: 'nobody@gmail.com', password: 'abc123' } });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.data.message, b.data.message);
  });

  it('blocks NoSQL operator injection in login', async () => {
    const r = await call('POST', '/api/auth/login', { body: { email: { $gt: '' }, password: { $gt: '' } } });
    assert.equal(r.status, 400);
    const r2 = await call('POST', '/api/auth/login', { body: { email: 'tester@gmail.com', password: { $ne: 'x' } } });
    assert.equal(r2.status, 400);
  });

  it('/auth/me works with a token and 401s without or with a bad one', async () => {
    const { token } = await registerAndLogin();
    assert.equal((await call('GET', '/api/auth/me', { token })).data.user.email, 'tester@gmail.com');
    assert.equal((await call('GET', '/api/auth/me')).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: 'garbage' })).status, 401);
  });
});

describe('shipments (customer)', () => {
  let alice, bob;
  before(async () => {
    alice = await registerAndLogin({ name: 'Alice Test', email: 'alice@gmail.com' });
    bob = await registerAndLogin({ name: 'Bob Test', email: 'bob@gmail.com' });
  });

  it('requires login', async () => {
    assert.equal((await call('GET', '/api/shipments')).status, 401);
    assert.equal((await call('POST', '/api/shipments', { body: domestic() })).status, 401);
  });

  it('creates a domestic shipment with server-made tracking id, status, estimate and first history row', async () => {
    const r = await call('POST', '/api/shipments', { token: alice.token, body: domestic({ deliveryType: 'Same Day' }) });
    assert.equal(r.status, 201);
    assert.equal(r.data.trackingId, `NCM-${year}-001`);
    assert.equal(r.data.status, 'Pending');
    assert.equal(r.data.destinationCountry, 'Nepal');
    assert.equal(r.data.route[0].nodeId, 'KATHMANDU');
    assert.equal(r.data.route.at(-1).nodeId, 'POKHARA');
    assert.ok(r.data.routeDistanceKm > 0);
    assert.equal(r.data.routeCalculatedBy, 'Automatic route planner');
    assert.equal(new Date(r.data.estimatedDelivery).toDateString(), new Date().toDateString()); // Same Day = +0

    const t = await call('GET', `/api/shipments/track/${r.data.trackingId}`, { token: alice.token });
    assert.equal(t.data.history.length, 1);
    assert.equal(t.data.history[0].status, 'Shipment Created');
  });

  it('ignores client attempts to set status / tracking id / owner / origin', async () => {
    const r = await call('POST', '/api/shipments', {
      token: alice.token,
      body: domestic({ status: 'Delivered', trackingId: 'HACK-1', user: '000000000000000000000000', originCountry: 'India' }),
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.status, 'Pending');
    assert.equal(r.data.trackingId, `NCM-${year}-002`);
    assert.equal(r.data.originCountry, 'Nepal');
    assert.equal(r.data.user, alice.user._id);
  });

  it('hands out unique tracking ids even when 10 shipments are created at once', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () =>
      call('POST', '/api/shipments', { token: bob.token, body: domestic() })));
    const ids = results.map((r) => r.data.trackingId);
    assert.ok(results.every((r) => r.status === 201));
    assert.equal(new Set(ids).size, 10);
  });

  it('computes estimated delivery per type (Express intl = +3 days, Standard intl = +7)', async () => {
    const days = (d) => Math.round((new Date(d) - Date.now()) / 864e5);
    const express = await call('POST', '/api/shipments', { token: alice.token, body: international() });
    const standard = await call('POST', '/api/shipments', { token: alice.token, body: international({ deliveryType: 'Standard' }) });
    assert.equal(days(express.data.estimatedDelivery), 3);
    assert.equal(days(standard.data.estimatedDelivery), 7);
    assert.ok(express.data.route.some((stop) => stop.mode === 'air'));
    assert.match(express.data.route.at(-1).name, /San Francisco via/);
  });

  it('applies the same validation rules as the PHP app', async () => {
    const bad = [
      [domestic({ senderPhone: '1234567890' }), 'sender phone'],
      [domestic({ recipientPhone: '9712' }), 'recipient phone'],
      [domestic({ destinationCity: 'Atlantis' }), 'destination city'],
      [domestic({ packageWeight: 0 }), 'weight'],
      [domestic({ packageWeight: -3 }), 'weight'],
      [domestic({ packageType: 'Bomb' }), 'package type'],
      [domestic({ paymentMethod: 'Bitcoin' }), 'payment method'],
      [domestic({ senderName: '' }), 'required'],
      [domestic({ shipmentType: 'Interstellar' }), 'required'],
      [international({ senderPhone: '9801234567' }), 'sender phone'],
      [international({ customsValue: '' }), 'customs value'],
      [international({ customsDeclaration: '' }), 'customs declaration'],
      [international({ deliveryType: 'Same Day' }), 'delivery type'],
      [international({ destinationCountry: 'Narnia' }), 'destination country'],
    ];
    for (const [body, text] of bad) {
      const r = await call('POST', '/api/shipments', { token: alice.token, body });
      assert.equal(r.status, 400, text);
      assert.match(r.data.message, new RegExp(text, 'i'));
    }
  });

  it("lists only the caller's own shipments, newest first", async () => {
    const mine = await call('GET', '/api/shipments', { token: alice.token });
    assert.ok(mine.data.length >= 4);
    assert.ok(mine.data.every((s) => s.user === alice.user._id));
    const times = mine.data.map((s) => +new Date(s.createdAt));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });

  it("hides other people's shipments from tracking (404, same as 'not found')", async () => {
    const id = `NCM-${year}-001`; // alice's
    assert.equal((await call('GET', `/api/shipments/track/${id}`, { token: alice.token })).status, 200);
    assert.equal((await call('GET', `/api/shipments/track/${id}`, { token: bob.token })).status, 404);
    assert.equal((await call('GET', `/api/shipments/track/${id.toLowerCase()}`, { token: alice.token })).status, 200); // case-insensitive
    const nope = await call('GET', '/api/shipments/track/NCM-9999-999', { token: alice.token });
    assert.match(nope.data.message, /No shipment found with tracking ID: NCM-9999-999/);
  });

  it("stops one customer cancelling another's shipment", async () => {
    const s = (await call('GET', '/api/shipments', { token: alice.token })).data[0];
    assert.equal((await call('DELETE', `/api/shipments/${s._id}`, { token: bob.token })).status, 404);
    assert.ok(await Shipment.exists({ _id: s._id }));
    assert.equal((await call('DELETE', `/api/shipments/${s._id}`, { token: alice.token })).status, 200);
    assert.ok(!(await Shipment.exists({ _id: s._id })));
    assert.equal(await TrackingHistory.countDocuments({ shipment: s._id }), 0); // history cleaned up too
  });

  it('returns 404 (not a crash) for malformed ids', async () => {
    assert.equal((await call('DELETE', '/api/shipments/not-an-id', { token: alice.token })).status, 404);
  });

  it('refuses to cancel a delivered shipment', async () => {
    const s = (await call('GET', '/api/shipments', { token: alice.token })).data[0];
    await Shipment.updateOne({ _id: s._id }, { status: 'Delivered' });
    const r = await call('DELETE', `/api/shipments/${s._id}`, { token: alice.token });
    assert.equal(r.status, 400);
  });
});

describe('profile', () => {
  it('updates the name and password; the new password works, the old one does not', async () => {
    const { token } = await registerAndLogin({ name: 'Pat Profile', email: 'pat@gmail.com' });
    assert.equal((await call('PUT', '/api/users/me', { token, body: { name: 'Pat 99' } })).status, 400);
    assert.equal((await call('PUT', '/api/users/me', { token, body: { name: 'Pat New', password: 'weak' } })).status, 400);
    const ok = await call('PUT', '/api/users/me', { token, body: { name: 'Pat New', password: 'newpass9' } });
    assert.equal(ok.data.user.name, 'Pat New');
    assert.equal((await call('POST', '/api/auth/login', { body: { email: 'pat@gmail.com', password: 'abc123' } })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { body: { email: 'pat@gmail.com', password: 'newpass9' } })).status, 200);
  });
  it('does not allow changing email or role through the profile endpoint', async () => {
    const { token, user } = await registerAndLogin({ name: 'Eve Evil', email: 'eve@gmail.com' });
    await call('PUT', '/api/users/me', { token, body: { name: 'Eve Evil', email: 'x@gmail.com', role: 'admin' } });
    const u = await User.findById(user._id);
    assert.equal(u.email, 'eve@gmail.com');
    assert.equal(u.role, 'user');
  });
});

describe('contact form (public)', () => {
  it('saves a valid message and rejects invalid ones', async () => {
    const good = { name: 'Visitor Name', email: 'v@gmail.com', phone: '9801234567', subject: 'Quote', message: 'Hello' };
    assert.equal((await call('POST', '/api/contact', { body: good })).status, 201);
    assert.equal((await call('POST', '/api/contact', { body: { ...good, name: 'X1' } })).status, 400);
    assert.equal((await call('POST', '/api/contact', { body: { ...good, email: 'nope' } })).status, 400);
    assert.equal((await call('POST', '/api/contact', { body: { ...good, message: '' } })).status, 400);
  });
});

describe('admin', () => {
  let admin, user, shipmentId, trackingId;
  before(async () => {
    await User.create({ name: 'Root Admin', email: 'root@gmail.com', phone: '9800000000', address: 'KTM',
      password: await bcrypt.hash('admin123', 10), role: 'admin' });
    admin = (await call('POST', '/api/auth/login', { body: { email: 'root@gmail.com', password: 'admin123' } })).data;
    user = await registerAndLogin({ name: 'Cara Customer', email: 'cara@gmail.com' });
    const s = await call('POST', '/api/shipments', { token: user.token, body: domestic() });
    shipmentId = s.data._id;
    trackingId = s.data.trackingId;
  });

  it('every admin route is closed to customers (403) and to anonymous callers (401)', async () => {
    const routes = [
      ['GET', '/api/admin/shipments'], ['GET', `/api/admin/shipments/${trackingId}`],
      ['PATCH', `/api/admin/shipments/${shipmentId}/status`], ['DELETE', `/api/admin/shipments/${shipmentId}`],
      ['GET', '/api/admin/users'], ['DELETE', `/api/admin/users/${user.user._id}`],
      ['POST', '/api/admin/services'], ['DELETE', `/api/admin/services/${shipmentId}`],
      ['GET', '/api/admin/messages'], ['PATCH', `/api/admin/messages/${shipmentId}/read`],
      ['DELETE', `/api/admin/messages/${shipmentId}`],
      ['GET', '/api/admin/logistics-network'], ['POST', '/api/admin/logistics-nodes'],
      ['POST', `/api/admin/shipments/${shipmentId}/recalculate-route`],
    ];
    for (const [m, url] of routes) {
      assert.equal((await call(m, url, { token: user.token, body: {} })).status, 403, `customer ${m} ${url}`);
      assert.equal((await call(m, url, { body: {} })).status, 401, `anon ${m} ${url}`);
    }
  });

  it('lists all shipments with customer name/email populated and no password', async () => {
    const r = await call('GET', '/api/admin/shipments', { token: admin.token });
    assert.equal(r.status, 200);
    const mine = r.data.find((s) => s.trackingId === trackingId);
    assert.equal(mine.user.name, 'Cara Customer');
    assert.equal(mine.user.password, undefined);
  });

  it('returns shipment detail with history', async () => {
    const r = await call('GET', `/api/admin/shipments/${trackingId}`, { token: admin.token });
    assert.equal(r.data.trackingId, trackingId);
    assert.equal(r.data.history.length, 1);
    assert.equal((await call('GET', '/api/admin/shipments/NCM-0000-000', { token: admin.token })).status, 404);
  });

  it('walks the full workflow Pending → Pickup Scheduled → Picked Up → Repacked → In Transit → Out For Delivery → Delivered, logging history', async () => {
    for (const status of ['Pickup Scheduled', 'Picked Up', 'Repacked', 'In Transit', 'Out For Delivery', 'Delivered']) {
      const r = await call('PATCH', `/api/admin/shipments/${shipmentId}/status`, { token: admin.token, body: { status } });
      assert.equal(r.status, 200, status);
      assert.match(r.data.message, new RegExp(status));
    }
    const t = await call('GET', `/api/shipments/track/${trackingId}`, { token: user.token });
    assert.deepEqual(t.data.history.map((h) => h.status), ['Shipment Created', 'Pickup Scheduled', 'Picked Up', 'Repacked', 'In Transit', 'Out For Delivery', 'Delivered']);
    assert.equal(t.data.shipment.status, 'Delivered');
    assert.equal(t.data.history[1].remarks, 'Status updated to Pickup Scheduled');
  });

  it('refuses illegal transitions and unknown statuses', async () => {
    const s = (await call('POST', '/api/shipments', { token: user.token, body: domestic() })).data;
    const patch = (status) => call('PATCH', `/api/admin/shipments/${s._id}/status`, { token: admin.token, body: { status } });
    assert.equal((await patch('Delivered')).status, 400);        // skipping steps
    assert.equal((await patch('In Transit')).status, 400);       // skipping steps
    assert.equal((await patch('Hacked')).status, 400);           // not a status
    assert.equal((await patch({ $ne: 1 })).status, 400);         // injection attempt
    assert.equal((await patch('Rejected')).status, 200);
    assert.equal((await patch('Pickup Scheduled')).status, 400); // Rejected is final
    assert.equal(await TrackingHistory.countDocuments({ shipment: s._id }), 2); // only the valid change was logged
  });

  it('two simultaneous status changes: exactly one wins, one history row', async () => {
    const s = (await call('POST', '/api/shipments', { token: user.token, body: domestic() })).data;
    const go = () => call('PATCH', `/api/admin/shipments/${s._id}/status`, { token: admin.token, body: { status: 'Pickup Scheduled' } });
    const codes = (await Promise.all([go(), go()])).map((r) => r.status).sort();
    assert.ok(codes.includes(200));
    assert.ok(!codes.includes(500));
    assert.equal(await TrackingHistory.countDocuments({ shipment: s._id, status: 'Pickup Scheduled' }), 1);
  });

  it('admin can delete any shipment', async () => {
    const s = (await call('POST', '/api/shipments', { token: user.token, body: domestic() })).data;
    assert.equal((await call('DELETE', `/api/admin/shipments/${s._id}`, { token: admin.token })).status, 200);
    assert.equal((await call('DELETE', `/api/admin/shipments/${s._id}`, { token: admin.token })).status, 404);
  });

  it('lists customers only, and refuses to delete an admin', async () => {
    const list = await call('GET', '/api/admin/users', { token: admin.token });
    assert.ok(list.data.length >= 1 && list.data.every((u) => u.role !== 'admin' && u.password === undefined));
    const adminId = (await User.findOne({ role: 'admin' }))._id;
    assert.equal((await call('DELETE', `/api/admin/users/${adminId}`, { token: admin.token })).status, 400);
    assert.ok(await User.exists({ _id: adminId }));
    const victim = await registerAndLogin({ name: 'Del Me', email: 'delme@gmail.com' });
    assert.equal((await call('DELETE', `/api/admin/users/${victim.user._id}`, { token: admin.token })).status, 200);
    // the deleted user's token stops working immediately
    assert.equal((await call('GET', '/api/auth/me', { token: victim.token })).status, 401);
  });

  it('services: upload with image, appears publicly, delete removes record and file', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const form = new FormData();
    form.append('title', 'Test Service'); form.append('description', 'Made by a test');
    form.append('service_image', new Blob([png], { type: 'image/png' }), '../../evil name.png');
    const add = await call('POST', '/api/admin/services', { token: admin.token, form });
    assert.equal(add.status, 201);
    assert.match(add.data.imagePath, /^uploads\/services\/\d+_[A-Za-z0-9_-]+\.png$/); // sanitized name, no path tricks
    const file = path.resolve(add.data.imagePath);
    assert.ok(fs.existsSync(file));

    const pub = await call('GET', '/api/services');
    assert.ok(pub.data.some((s) => s.title === 'Test Service'));
    assert.equal((await fetch(`${base}/${add.data.imagePath}`)).status, 200); // image is served

    assert.equal((await call('DELETE', `/api/admin/services/${add.data._id}`, { token: admin.token })).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(!fs.existsSync(file));
  });

  it('services: rejects non-images, missing image, missing fields — and leaves no stray file', async () => {
    const before = fs.readdirSync('uploads/services').length;
    const f1 = new FormData();
    f1.append('title', 'Bad'); f1.append('description', 'x');
    f1.append('service_image', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
    assert.equal((await call('POST', '/api/admin/services', { token: admin.token, form: f1 })).status, 400);

    const f2 = new FormData(); f2.append('title', 'No image'); f2.append('description', 'x');
    assert.equal((await call('POST', '/api/admin/services', { token: admin.token, form: f2 })).status, 400);

    const png = Buffer.from('iVBORw0KGgo=', 'base64');
    const f3 = new FormData(); f3.append('title', ''); f3.append('description', 'x');
    f3.append('service_image', new Blob([png], { type: 'image/png' }), 'a.png');
    assert.equal((await call('POST', '/api/admin/services', { token: admin.token, form: f3 })).status, 400);
    assert.equal(fs.readdirSync('uploads/services').length, before);
  });

  it('manages logistics nodes/connections and recalculates shipment routes', async () => {
    const network = await call('GET', '/api/admin/logistics-network', { token: admin.token });
    assert.equal(network.status, 200);
    assert.ok(network.data.nodes.length > 10 && network.data.connections.length > 10);

    const addedNode = await call('POST', '/api/admin/logistics-nodes', { token: admin.token, body: {
      nodeId: 'TEST_HUB', name: 'Test Hub', city: 'Test City', country: 'Nepal', type: 'hub',
      latitude: 27.5, longitude: 85.5,
    } });
    assert.equal(addedNode.status, 201);
    const addedConnection = await call('POST', '/api/admin/logistics-connections', { token: admin.token, body: {
      from: 'KATHMANDU', to: 'TEST_HUB', mode: 'road', distanceKm: 25, durationHours: 1,
    } });
    assert.equal(addedConnection.status, 201);
    const toggled = await call('PATCH', `/api/admin/logistics-connections/${addedConnection.data._id}`, {
      token: admin.token, body: { active: false },
    });
    assert.equal(toggled.data.active, false);

    const recalc = await call('POST', `/api/admin/shipments/${shipmentId}/recalculate-route`, { token: admin.token });
    assert.equal(recalc.status, 200);
    assert.ok(recalc.data.shipment.routeNodesExplored > 0);
    assert.ok(Number.isFinite(recalc.data.shipment.routeComputationMs));

    assert.equal((await call('DELETE', `/api/admin/logistics-nodes/${addedNode.data._id}`, { token: admin.token })).status, 200);
    const refreshed = await call('GET', '/api/admin/logistics-network', { token: admin.token });
    assert.ok(!refreshed.data.connections.some((x) => x._id === addedConnection.data._id));
  });

  it('messages: list, mark read, delete', async () => {
    const list = await call('GET', '/api/admin/messages', { token: admin.token });
    assert.ok(list.data.length >= 1);
    const m = list.data[0];
    assert.equal(m.status, 'new');
    assert.equal((await call('PATCH', `/api/admin/messages/${m._id}/read`, { token: admin.token })).status, 200);
    const after = (await call('GET', '/api/admin/messages', { token: admin.token })).data.find((x) => x._id === m._id);
    assert.equal(after.status, 'read');
    assert.equal((await call('DELETE', `/api/admin/messages/${m._id}`, { token: admin.token })).status, 200);
    assert.equal((await call('DELETE', `/api/admin/messages/${m._id}`, { token: admin.token })).status, 404);
  });
});

describe('international pricing', () => {
  let adminToken, customer, destination, officialRate, officialShipment, referenceShipment;

  const rateBody = (overrides = {}) => ({
    destination: destination?._id,
    serviceType: 'international_parcel',
    deliverySpeed: 'Standard',
    currency: 'USD',
    rateSourceType: 'friendship_official',
    rateSourceName: 'Friendship test tariff',
    effectiveFrom: '2020-01-01T00:00:00.000Z',
    effectiveTo: null,
    active: true,
    weightRules: { minimumKg: 0.5, maximumKg: 20, useChargeableWeight: false, volumetricDivisor: null, roundingIncrementKg: 0.5 },
    pricingMethod: 'fixed_slabs',
    fixedSlabs: [{ minKg: 0.5, maxKg: 20, price: 100 }],
    perKgTiers: [],
    additionalCharges: [{ code: 'HANDLING', label: 'Handling', calculationType: 'fixed', amount: 5, optional: false, active: true }],
    changeReason: 'Automated integration test',
    ...overrides,
  });

  before(async () => {
    const password = await bcrypt.hash('admin123', 10);
    await User.create({ name: 'Pricing Admin', email: 'pricing-admin@gmail.com', phone: '9800000011', address: 'Kathmandu', password, role: 'admin' });
    adminToken = (await call('POST', '/api/auth/login', { body: { email: 'pricing-admin@gmail.com', password: 'admin123' } })).data.token;
    customer = await registerAndLogin({ name: 'Pricing Customer', email: 'pricing-customer@gmail.com' });
  });

  it('protects rate management with admin authorization', async () => {
    assert.equal((await call('GET', '/api/admin/pricing/rates')).status, 401);
    assert.equal((await call('GET', '/api/admin/pricing/rates', { token: customer.token })).status, 403);
  });

  it('creates a destination, official/reference rates, and audit history', async () => {
    const destinationResponse = await call('POST', '/api/admin/pricing/destinations', { token: adminToken, body: {
      countryCode: 'US', countryName: 'United States', active: true,
      services: { internationalParcel: true, commercialCargo: true }, notes: 'Pricing integration test',
    } });
    assert.equal(destinationResponse.status, 201);
    destination = destinationResponse.data;

    const official = await call('POST', '/api/admin/pricing/rates', { token: adminToken, body: rateBody() });
    assert.equal(official.status, 201);
    officialRate = official.data;
    const reference = await call('POST', '/api/admin/pricing/rates', { token: adminToken, body: rateBody({
      deliverySpeed: 'Express', rateSourceType: 'reference', rateSourceName: 'Indicative carrier reference',
    }) });
    assert.equal(reference.status, 201);
    assert.equal((await call('POST', '/api/admin/pricing/rates', { token: adminToken, body: rateBody({
      deliverySpeed: 'Same Day', effectiveFrom: '2099-01-01T00:00:00.000Z', rateSourceName: 'Future tariff',
    }) })).status, 201);

    const history = await call('GET', `/api/admin/pricing/rates/${officialRate._id}/history`, { token: adminToken });
    assert.equal(history.status, 200);
    assert.equal(history.data[0].action, 'created');
    assert.equal(history.data[0].administratorSnapshot.email, 'pricing-admin@gmail.com');
  });

  it('labels official, reference, and unavailable estimates distinctly', async () => {
    const request = { countryCode: 'US', serviceType: 'international_parcel', actualWeightKg: 2 };
    const official = await call('POST', '/api/pricing/estimate', { token: customer.token, body: { ...request, deliverySpeed: 'Standard' } });
    assert.equal(official.status, 200);
    assert.equal(official.data.classification, 'official_estimate');
    assert.equal(official.data.estimatedTotal, 105);
    assert.equal(official.data.confirmedPayableAmount, null);

    const reference = await call('POST', '/api/pricing/estimate', { token: customer.token, body: { ...request, deliverySpeed: 'Express' } });
    assert.equal(reference.data.classification, 'reference_estimate');
    assert.equal(reference.data.requiresAdministratorQuotation, true);
    assert.equal(reference.data.confirmedPayableAmount, null);

    const unavailable = await call('POST', '/api/pricing/estimate', { token: customer.token, body: { ...request, deliverySpeed: 'Same Day' } });
    assert.equal(unavailable.status, 200);
    assert.equal(unavailable.data.available, false);
    assert.equal(unavailable.data.classification, 'quotation_required');
  });

  it('keeps the booked official-rate snapshot immutable after a rate replacement', async () => {
    const created = await call('POST', '/api/shipments', { token: customer.token, body: international({
      deliveryType: 'Standard', shippingService: 'international_parcel', packageWeight: 2,
      selectedAdditionalChargeCodes: [],
    }) });
    assert.equal(created.status, 201);
    assert.equal(created.data.pricingStatus, 'official_estimate');
    assert.equal(created.data.pricingEstimateSnapshot.estimatedTotal, 105);
    officialShipment = created.data;

    const replacement = await call('POST', `/api/admin/pricing/rates/${officialRate._id}/replace`, { token: adminToken, body: rateBody({
      effectiveFrom: new Date().toISOString(), fixedSlabs: [{ minKg: 0.5, maxKg: 20, price: 200 }],
      replacementReason: 'New tariff for snapshot test',
    }) });
    assert.equal(replacement.status, 201);

    const current = await call('POST', '/api/pricing/estimate', { token: customer.token, body: {
      countryCode: 'US', serviceType: 'international_parcel', deliverySpeed: 'Standard', actualWeightKg: 2,
    } });
    assert.equal(current.data.estimatedTotal, 205);
    const shipments = await call('GET', '/api/shipments', { token: customer.token });
    const booked = shipments.data.find((item) => item._id === officialShipment._id);
    assert.equal(booked.pricingEstimateSnapshot.estimatedTotal, 105);

    const history = await call('GET', `/api/admin/pricing/rates/${officialRate._id}/history`, { token: adminToken });
    assert.ok(history.data.some((entry) => entry.action === 'replaced'));
    assert.ok(history.data.some((entry) => entry.previousRate && entry.newRate));
  });

  it('confirms an official estimate without changing its snapshot', async () => {
    const confirmed = await call('POST', `/api/admin/shipments/${officialShipment._id}/pricing/confirm-estimate`, { token: adminToken });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.data.shipment.pricingStatus, 'confirmed');
    assert.equal(confirmed.data.shipment.confirmedPricingSnapshot.payableTotal, 105);
    assert.equal(confirmed.data.shipment.pricingEstimateSnapshot.estimatedTotal, 105);
  });

  it('refuses direct confirmation of reference rates and supports a manual quotation', async () => {
    const created = await call('POST', '/api/shipments', { token: customer.token, body: international({
      deliveryType: 'Express', shippingService: 'international_parcel', packageWeight: 2,
    }) });
    assert.equal(created.status, 201);
    assert.equal(created.data.pricingStatus, 'reference_estimate');
    referenceShipment = created.data;
    assert.equal((await call('POST', `/api/admin/shipments/${created.data._id}/pricing/confirm-estimate`, { token: adminToken })).status, 400);

    const quote = await call('POST', '/api/admin/pricing/quotes', { token: adminToken, body: {
      shipment: created.data._id, destinationCountry: 'United States', destinationCountryCode: 'US',
      serviceType: 'international_parcel', deliverySpeed: 'Express', actualWeightKg: 2,
      volumetricWeightKg: null, chargeableWeightKg: 2, currency: 'USD', baseCharge: 120,
      additionalCharges: [{ code: 'DOC', label: 'Documentation', amount: 5 }], status: 'sent',
      adminNotes: 'Confirmed cargo availability is handled separately.',
    } });
    assert.equal(quote.status, 201);
    assert.equal(quote.data.totalAmount, 125);

    const confirmed = await call('POST', `/api/admin/pricing/quotes/${quote.data._id}/confirm`, { token: adminToken });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.data.shipment.pricingStatus, 'confirmed');
    assert.equal(confirmed.data.shipment.confirmedPricingSnapshot.confirmationType, 'manual_quotation');
    assert.equal(confirmed.data.shipment.confirmedPricingSnapshot.payableTotal, 125);
    assert.equal(confirmed.data.shipment.pricingEstimateSnapshot.classification, 'reference_estimate');
  });
});

describe('robustness', () => {
  it('malformed JSON gives 400, unknown API route gives JSON 404, never a stack trace', async () => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
    assert.equal(res.status, 400);
    assert.ok((await res.json()).message);
    const nf = await call('GET', '/api/nope');
    assert.equal(nf.status, 404);
    assert.ok(nf.data.message);
  });
  it('sets security headers and hides the framework', async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });
});
