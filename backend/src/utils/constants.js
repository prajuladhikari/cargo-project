// Single source of truth for allowed values. Mirrors the frontend's src/utils/constants.js.
export const STATUSES = [
  'Pending', 'Pickup Scheduled', 'Picked Up', 'Repacked', 'In Transit',
  'Out For Delivery', 'Delivered', 'Rejected', 'Cancelled',
];

// Allowed admin status changes (same workflow as the original update_status.php)
export const TRANSITIONS = {
  Pending: ['Pickup Scheduled', 'Rejected', 'Cancelled'],
  'Pickup Scheduled': ['Picked Up', 'Rejected', 'Cancelled'],
  'Picked Up': ['Repacked', 'Rejected', 'Cancelled'],
  Repacked: ['In Transit', 'Rejected', 'Cancelled'],
  'In Transit': ['Out For Delivery', 'Cancelled'],
  'Out For Delivery': ['Delivered', 'Cancelled'],
};

export const SHIPMENT_TYPES = ['Domestic', 'International'];
export const DELIVERY_TYPES = ['Standard', 'Express', 'Same Day'];
export const PAYMENT_METHODS = ['Cash on Delivery', 'Prepaid', 'Online', 'Bank Transfer', 'Credit Card'];
export const PACKAGE_TYPES = [
  'Document', 'Parcel', 'Electronics', 'Clothing', 'Food Items', 'Fragile', 'Books', 'Medical Supplies', 'Other',
];
export const NEPAL_CITIES = [
  'Kathmandu', 'Pokhara', 'Biratnagar', 'Lalitpur', 'Bhaktapur', 'Chitwan',
  'Dharan', 'Butwal', 'Hetauda', 'Janakpur', 'Nepalgunj', 'Dhangadhi', 'Other',
];
export const COUNTRIES = [
  'India', 'China', 'Bangladesh', 'Japan', 'South Korea', 'Singapore', 'Malaysia', 'Thailand',
  'UAE', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Turkey', 'Bhutan',
  'United Kingdom', 'United States', 'Canada', 'Australia',
];
export const ALLOWED_EMAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com'];
export const MESSAGE_STATUSES = ['new', 'read', 'replied'];
