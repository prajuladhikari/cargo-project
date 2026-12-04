import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { User } from "../src/models/User.js";
import { ShippingDestination } from "../src/models/ShippingDestination.js";
import { ShippingRate } from "../src/models/ShippingRate.js";

// Re-runs refresh the imported reference snapshot from the published tables.
const CAPTURED_AT = new Date();
const WOORI_URL =
  "https://www.wooricargo.com.np/international-courier-service-nepal";
const BC_URL = "https://thebccargo.com/rates/price-list";
const NEPAL_POST_URL = "https://www.nepalpost.gov.np/pages/ems-services/";
const BHUTAN_POST_URL = "https://rautahat.nepalpost.gov.np/pages/quick-postal-service-11/";

const iso = {
  "South Korea": "KR",
  India: "IN",
  China: "CN",
  Bangladesh: "BD",
  Thailand: "TH",
  Turkey: "TR",
  Bhutan: "BT",
  Japan: "JP",
  "United Kingdom": "GB",
  Malaysia: "MY",
  Australia: "AU",
  Austria: "AT",
  Belgium: "BE",
  Bulgaria: "BG",
  Canada: "CA",
  "United Arab Emirates": "AE",
  "United States": "US",
  Croatia: "HR",
  Cyprus: "CY",
  "Czech Republic": "CZ",
  Denmark: "DK",
  Estonia: "EE",
  Finland: "FI",
  France: "FR",
  Germany: "DE",
  Greece: "GR",
  "Hong Kong": "HK",
  Hungary: "HU",
  Ireland: "IE",
  Italy: "IT",
  Latvia: "LV",
  Lithuania: "LT",
  Luxembourg: "LU",
  Malta: "MT",
  Monaco: "MC",
  Netherlands: "NL",
  "New Zealand": "NZ",
  Poland: "PL",
  Portugal: "PT",
  Romania: "RO",
  Slovakia: "SK",
  Slovenia: "SI",
  Spain: "ES",
  Sweden: "SE",
  Philippines: "PH",
  Singapore: "SG",
  Taiwan: "TW",
  "Saudi Arabia": "SA",
  Qatar: "QA",
  Kuwait: "KW",
  Bahrain: "BH",
};

const woori = {
  "South Korea": [2500, 5000, 7500, 13000],
  Japan: [3000, 5500, 8000, 14800],
  "United Kingdom": [3850, 7000, 8000, 13750],
  Malaysia: [2500, 4500, 6500, 10750],
  Australia: [4500, 8500, 11000, 17750],
  Canada: [6700, 12500, 16500, 27750],
  "United Arab Emirates": [2700, 4250, 6000, 9750],
  "United States": [6700, 12500, 16500, 27750],
  Austria: [5950, 9550, 11500, 18750],
  Belgium: [5950, 9550, 11500, 18750],
  Bulgaria: [6500, 8500, 12000, 19350],
  Croatia: [6500, 8500, 12000, 19350],
  Cyprus: [6700, 12500, 16500, 27750],
  "Czech Republic": [5950, 9550, 11500, 18750],
  Denmark: [5950, 9550, 11500, 18750],
  Estonia: [5950, 9550, 11500, 18750],
  Finland: [5950, 9550, 11500, 18750],
  France: [5950, 9550, 11500, 18750],
  Germany: [5950, 9550, 11500, 18750],
  Greece: [6500, 8500, 12000, 19350],
  "Hong Kong": [1000, 2600, 4500, 9000],
  Hungary: [5950, 9550, 11500, 18750],
  Ireland: [5950, 9550, 11500, 18750],
  Italy: [5950, 9550, 11500, 18750],
  Latvia: [5950, 9550, 11500, 18750],
  Lithuania: [5950, 9550, 11500, 18750],
  Luxembourg: [5950, 9550, 11500, 18750],
  Malta: [6700, 12500, 16500, 27750],
  Monaco: [5950, 9550, 11500, 18750],
  Netherlands: [5950, 9550, 11500, 18750],
  "New Zealand": [4750, 9150, 14500, 24750],
  Poland: [5950, 9550, 11500, 18750],
  Portugal: [5950, 9550, 11500, 18750],
  Romania: [6500, 8500, 12000, 19350],
  Slovakia: [5950, 9550, 11500, 18750],
  Slovenia: [5950, 9550, 11500, 18750],
  Spain: [5950, 9550, 11500, 18750],
  Sweden: [5950, 9550, 11500, 18750],
};

// Nepal Post's published international EMS tariff (effective from 2021-01-01).
// Each pair is the postage up to 500 g, then the charge per additional 500 g.
// The Bhutan row is from the official Rautahat District Post Office tariff.
const nepalPostEms = {
  India: { base: 1600, additional: 300, source: NEPAL_POST_URL },
  China: { base: 1500, additional: 500, source: NEPAL_POST_URL },
  Bangladesh: { base: 1500, additional: 400, source: NEPAL_POST_URL },
  Thailand: { base: 2200, additional: 400, source: NEPAL_POST_URL },
  Turkey: { base: 2800, additional: 500, source: NEPAL_POST_URL },
  Bhutan: { base: 1000, additional: 350, source: BHUTAN_POST_URL },
};

const euA = [
  "Austria",
  "Germany",
  "Luxembourg",
  "Netherlands",
  "Czech Republic",
  "Denmark",
  "France",
  "Monaco",
  "Hungary",
  "Italy",
  "Ireland",
  "Poland",
  "Slovakia",
  "Slovenia",
  "Spain",
  "Sweden",
  "Portugal",
  "Croatia",
  "Estonia",
  "Finland",
  "Lithuania",
  "Latvia",
];
const euB = ["Romania", "Greece", "Bulgaria"];
const bc = {
  Australia: 875,
  Canada: 1450,
  Cyprus: 1400,
  "Hong Kong": 625,
  Japan: 750,
  Malaysia: 550,
  Malta: 1500,
  "New Zealand": 1250,
  Philippines: 1100,
  Singapore: 625,
  "South Korea": 650,
  Taiwan: 1450,
  "United Arab Emirates": 500,
  "United Kingdom": 700,
  "United States": 1450,
  "Saudi Arabia": 700,
  Qatar: 700,
  Kuwait: 700,
  Bahrain: 700,
};
for (const country of euA) bc[country] = 1000;
for (const country of euB) bc[country] = 1000;

const { MONGODB_URI } = process.env;
if (!MONGODB_URI) throw new Error("MONGODB_URI is missing in .env");
await connectDB(MONGODB_URI);
const administrator = await User.findOne({ role: "admin" }).sort({
  createdAt: 1,
});
if (!administrator)
  throw new Error("Create an administrator before importing reference rates");

// Retire keys from the older dated importer so they cannot overlap the refreshed rates.
await ShippingRate.updateMany(
  { importKey: { $in: [
    ...Object.keys(woori).map((country) => `woori-parcel-${iso[country]}-2026-12-02`),
    ...Object.keys(bc).map((country) => `bc-heavy-${iso[country]}-2026-12-02`),
  ] } },
  { $set: { active: false, effectiveTo: CAPTURED_AT, updatedBy: administrator._id } },
);

async function destinationFor(countryName, service) {
  const countryCode = iso[countryName];
  if (!countryCode) return null;
  const serviceField = service === "international_parcel" ? "internationalParcel" : "commercialCargo";
  return ShippingDestination.findOneAndUpdate(
    { countryCode },
    { $set: { countryName, active: true, [`services.${serviceField}`]: true, updatedBy: administrator._id },
      $setOnInsert: { createdBy: administrator._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  ).lean();
}

let inserted = 0;
let refreshed = 0;
let skipped = 0;
async function upsertReference(importKey, rate) {
  const result = await ShippingRate.updateOne(
    { importKey },
    {
      $set: { ...rate, rateSourceType: "reference", currency: "NPR", active: true,
        effectiveFrom: CAPTURED_AT, effectiveTo: null, sourceCapturedAt: CAPTURED_AT,
        updatedBy: administrator._id },
      $setOnInsert: { importKey, createdBy: administrator._id, version: 1 },
    },
    { upsert: true, runValidators: true },
  );
  if (result.upsertedCount) inserted += 1;
  else refreshed += 1;
}

for (const [countryName, prices] of Object.entries(woori)) {
  const destination = await destinationFor(countryName, "international_parcel");
  if (!destination) { skipped += 1; continue; }
  await upsertReference(`woori-parcel-${destination.countryCode}`, {
    destination: destination._id,
    countryCode: destination.countryCode,
    countryName: destination.countryName,
    serviceType: "international_parcel",
    deliverySpeed: "Standard",
    rateSourceName: "Woori Cargo",
    sourceReference: WOORI_URL,
    notes:
      "Woori Cargo published parcel prices for 1, 5, 10 and 20 kg, one box. Destination import duties are excluded. Other weights are not estimated.",
    weightRules: {
      minimumKg: 1,
      maximumKg: 20,
      useChargeableWeight: false,
      volumetricDivisor: null,
      roundingIncrementKg: 1,
    },
    pricingMethod: "exact_weight_points",
    exactWeightPoints: [1, 5, 10, 20].map((weightKg, index) => ({
      weightKg,
      price: prices[index],
    })),
    fixedSlabs: [],
    perKgTiers: [],
    additionalCharges: [],
  });
}

for (const [countryName, ratePerKg] of Object.entries(bc)) {
  const destination = await destinationFor(countryName, "commercial_cargo");
  if (!destination) { skipped += 1; continue; }
  await upsertReference(`bc-heavy-${destination.countryCode}`, {
    destination: destination._id,
    countryCode: destination.countryCode,
    countryName: destination.countryName,
    serviceType: "commercial_cargo",
    deliverySpeed: "Standard",
    rateSourceName: "BC Cargo",
    sourceReference: BC_URL,
    notes:
      "BC Cargo published rate per kg for shipments of 20 kg or more. Includes NPR 1,100 per box (20 kg capacity); destination import duties excluded. Actual physical weight basis; dimensions do not change this reference estimate.",
    weightRules: {
      minimumKg: 20,
      maximumKg: null,
      useChargeableWeight: false,
      volumetricDivisor: null,
      roundingIncrementKg: 0.001,
    },
    pricingMethod: "per_kg_tiers",
    exactWeightPoints: [],
    fixedSlabs: [],
    perKgTiers: [{ minKg: 20, maxKg: null, ratePerKg, minimumCharge: 0 }],
    additionalCharges: [
      {
        code: "BOX_CHARGE",
        label: "Box charge (20 kg capacity)",
        calculationType: "per_box",
        amount: 1100,
        unitWeightKg: 20,
        optional: false,
        active: true,
      },
    ],
  });
}

for (const [countryName, tariff] of Object.entries(nepalPostEms)) {
  const destination = await destinationFor(countryName, "international_parcel");
  if (!destination) { skipped += 1; continue; }
  const fixedSlabs = Array.from({ length: 40 }, (_unused, index) => {
    const minKg = index === 0 ? 0.5 : index === 1 ? 0.5001 : 0.5 + (index - 1) * 0.5;
    const maxKg = index === 0 ? 0.5001 : 0.5 + index * 0.5;
    const billedWeightKg = 0.5 + index * 0.5;
    const merchandiseSurcharge = billedWeightKg <= 2 ? 50 : 150;
    return { minKg, maxKg, price: tariff.base + index * tariff.additional + merchandiseSurcharge };
  });

  await upsertReference(`nepalpost-ems-${destination.countryCode}`, {
    destination: destination._id,
    countryCode: destination.countryCode,
    countryName: destination.countryName,
    serviceType: "international_parcel",
    deliverySpeed: "Standard",
    rateSourceName: "Nepal Post EMS",
    sourceReference: tariff.source,
    notes:
      "Nepal Post schedule published as effective 2021-01-01: base postage up to 500 g plus each additional 500 g, maximum 20 kg. Estimate includes the published merchandise surcharge (NPR 50 up to 2 kg; NPR 150 above 2 kg). Old published tariff; verify current price and acceptance with Nepal Post. Destination import duties excluded.",
    weightRules: {
      minimumKg: 0.5,
      maximumKg: 20,
      useChargeableWeight: false,
      volumetricDivisor: null,
      roundingIncrementKg: 0.5,
    },
    pricingMethod: "fixed_slabs",
    fixedSlabs,
    exactWeightPoints: [],
    perKgTiers: [],
    additionalCharges: [],
  });
}

console.log(
  `Reference-rate import complete: ${inserted} inserted, ${refreshed} refreshed, ${skipped} skipped (country missing from the import map).`,
);
await mongoose.connection.close();
