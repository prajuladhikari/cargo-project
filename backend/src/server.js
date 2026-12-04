import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';

const { MONGODB_URI, JWT_SECRET, PORT = 5000 } = process.env;

if (!MONGODB_URI) throw new Error('MONGODB_URI is missing. Copy .env.example to .env and fill it in.');
if (!JWT_SECRET || JWT_SECRET.length < 16) throw new Error('JWT_SECRET is missing or too short (use at least 16 random characters).');
if (JWT_SECRET.startsWith('change-me')) console.warn('⚠️  JWT_SECRET is still the example value. Change it before deploying.');

await connectDB(MONGODB_URI);
console.log(`✅ MongoDB connected (${mongoose.connection.name})`);

const server = createApp().listen(PORT, () => console.log(`🚚 API running on http://localhost:${PORT}`));

const shutdown = () => server.close(() => mongoose.connection.close().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
