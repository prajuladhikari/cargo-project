/**
 * Creates the first admin account and the starting services (with their images).
 * Safe to run more than once: it never creates duplicates.
 *
 *   npm run seed
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Service } from '../src/models/Service.js';
import { isStrongPassword } from '../src/utils/validators.js';
import { ensureDefaultNetwork } from '../src/services/routePlanner.js';

const services = [
  ['Air Cargo', 'Express air freight for time-sensitive export shipments to major international destinations.', 'uploads/air.png'],
  ['Sea Cargo', 'Cost-effective sea freight for bulk shipments and containers, with complete customs clearance.', 'uploads/sea.png'],
  ['Courier Service', 'Fast and reliable courier delivery for documents and parcels across Nepal and worldwide.', 'uploads/courier.png'],
  ['Door-to-Door Delivery', 'Pickup from your doorstep and delivery straight to the recipient, tracked every step.', 'uploads/door.png'],
  ['Ground Transport', 'Dependable ground transportation with our own fleet covering all regions of Nepal.', 'uploads/truck.png'],
  ['Warehousing', 'Secure storage, inventory control and consolidation before your cargo ships out.', 'uploads/warehouse.png'],
  ['Export Packaging', 'Export-grade packaging so your goods arrive safe and customs-ready.', 'uploads/services/1765460665_packaging.png'],
];

const { MONGODB_URI, ADMIN_NAME = 'Site Admin', ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGODB_URI) throw new Error('MONGODB_URI is missing in .env');
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env');
if (!isStrongPassword(ADMIN_PASSWORD)) throw new Error('ADMIN_PASSWORD needs 6+ characters with letters and numbers only');

await connectDB(MONGODB_URI);

// 1. admin account
const email = ADMIN_EMAIL.trim().toLowerCase();
if (await User.exists({ email })) {
  console.log(`• Admin ${email} already exists — left unchanged`);
} else {
  await User.create({
    name: ADMIN_NAME, email, phone: '9800000000', address: 'Kathmandu, Nepal',
    password: await bcrypt.hash(ADMIN_PASSWORD, 10), role: 'admin',
  });
  console.log(`✅ Admin created: ${email}`);
}

// 2. copy the starter images into uploads/ (never overwrites existing files)
const from = path.resolve('seed-assets/uploads');
const to = path.resolve('uploads');
fs.cpSync(from, to, { recursive: true, force: false });

// 3. services
if ((await Service.countDocuments()) > 0) {
  console.log('• Services already exist — left unchanged');
} else {
  await Service.insertMany(services.map(([title, description, imagePath]) => ({ title, description, imagePath })));
  console.log(`✅ ${services.length} services added`);
}

// 4. default logistics network
await ensureDefaultNetwork();
console.log('✅ Logistics network is ready');

await mongoose.connection.close();
