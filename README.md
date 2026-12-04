# Friendship Export Cargo — MERN version

```
frontend/   React (Vite) — public site, customer area, and admin panel
backend/    Express + MongoDB API, including automatic shipment route planning
```

## Quick start

1. Start MongoDB locally, or configure a MongoDB Atlas connection in `backend/.env`.

2. Start the backend:

```bash
cd backend
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run seed
npm run dev                 # http://localhost:5000
```

To import published international reference rates for the pricing estimator, run this once after creating the admin account:

```bash
cd backend
npm run seed:reference-rates
```

The importer enables the covered destinations and loads NPR estimates from Woori Cargo (published parcel prices at 1, 5, 10, and 20 kg), BC Cargo (commercial rates from 20 kg, including its per-box fee), and Nepal Post EMS (Bangladesh, Bhutan, China, India, Thailand, and Turkey). The Nepal Post tariff is explicitly dated January 1, 2021 and includes its published merchandise surcharge; confirm current prices and acceptance before quoting. All imported rates are labeled reference rates in the app; staff must still issue/confirm the customer quotation. Re-run the command to refresh the imported snapshot after checking the source rate pages.

3. Start the frontend in another terminal:

```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

The frontend always connects to the Express API. If the backend uses a port other than 5000, set
`VITE_API_PROXY` in `frontend/.env`.

Customers register through the website. The admin signs in using the `ADMIN_EMAIL` and `ADMIN_PASSWORD`
configured in `backend/.env`.

More details are available in `frontend/README.md` and `backend/README.md`.
