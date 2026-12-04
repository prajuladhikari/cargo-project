import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { adminOnly, protect } from '../middleware/auth.js';
import { uploadServiceImage } from '../middleware/upload.js';
import { validateId } from '../middleware/validateId.js';
import * as auth from '../controllers/auth.js';
import * as pub from '../controllers/public.js';
import * as shipments from '../controllers/shipments.js';
import * as admin from '../controllers/admin.js';
import * as flights from '../controllers/flights.js';
import * as pricing from '../controllers/pricing.js';
import * as adminPricing from '../controllers/adminPricing.js';

const router = Router();
const limiter = (max, windowMinutes, message) =>
  rateLimit({ windowMs: windowMinutes * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { message },
    skip: () => process.env.NODE_ENV === 'test' });

// ---- public
router.get('/health', (_req, res) => res.json({ ok: true }));
router.get('/services', pub.listServices);
router.post('/contact', limiter(10, 60, 'Too many messages. Please try again later.'), pub.sendContact);

// ---- auth (rate limited to slow down password guessing)
const authLimit = limiter(30, 15, 'Too many attempts. Please try again in a few minutes.');
router.post('/auth/register', authLimit, auth.register);
router.post('/auth/login', authLimit, auth.login);
router.get('/auth/me', protect, auth.me);

// ---- logged-in customer
router.put('/users/me', protect, auth.updateProfile);
router.get('/shipments', protect, shipments.listMine);
router.post('/shipments', protect, shipments.create);
router.get('/shipments/track/:trackingId', protect, shipments.track); // must come before '/shipments/:id'
router.get('/shipments/track/:trackingId/live-flight', protect, flights.liveForShipment);
router.delete('/shipments/:id', protect, validateId(), shipments.cancel);
router.get('/pricing/destinations', protect, pricing.listDestinations);
router.post('/pricing/estimate', protect, pricing.estimate);

// ---- admin
const adminRouter = Router();
adminRouter.use(protect, adminOnly);
adminRouter.get('/shipments', admin.listShipments);
adminRouter.get('/shipments/:trackingId', admin.getShipment);
adminRouter.patch('/shipments/:id/status', validateId(), admin.updateStatus);
adminRouter.patch('/shipments/:id/flight', validateId(), flights.assignToShipment);
adminRouter.post('/shipments/:id/recalculate-route', validateId(), admin.recalculateRoute);
adminRouter.post('/shipments/:id/refresh-live-route', validateId(), admin.refreshShipmentRoute);
adminRouter.post('/shipments/:id/pricing/confirm-estimate', validateId(), admin.confirmEstimatedPrice);
adminRouter.delete('/shipments/:id', validateId(), admin.deleteShipment);
adminRouter.get('/logistics-network', admin.getLogisticsNetwork);
adminRouter.post('/logistics-nodes', admin.addLogisticsNode);
adminRouter.patch('/logistics-nodes/:id', validateId(), admin.updateLogisticsNode);
adminRouter.delete('/logistics-nodes/:id', validateId(), admin.deleteLogisticsNode);
adminRouter.post('/logistics-connections', admin.addLogisticsConnection);
adminRouter.patch('/logistics-connections/:id', validateId(), admin.updateLogisticsConnection);
adminRouter.delete('/logistics-connections/:id', validateId(), admin.deleteLogisticsConnection);
adminRouter.get('/flights', flights.list);
adminRouter.get('/flights/airlabs/test', flights.testAirLabs);
adminRouter.get('/flights/live-options', flights.liveOptions);
adminRouter.post('/flights/sync', flights.sync);
adminRouter.get('/pricing/destinations', adminPricing.listDestinations);
adminRouter.post('/pricing/destinations', adminPricing.addDestination);
adminRouter.patch('/pricing/destinations/:id', validateId(), adminPricing.updateDestination);
adminRouter.get('/pricing/rates', adminPricing.listRates);
adminRouter.post('/pricing/rates', adminPricing.addRate);
adminRouter.patch('/pricing/rates/:id', validateId(), adminPricing.updateRate);
adminRouter.post('/pricing/rates/:id/replace', validateId(), adminPricing.replaceRate);
adminRouter.get('/pricing/rates/:id/history', validateId(), adminPricing.rateHistory);
adminRouter.get('/pricing/quotes', adminPricing.listQuotes);
adminRouter.post('/pricing/quotes', adminPricing.addQuote);
adminRouter.patch('/pricing/quotes/:id', validateId(), adminPricing.updateQuote);
adminRouter.post('/pricing/quotes/:id/confirm', validateId(), adminPricing.confirmQuote);
adminRouter.get('/users', admin.listUsers);
adminRouter.delete('/users/:id', validateId(), admin.deleteUser);
adminRouter.post('/services', uploadServiceImage, admin.addService);
adminRouter.delete('/services/:id', validateId(), admin.deleteService);
adminRouter.get('/messages', admin.listMessages);
adminRouter.patch('/messages/:id/read', validateId(), admin.markMessageRead);
adminRouter.delete('/messages/:id', validateId(), admin.deleteMessage);
router.use('/admin', adminRouter);

export default router;
