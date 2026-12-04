import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { signToken } from '../middleware/auth.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { parseRegister, parseProfile } from '../utils/validators.js';

// Used to make "unknown email" take as long as "wrong password" (prevents timing-based user discovery)
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-1', 10);

export const register = asyncHandler(async (req, res) => {
  const { error, value } = parseRegister(req.body);
  if (error) throw new HttpError(400, error);
  if (await User.exists({ email: value.email })) throw new HttpError(409, 'Email already registered. Please login.');

  await User.create({ ...value, password: await bcrypt.hash(value.password, 10), role: 'user' });
  res.status(201).json({ message: 'Registration successful! You can now login.' });
});

export const login = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) throw new HttpError(400, 'All fields are required!');

  const user = await User.findOne({ email }).select('+password');
  const ok = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Invalid email or password');

  res.json({ token: signToken(user._id), user });
});

export const me = (req, res) => res.json({ user: req.user });

export const updateProfile = asyncHandler(async (req, res) => {
  const { error, value } = parseProfile(req.body);
  if (error) throw new HttpError(400, error);

  const user = await User.findById(req.user._id);
  user.name = value.name;
  if (value.password) user.password = await bcrypt.hash(value.password, 10);
  await user.save();
  res.json({ user });
});
