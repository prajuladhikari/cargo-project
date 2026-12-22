import { Shipment } from '../models/Shipment.js';
import { TrackingHistory } from '../models/TrackingHistory.js';
import { User } from '../models/User.js';
import { Service } from '../models/Service.js';
import { ContactMessage } from '../models/ContactMessage.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { STATUSES, TRANSITIONS } from '../utils/constants.js';
import { parseStatusUpdate } from '../utils/validators.js';
import { removeServiceImage } from '../middleware/upload.js';
import { removeShipment } from './shipments.js';
import { LogisticsNode } from '../models/LogisticsNode.js';
import { LogisticsConnection } from '../models/LogisticsConnection.js';
import { Flight } from '../models/Flight.js';
import { ensureDefaultNetwork, planShipmentRoute } from '../services/routePlanner.js';
import { ShippingQuote } from '../models/ShippingQuote.js';

// ------------------------------------------------------------------ shipments
export const listShipments = asyncHandler(async (_req, res) => {
  res.json(await Shipment.find().populate('user', 'name email').populate('activeQuote').sort({ createdAt: -1 }));
});

export const getShipment = asyncHandler(async (req, res) => {
  const shipment = await Shipment.findOne({ trackingId: String(req.params.trackingId).trim().toUpperCase() })
    .populate('user', 'name email').populate('activeQuote')
    .lean();
  if (!shipment) throw new HttpError(404, 'Shipment not found.');
  const history = await TrackingHistory.find({ shipment: shipment._id }).sort({ createdAt: 1, _id: 1 }).lean();
  const quotes = await ShippingQuote.find({ shipment: shipment._id }).sort({ createdAt: -1 }).lean();
  res.json({ ...shipment, history, quotes });
});

export const confirmEstimatedPrice = asyncHandler(async (req, res) => {
  const shipment = await Shipment.findById(req.params.id);
  if (!shipment) throw new HttpError(404, 'Shipment not found');
  const estimate = shipment.pricingEstimateSnapshot;
  if (shipment.pricingStatus !== 'official_estimate' || estimate?.rateSourceType !== 'friendship_official')
    throw new HttpError(400, 'Only an official Friendship Export estimate can be confirmed directly');
  shipment.confirmedPricingSnapshot = { confirmationType: 'official_rate_confirmation', currency: estimate.currency,
    baseCharge: estimate.baseCharge, additionalCharges: estimate.additionalCharges || [], payableTotal: estimate.estimatedTotal,
    confirmedBy: req.user._id, confirmedAt: new Date(), validUntil: null,
    notes: typeof req.body.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : '' };
  shipment.pricingStatus = 'confirmed'; await shipment.save();
  res.json({ message: 'Official estimated price confirmed as payable', shipment });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const { error: validationError, value } = parseStatusUpdate(req.body);
  if (validationError) throw new HttpError(400, validationError);
  const { status, location, remarks, occurredAt } = value;
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status value');

  const shipment = await Shipment.findById(req.params.id);
  if (!shipment) throw new HttpError(404, 'Shipment not found');

  const current = shipment.status;
  if (!(TRANSITIONS[current] || []).includes(status))
    throw new HttpError(400, `Invalid status transition from '${current}' to '${status}'`);

  // Only update if the status is still what we just read, so two admins can't apply conflicting changes
  const updated = await Shipment.findOneAndUpdate({ _id: shipment._id, status: current }, { status }, { new: true });
  if (!updated) throw new HttpError(409, 'This shipment was just updated by someone else. Please refresh.');

  await TrackingHistory.create({ shipment: shipment._id, status, location, remarks, occurredAt, source: 'admin' });
  res.json({ message: `Status updated to '${status}' (Tracking ID: ${shipment.trackingId})`, shipment: updated });
});

export const deleteShipment = asyncHandler(async (req, res) => {
  if (!(await Shipment.exists({ _id: req.params.id }))) throw new HttpError(404, 'Shipment not found');
  await removeShipment(req.params.id);
  res.json({ message: 'Shipment deleted successfully' });
});

export const recalculateRoute = asyncHandler(async (req, res) => {
  const shipment = await Shipment.findById(req.params.id);
  if (!shipment) throw new HttpError(404, 'Shipment not found');
  const plan = await planShipmentRoute(shipment);
  Object.assign(shipment, plan);
  await shipment.save();
  res.json({ message: 'Route recalculated successfully', shipment });
});

export const refreshShipmentRoute = asyncHandler(async (req, res) => {
  const shipment = await Shipment.findById(req.params.id);
  if (!shipment) throw new HttpError(404, 'Shipment not found');
  let plan;
  try {
    plan = await planShipmentRoute({ ...shipment.toObject(), routePlanningDate: new Date() });
  } catch (error) {
    throw new HttpError(502, `Could not refresh flight itinerary: ${error.message}`);
  }
  Object.assign(shipment, plan);
  await shipment.save();
  res.json({ message: 'Route refreshed from current flight schedules', shipment });
});

// --------------------------------------------------------- logistics network
const text = (value) => typeof value === 'string' ? value.trim() : '';
const number = (value) => value === '' || value == null ? NaN : Number(value);

export const getLogisticsNetwork = asyncHandler(async (_req, res) => {
  await ensureDefaultNetwork();
  const [nodes, connections] = await Promise.all([
    LogisticsNode.find().sort({ country: 1, city: 1 }), LogisticsConnection.find().sort({ from: 1, to: 1 }),
  ]);
  res.json({ nodes, connections });
});

export const addLogisticsNode = asyncHandler(async (req, res) => {
  const value = {
    nodeId: text(req.body.nodeId).toUpperCase(), name: text(req.body.name), city: text(req.body.city),
    country: text(req.body.country), type: text(req.body.type), latitude: number(req.body.latitude),
    longitude: number(req.body.longitude), iataCode: text(req.body.iataCode).toUpperCase(),
    icaoCode: text(req.body.icaoCode).toUpperCase(), timezone: text(req.body.timezone), active: req.body.active !== false,
  };
  if (!value.iataCode) delete value.iataCode;
  if (!value.icaoCode) delete value.icaoCode;
  if (!value.timezone) delete value.timezone;
  if (!/^[A-Z0-9_]{2,30}$/.test(value.nodeId) || !value.name || !value.city || !value.country ||
      !['hub', 'airport', 'seaport'].includes(value.type) || !Number.isFinite(value.latitude) ||
      value.latitude < -90 || value.latitude > 90 || !Number.isFinite(value.longitude) ||
      value.longitude < -180 || value.longitude > 180 ||
      (value.type === 'airport' && (!/^[A-Z]{3}$/.test(value.iataCode || '') || !value.timezone)))
    throw new HttpError(400, 'Invalid logistics node');
  try { res.status(201).json(await LogisticsNode.create(value)); }
  catch (error) {
    if (error?.code === 11000) throw new HttpError(409, 'Node ID already exists');
    throw error;
  }
});

export const updateLogisticsNode = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) updates.name = text(req.body.name);
  if (req.body.city !== undefined) updates.city = text(req.body.city);
  if (req.body.country !== undefined) updates.country = text(req.body.country);
  if (req.body.type !== undefined) updates.type = text(req.body.type);
  if (req.body.latitude !== undefined) updates.latitude = number(req.body.latitude);
  if (req.body.longitude !== undefined) updates.longitude = number(req.body.longitude);
  if (req.body.iataCode !== undefined) updates.iataCode = text(req.body.iataCode).toUpperCase();
  if (req.body.icaoCode !== undefined) updates.icaoCode = text(req.body.icaoCode).toUpperCase();
  if (req.body.timezone !== undefined) updates.timezone = text(req.body.timezone);
  if (req.body.active !== undefined) updates.active = req.body.active === true;
  if ((updates.type && !['hub', 'airport', 'seaport'].includes(updates.type)) ||
      (updates.latitude !== undefined && (!Number.isFinite(updates.latitude) || updates.latitude < -90 || updates.latitude > 90)) ||
      (updates.longitude !== undefined && (!Number.isFinite(updates.longitude) || updates.longitude < -180 || updates.longitude > 180)) ||
      (updates.iataCode !== undefined && updates.iataCode && !/^[A-Z]{3}$/.test(updates.iataCode)) ||
      ['name', 'city', 'country'].some((key) => key in updates && !updates[key]))
    throw new HttpError(400, 'Invalid logistics node');
  const node = await LogisticsNode.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!node) throw new HttpError(404, 'Logistics node not found');
  res.json(node);
});

export const deleteLogisticsNode = asyncHandler(async (req, res) => {
  const node = await LogisticsNode.findByIdAndDelete(req.params.id);
  if (!node) throw new HttpError(404, 'Logistics node not found');
  await LogisticsConnection.deleteMany({ $or: [{ from: node.nodeId }, { to: node.nodeId }] });
  await Flight.deleteMany({ $or: [{ 'departureAirport.nodeId': node.nodeId }, { 'arrivalAirport.nodeId': node.nodeId }] });
  res.json({ message: 'Node and its connections deleted' });
});

export const addLogisticsConnection = asyncHandler(async (req, res) => {
  const value = {
    from: text(req.body.from).toUpperCase(), to: text(req.body.to).toUpperCase(), mode: text(req.body.mode),
    distanceKm: number(req.body.distanceKm), durationHours: number(req.body.durationHours), active: req.body.active !== false,
  };
  if (!value.from || !value.to || value.from === value.to || !['road', 'air', 'sea'].includes(value.mode) ||
      !Number.isFinite(value.distanceKm) || value.distanceKm < 0 || !Number.isFinite(value.durationHours) || value.durationHours < 0)
    throw new HttpError(400, 'Invalid logistics connection');
  const nodes = await LogisticsNode.find({ nodeId: { $in: [value.from, value.to] } }).select('_id nodeId');
  if (nodes.length !== 2) throw new HttpError(400, 'Both connection nodes must exist');
  const nodesByCode = new Map(nodes.map((node) => [node.nodeId, node._id]));
  value.fromNode = nodesByCode.get(value.from);
  value.toNode = nodesByCode.get(value.to);
  try { res.status(201).json(await LogisticsConnection.create(value)); }
  catch (error) {
    if (error?.code === 11000) throw new HttpError(409, 'Connection already exists');
    throw error;
  }
});

export const updateLogisticsConnection = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.mode !== undefined) updates.mode = text(req.body.mode);
  if (req.body.distanceKm !== undefined) updates.distanceKm = number(req.body.distanceKm);
  if (req.body.durationHours !== undefined) updates.durationHours = number(req.body.durationHours);
  if (req.body.active !== undefined) updates.active = req.body.active === true;
  if ((updates.mode && !['road', 'air', 'sea'].includes(updates.mode)) ||
      (updates.distanceKm !== undefined && (!Number.isFinite(updates.distanceKm) || updates.distanceKm < 0)) ||
      (updates.durationHours !== undefined && (!Number.isFinite(updates.durationHours) || updates.durationHours < 0)))
    throw new HttpError(400, 'Invalid logistics connection');
  const item = await LogisticsConnection.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!item) throw new HttpError(404, 'Logistics connection not found');
  res.json(item);
});

export const deleteLogisticsConnection = asyncHandler(async (req, res) => {
  if (!(await LogisticsConnection.findByIdAndDelete(req.params.id))) throw new HttpError(404, 'Logistics connection not found');
  res.json({ message: 'Connection deleted' });
});

// ------------------------------------------------------------------ users
export const listUsers = asyncHandler(async (_req, res) => {
  res.json(await User.find({ role: { $ne: 'admin' } }).sort({ createdAt: -1 }));
});

export const deleteUser = asyncHandler(async (req, res) => {
  // admins can never be deleted through this endpoint
  const deleted = await User.findOneAndDelete({ _id: req.params.id, role: { $ne: 'admin' } });
  if (!deleted) throw new HttpError(400, 'Unable to remove user. Please try again.');
  res.json({ message: 'User removed successfully.' });
});

// ------------------------------------------------------------------ services
export const addService = asyncHandler(async (req, res) => {
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const imagePath = req.file ? `uploads/services/${req.file.filename}` : '';

  if (!title || !description || !imagePath || title.length > 100 || description.length > 2000) {
    removeServiceImage(imagePath); // don't leave an orphaned file behind
    throw new HttpError(400, 'Unable to save service. Please try again.');
  }
  res.status(201).json(await Service.create({ title, description, imagePath }));
});

export const deleteService = asyncHandler(async (req, res) => {
  const service = await Service.findByIdAndDelete(req.params.id);
  if (!service) throw new HttpError(404, 'Service not found');
  removeServiceImage(service.imagePath);
  res.json({ message: 'Service removed successfully.' });
});

// ------------------------------------------------------------------ contact messages
export const listMessages = asyncHandler(async (_req, res) => {
  res.json(await ContactMessage.find().sort({ createdAt: -1 }));
});

export const markMessageRead = asyncHandler(async (req, res) => {
  const msg = await ContactMessage.findByIdAndUpdate(req.params.id, { status: 'read' }, { new: true });
  if (!msg) throw new HttpError(404, 'Message not found');
  res.json({ message: 'ok' });
});

export const deleteMessage = asyncHandler(async (req, res) => {
  const msg = await ContactMessage.findByIdAndDelete(req.params.id);
  if (!msg) throw new HttpError(404, 'Message not found');
  res.json({ message: 'Message deleted successfully' });
});
