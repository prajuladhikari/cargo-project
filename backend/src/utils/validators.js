import {
  ALLOWED_EMAIL_DOMAINS, COUNTRIES, DELIVERY_TYPES, NEPAL_CITIES, PACKAGE_TYPES, PAYMENT_METHODS, SHIPMENT_TYPES,
} from './constants.js';

/**
 * Every validator returns { error } or { value }, where `value` is the cleaned object that
 * is safe to save. Values that aren't plain strings (e.g. {"$gt": ""} sent to attempt
 * NoSQL injection) are treated as empty, so they can never reach a database query.
 */
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const NAME_RE = /^[A-Za-z\s]+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEPAL_PHONE_RE = /^(97|98)[0-9]{8}$/;
const INTL_PHONE_RE = /^\+[1-9]\d{6,14}$/;
const PASSWORD_RE = /^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z\d]+$/;

export const isStrongPassword = (p) => typeof p === 'string' && p.length >= 6 && p.length <= 64 && PASSWORD_RE.test(p);

export function parseRegister(b = {}) {
  const name = str(b.name);
  const email = str(b.email).toLowerCase();
  const phone = str(b.phone);
  const address = str(b.address);
  const password = typeof b.password === 'string' ? b.password : '';

  if (!name || !email || !phone || !address || !password) return { error: 'Please fill all required fields' };
  if (!NAME_RE.test(name) || name.length > 80) return { error: 'Name can only contain letters and spaces' };
  if (!EMAIL_RE.test(email)) return { error: 'Invalid email format' };
  if (!ALLOWED_EMAIL_DOMAINS.includes(email.split('@')[1]))
    return { error: `Email domain not allowed. Allowed: ${ALLOWED_EMAIL_DOMAINS.join(', ')}` };
  if (!/^[0-9]{10}$/.test(phone)) return { error: 'Phone number must be 10 digits' };
  if (address.length > 200) return { error: 'Address is too long' };
  if (!isStrongPassword(password))
    return { error: 'Password must be at least 6 characters long and contain both letters and numbers' };
  return { value: { name, email, phone, address, password } };
}

export function parseContact(b = {}) {
  const v = { name: str(b.name), email: str(b.email), phone: str(b.phone), subject: str(b.subject), message: str(b.message) };
  if (!/^[a-zA-Z\s]{2,50}$/.test(v.name)) return { error: 'Name must contain only letters and spaces (2-50 characters).' };
  if (!EMAIL_RE.test(v.email)) return { error: 'Please enter a valid email address!' };
  if (!/^[0-9]{10}$/.test(v.phone)) return { error: 'Phone number must be 10 digits.' };
  if (!v.subject || !v.message) return { error: 'All fields are required!' };
  if (v.subject.length > 150 || v.message.length > 3000) return { error: 'Subject or message is too long.' };
  return { value: v };
}

export function parseShipment(b = {}) {
  const type = str(b.shipmentType);
  if (!SHIPMENT_TYPES.includes(type)) return { error: 'Please fill all required fields' };
  const international = type === 'International';

  const v = {
    shipmentType: type,
    senderName: str(b.senderName),
    senderPhone: str(b.senderPhone).replace(/\s+/g, ''),
    senderAddress: str(b.senderAddress),
    senderDistrict: str(b.senderDistrict),
    senderBranch: str(b.senderBranch),
    senderArea: str(b.senderArea),
    originCountry: 'Nepal', // exports start in Nepal; never trust the client for this
    recipientName: str(b.recipientName),
    recipientPhone: str(b.recipientPhone).replace(/\s+/g, ''),
    recipientAddress: str(b.recipientAddress),
    destinationCity: str(b.destinationCity),
    destinationCountry: international ? str(b.destinationCountry) : 'Nepal',
    destinationPostalCode: str(b.destinationPostalCode),
    packageType: str(b.packageType),
    packageWeight: Number(b.packageWeight),
    packageDescription: str(b.packageDescription),
    packageLength: b.packageLength == null || b.packageLength === '' ? null : Number(b.packageLength),
    packageWidth: b.packageWidth == null || b.packageWidth === '' ? null : Number(b.packageWidth),
    packageHeight: b.packageHeight == null || b.packageHeight === '' ? null : Number(b.packageHeight),
    deliveryType: str(b.deliveryType),
    paymentMethod: str(b.paymentMethod),
    shippingService: international ? (str(b.shippingService) || undefined) : undefined,
    selectedAdditionalChargeCodes: international && Array.isArray(b.selectedAdditionalChargeCodes)
      ? [...new Set(b.selectedAdditionalChargeCodes.filter((x) => typeof x === 'string').map((x) => x.trim().toUpperCase()))].slice(0, 30) : [],
  };

  const required = [
    v.senderName, v.senderPhone, v.senderAddress, v.recipientName, v.recipientPhone, v.recipientAddress,
    v.destinationCity, v.destinationCountry, v.packageType, v.packageDescription, v.deliveryType, v.paymentMethod,
  ];
  if (required.some((x) => !x) || b.packageWeight === '' || b.packageWeight == null)
    return { error: 'Please fill all required fields' };

  const longest = Math.max(v.senderName.length, v.recipientName.length);
  if (longest > 100 || v.senderAddress.length > 200 || v.recipientAddress.length > 200 || v.packageDescription.length > 1000)
    return { error: 'One of the fields is too long' };

  if (!international) {
    if (!NEPAL_PHONE_RE.test(v.senderPhone)) return { error: 'Invalid sender phone number. Use a valid Nepali mobile number.' };
    if (!NEPAL_PHONE_RE.test(v.recipientPhone)) return { error: 'Invalid recipient phone number. Use a valid Nepali mobile number.' };
    if (!NEPAL_CITIES.includes(v.destinationCity)) return { error: 'Invalid destination city' };
  } else {
    if (!INTL_PHONE_RE.test(v.senderPhone)) return { error: 'Invalid sender phone number. Use international format (e.g. +9779812345678).' };
    if (!INTL_PHONE_RE.test(v.recipientPhone)) return { error: 'Invalid recipient phone number. Use international format (e.g. +14155552671).' };
    if (!COUNTRIES.includes(v.destinationCountry)) return { error: 'Invalid destination country' };
    if (v.destinationCity.length > 100) return { error: 'Destination city is too long' };
  }

  if (!Number.isFinite(v.packageWeight) || v.packageWeight <= 0 || v.packageWeight > 100000) return { error: 'Invalid package weight' };
  const dimensions = [v.packageLength, v.packageWidth, v.packageHeight];
  if (dimensions.some((dimension) => dimension != null) &&
      dimensions.some((dimension) => !Number.isFinite(dimension) || dimension <= 0 || dimension > 1000))
    return { error: 'Package dimensions must be between 0.1 and 1000 cm' };
  if (v.destinationPostalCode && !/^[A-Za-z0-9 -]{2,20}$/.test(v.destinationPostalCode))
    return { error: 'Invalid destination postal code' };
  if ([v.senderDistrict, v.senderBranch, v.senderArea].some((field) => field.length > 150))
    return { error: 'Sender location details are too long' };
  if (!PACKAGE_TYPES.includes(v.packageType)) return { error: 'Invalid package type' };
  if (!DELIVERY_TYPES.includes(v.deliveryType) || (international && v.deliveryType === 'Same Day'))
    return { error: 'Invalid delivery type' };
  if (!PAYMENT_METHODS.includes(v.paymentMethod)) return { error: 'Invalid payment method' };

  if (international) {
    if (v.shippingService) {
      if (!['international_parcel', 'commercial_cargo'].includes(v.shippingService)) return { error: 'Invalid international shipping service' };
      if (v.shippingService === 'international_parcel' && (v.packageWeight < 0.5 || v.packageWeight > 20))
        return { error: 'International Parcel supports weights from 0.5 kg to 20 kg' };
      if (v.shippingService === 'commercial_cargo' && v.packageWeight < 20)
        return { error: 'Commercial Cargo starts at 20 kg' };
    }
    const value = Number(b.customsValue);
    const declaration = str(b.customsDeclaration);
    if (!Number.isFinite(value) || value <= 0) return { error: 'Customs value is required for international shipments' };
    if (!declaration) return { error: 'Customs declaration is required for international shipments' };
    if (declaration.length > 1000) return { error: 'Customs declaration is too long' };
    v.customsValue = value;
    v.customsDeclaration = declaration;
  }
  return { value: v };
}

export function parseProfile(b = {}) {
  const name = str(b.name);
  if (!name || !NAME_RE.test(name) || name.length > 80) return { error: 'Name can only contain letters and spaces' };
  const value = { name };
  if (b.password !== undefined && b.password !== '') {
    if (!isStrongPassword(b.password))
      return { error: 'Password must be at least 6 characters long and contain both letters and numbers' };
    value.password = b.password;
  }
  return { value };
}

export const parseStatusUpdate = (b = {}) => {
  const status = str(b.status);
  const location = str(b.location).slice(0, 200);
  const remarks = str(b.remarks).slice(0, 500);
  const occurredAt = b.occurredAt ? new Date(b.occurredAt) : new Date();
  if (!status) return { error: 'Select a shipment status' };
  if (!location) return { error: 'Enter the location where this shipment event occurred' };
  if (!remarks) return { error: 'Enter a short explanation for the customer' };
  if (Number.isNaN(+occurredAt) || +occurredAt > Date.now() + 5 * 60_000) return { error: 'Enter a valid event time that is not in the future' };
  return { value: { status, location, remarks, occurredAt } };
};
