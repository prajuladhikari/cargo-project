import { Service } from '../models/Service.js';
import { ContactMessage } from '../models/ContactMessage.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { parseContact } from '../utils/validators.js';

export const listServices = asyncHandler(async (_req, res) => {
  res.json(await Service.find().sort({ createdAt: 1, _id: 1 }));
});

export const sendContact = asyncHandler(async (req, res) => {
  const { error, value } = parseContact(req.body);
  if (error) throw new HttpError(400, error);
  await ContactMessage.create(value);
  res.status(201).json({ message: 'Your message has been sent successfully!' });
});
