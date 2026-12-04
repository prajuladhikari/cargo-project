# Friendship Export Cargo & Courier Service — Project Update Report

Last updated: 1 December 2026

## 1. Overview

This document records the major upgrades completed in the MERN project. The work introduced two related capabilities without replacing the existing shipment, tracking, logistics-network, or A* routing workflows:

1. Scheduled-flight-aware international route planning.
2. International parcel and commercial-cargo price estimation and quotation management.

The implementation preserves existing shipment records and node identifiers, keeps customer estimates separate from confirmed payable amounts, and does not treat passenger flight schedules as proof of cargo capacity or cargo-booking availability.

## 2. Flight routing and airport data

### Airport information

The existing logistics nodes remain the authoritative route nodes, so their original `nodeId` values continue to work with existing shipments and connections. Airport nodes now carry real airport metadata, including:

- IATA code.
- Airport name.
- City and country.
- Latitude and longitude.
- Timezone where available.

This metadata is displayed in route results while the existing node IDs and Leaflet coordinates remain unchanged.

### Flight model

`backend/src/models/Flight.js` was added as a separate MongoDB model. It stores:

- Provider and provider flight identifier.
- Flight number.
- Airline name, IATA code, and ICAO code.
- Directional departure and arrival airports.
- Scheduled departure and arrival timestamps.
- Airport timezone names and UTC offsets.
- Flight date.
- Normalized and provider-specific flight status.
- Provider update and local synchronization timestamps.
- Whether the record is fallback data.

The unique index identifies a flight by provider, flight number, departure airport, arrival airport, and scheduled departure. Multiple flights may therefore exist between the same two airports. Arrival must be later than departure.

### External flight API integration

`backend/src/services/flightApiService.js` contains the external-provider communication and response normalization. Aviationstack is the currently supported provider.

Configuration is backend-only:

- `AVIATIONSTACK_API_KEY`: secret API key.
- `FLIGHT_API_BASE_URL`: optional API base URL override.
- `FLIGHT_API_TIMEOUT_MS`: optional request timeout.

Credentials are never sent to or embedded in the React frontend. Provider responses are normalized before being stored in MongoDB.

`backend/src/services/flightSyncService.js` manages synchronization and upserts. `backend/src/data/fallbackFlights.js` supplies clearly marked sample schedules when the provider is unavailable or credentials are not configured.

Admin flight endpoints:

- `GET /api/admin/flights`
- `POST /api/admin/flights/sync`

Both endpoints require an authenticated administrator.

### A* route integration

The core A* and Haversine implementations remain in place. Stored scheduled flights are converted into directional air edges:

- A departure-to-arrival flight creates only that direction.
- A reverse route is not inferred unless a separate reverse flight exists.
- Haversine distance remains the geographic edge-distance calculation.
- Flight number, airline, airports, times, timezone information, status, source, and fallback status are attached as edge metadata.
- The selected flight metadata is copied into the shipment route as `inboundFlight` data.

If no usable scheduled flight is available, route planning can use the existing static routing fallback rather than breaking shipment creation. The shipment records the source with `flightDataSource`.

### Frontend flight display

The existing route map remains operational. Route and shipment views can now show:

- Airport name and IATA code.
- Airline and flight number.
- Scheduled departure and arrival times.
- Flight status and whether fallback data was used.

Passenger or scheduled-flight data is informational routing data only. It does not guarantee cargo space, acceptance, or confirmed cargo booking.

## 3. International pricing database

### ShippingDestination

`backend/src/models/ShippingDestination.js` manages supported countries independently from logistics nodes. It stores:

- ISO-style two-letter country code.
- Country name.
- Whether international parcel is supported.
- Whether commercial cargo is supported.
- Active status and notes.
- Creating and updating administrator references.
- Creation and update timestamps.

### ShippingRate

`backend/src/models/ShippingRate.js` stores versioned pricing rules. Important fields include:

- Destination reference plus country-code and country-name snapshots.
- Explicit service: `international_parcel` or `commercial_cargo`.
- Delivery speed: `Standard`, `Express`, or `Same Day`.
- Currency.
- Source type: `friendship_official` or `reference`.
- Source name, source reference, and notes.
- Effective start/end dates and active status.
- Minimum/maximum weight.
- Whether chargeable-weight calculation is required.
- Volumetric divisor and weight-rounding increment.
- Pricing method: fixed slabs, per-kg tiers, or progressive tiers.
- Fixed slabs or per-kg tiers.
- Fixed, per-kg, or percentage additional charges.
- Rate version and replaced-rate reference.
- Administrator ownership and timestamps.

Validation enforces the following rules:

- International parcel rates stay within 0.5–20 kg.
- Commercial cargo rates begin at 20 kg or above and may be open-ended.
- Weight bands may not overlap.
- Only the final tier may be open-ended.
- Chargeable-weight rates require a positive volumetric divisor.
- Additional charge codes must be unique within a rate.
- Effective end dates must follow effective start dates.

The selected service never changes automatically at 20 kg. Customers explicitly choose International Parcel or Commercial Cargo, and the selected rate validates that choice.

### ShippingRateAudit

`backend/src/models/ShippingRateAudit.js` records pricing history. Each audit entry includes:

- Rate reference and action.
- Previous rate snapshot.
- New rate snapshot.
- Changed fields.
- Administrator ID plus name/email snapshot.
- Change reason and timestamp.

Creating, updating, activating, deactivating, and replacing rates generates audit information. Replacement creates a new version and deactivates the old rate rather than overwriting historical pricing.

### ShippingQuote

`backend/src/models/ShippingQuote.js` stores administrator quotations. It includes:

- Optional linked shipment.
- Customer and destination.
- Service and delivery speed.
- Actual, volumetric, and chargeable weights.
- Currency, base charge, itemized additions, and total.
- Quote status, confirmation status, and validity date.
- Customer/admin notes.
- Creating and confirming administrator references and timestamps.

Confirmed quotations are preserved as the source of the shipment's confirmed payable snapshot.

### Shipment pricing fields

The existing `Shipment` model was extended without removing existing fields:

- Package length, width, and height.
- Explicit `shippingService`.
- `pricingStatus`.
- `pricingEstimateSnapshot`.
- `confirmedPricingSnapshot`.
- `activeQuote` reference.

Pricing statuses distinguish:

- Not applicable.
- Administrator quotation required.
- Reference estimate.
- Official estimate.
- Quote sent.
- Confirmed amount.

## 4. Pricing calculation behavior

`backend/src/services/pricingCalculator.js` is the pure calculation layer. `backend/src/services/pricingService.js` finds the applicable current rate and calls the calculator.

### Weight calculation

When the selected rate requires chargeable weight:

`volumetric weight = length × width × height ÷ configured divisor`

The greater of actual and volumetric weight is rounded upward using the rate's configured increment. When chargeable weight is disabled, dimensions do not increase the billed weight.

### Parcel calculation

International parcel pricing uses destination, delivery speed, and fixed weight slabs between 0.5 and 20 kg. Boundary behavior is preserved, including exactly 20 kg.

### Cargo calculation

Commercial cargo supports destination-based per-kg tiers, configured minimum charges, and open-ended tiers for shipments above 500 kg.

### Additional charges

Charges can be fixed, weight-based, or percentage-based. Mandatory charges are included automatically. Optional charges are included only when selected. Charge codes are deduplicated so the same charge is not applied twice.

### Estimate and confirmation rules

- An official Friendship Export rate produces an `official_estimate`.
- A reference rate produces a clearly labeled `reference_estimate` and requires an administrator quotation.
- No applicable official/reference rate produces `quotation_required`.
- Reference rates can never be directly converted to payable customer prices.
- Every estimate has a null confirmed payable amount until an administrator confirms an eligible official estimate or confirms a manual quotation.
- No payment-processing system was introduced.

## 5. Pricing APIs and validation

### Customer pricing APIs

- `GET /api/pricing/destinations`
- `POST /api/pricing/estimate`

These routes require authentication. The estimate request validates destination, explicit service, delivery speed, weight, required dimensions, and optional charges.

### Admin destination and rate APIs

- `GET /api/admin/pricing/destinations`
- `POST /api/admin/pricing/destinations`
- `PATCH /api/admin/pricing/destinations/:id`
- `GET /api/admin/pricing/rates`
- `POST /api/admin/pricing/rates`
- `PATCH /api/admin/pricing/rates/:id`
- `POST /api/admin/pricing/rates/:id/replace`
- `GET /api/admin/pricing/rates/:id/history`

### Admin quotation and confirmation APIs

- `GET /api/admin/pricing/quotes`
- `POST /api/admin/pricing/quotes`
- `PATCH /api/admin/pricing/quotes/:id`
- `POST /api/admin/pricing/quotes/:id/confirm`
- `POST /api/admin/shipments/:id/pricing/confirm-estimate`

Only official Friendship Export estimates may use direct estimate confirmation. Reference estimates and unsupported destinations require a manual quotation.

## 6. Admin interface

`frontend/src/pages/admin/AdminPricing.jsx` provides rate-management functionality. Administrators can:

- Add and edit supported destinations.
- Enable supported services by country.
- Create rates for a service and delivery speed.
- Identify rates as official or reference.
- Set effective dates, currency, source details, weight rules, and charges.
- Activate or deactivate rates.
- Replace a rate with a new version.
- Review audit history and responsible administrator information.
- Create, update, send, and confirm manual quotations.

Shipment admin screens display the estimate classification, source, estimated amount, confirmed payable amount, and quotation state separately. Existing shipment status changes and route recalculation remain independent from pricing confirmation.

## 7. Customer interface

The international shipment form now allows customers to:

- Select a supported destination.
- Explicitly select International Parcel or Commercial Cargo.
- Select Standard, Express, or Same Day.
- Enter actual weight.
- Enter dimensions when needed.
- Select configured optional charges.
- Request an estimate before booking.

`frontend/src/components/PricingSummary.jsx` clearly distinguishes:

- Official Friendship Export estimate.
- Indicative reference-rate estimate.
- Administrator quotation required.
- Confirmed manual quotation or payable amount.

The interface states that estimates are not confirmed payable amounts. Reference rates remain labeled as reference information. Shipment dashboards and tracking views retain the stored estimate snapshot and show confirmed pricing separately.

## 8. Immutable booking snapshots

When a priced shipment is created, the applicable calculation is copied into `pricingEstimateSnapshot`. This includes the rate identity/version, source classification, weights, currency, base charge, itemized charges, and estimated total.

Later rate edits or replacements do not recalculate or alter the booked shipment snapshot. Administrator confirmation creates a separate `confirmedPricingSnapshot`:

- `official_rate_confirmation` for an eligible official estimate.
- `manual_quotation` for a confirmed quotation.

This separation provides a historical record of what the customer saw and what the administrator ultimately confirmed.

## 9. Compatibility and fallback behavior

- Domestic shipment creation and road routing remain unchanged.
- Existing international shipments without new pricing fields remain valid because the added fields are nullable/defaulted.
- Existing shipment tracking IDs, status transitions, and history remain unchanged.
- Existing logistics-node IDs and connections remain valid.
- A* still uses Haversine distance and the existing route planner structure.
- Admin logistics-network editing and route recalculation remain operational.
- Leaflet continues to use route node coordinates.
- Missing pricing rates produce a quotation-required result instead of blocking shipment creation.
- Missing flight-provider access uses stored flights, static routing, or clearly identified fallback schedules.
- Flight schedule availability does not represent confirmed cargo capacity.

## 10. Important files added

### Backend

- `backend/src/models/Flight.js`
- `backend/src/models/ShippingDestination.js`
- `backend/src/models/ShippingRate.js`
- `backend/src/models/ShippingRateAudit.js`
- `backend/src/models/ShippingQuote.js`
- `backend/src/services/flightApiService.js`
- `backend/src/services/flightSyncService.js`
- `backend/src/services/pricingCalculator.js`
- `backend/src/services/pricingService.js`
- `backend/src/controllers/flights.js`
- `backend/src/controllers/pricing.js`
- `backend/src/controllers/adminPricing.js`
- `backend/src/utils/pricingConstants.js`
- `backend/src/utils/pricingValidators.js`
- `backend/src/data/fallbackFlights.js`
- `backend/test/pricingCalculator.test.js`

### Frontend

- `frontend/src/components/PricingSummary.jsx`
- `frontend/src/pages/admin/AdminPricing.jsx`

## 11. Important files updated

- `backend/package.json`
- `backend/src/models/LogisticsNode.js`
- `backend/src/models/LogisticsConnection.js`
- `backend/src/models/Shipment.js`
- `backend/src/services/aStar.js`
- `backend/src/services/routePlanner.js`
- `backend/src/controllers/shipments.js`
- `backend/src/controllers/admin.js`
- `backend/src/routes/index.js`
- `backend/test/api.test.js`
- `backend/test/routePlanner.test.js`
- `frontend/src/api/client.js`
- `frontend/src/App.jsx`
- `frontend/src/components/Layouts.jsx`
- `frontend/src/components/RouteMap.jsx`
- `frontend/src/pages/NewShipment.jsx`
- `frontend/src/pages/Tracking.jsx`
- `frontend/src/pages/UserDashboard.jsx`
- `frontend/src/pages/admin/AdminDashboard.jsx`
- `frontend/src/pages/admin/AdminShipments.jsx`
- `frontend/src/pages/admin/AdminViewShipment.jsx`
- `frontend/src/styles/extras.css`

## 12. Verification completed

The final backend command was:

```text
cd backend
npm test
```

Result:

- 53 tests passed.
- 0 tests failed.
- Pricing calculator, API authorization, rate classifications, audit history, snapshot immutability, quotation confirmation, A*, flight directionality, domestic routes, shipment tracking, and status workflows were covered.

The final frontend command was:

```text
cd frontend
npm run build
```

Result:

- Production build completed successfully.
- 174 modules were transformed.
- Vite reported only a non-blocking warning that the main minified JavaScript chunk exceeds 500 kB. This can be optimized later with route-level dynamic imports or manual chunking.

## 13. Operational notes

- Configure the MongoDB connection and backend secrets through environment variables.
- Keep the Aviationstack credential only in the backend environment.
- Configure active destinations and at least one effective rate before expecting customer estimates.
- Initially configuring only Standard rates is supported; Express and Same Day remain available in the data model and interface.
- Replacing a rate is preferred over editing historical monetary rules because it preserves versions and auditability.
- A reference estimate must be followed by an administrator-issued quotation before any payable amount is confirmed.
- Confirming a price does not collect payment and does not confirm flight cargo capacity.
