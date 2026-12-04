# Friendship Export Cargo — Express + MongoDB backend

REST API for the React frontend (`../frontend`). It replaces the PHP/MySQL code with Express, Mongoose and JWT
login, and keeps every business rule from the original app.

## Setup

You need **Node.js 18+** and a **MongoDB** (local install, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster).

```bash
cd backend
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Open `.env` and set at least:

| Variable | What it is |
|---|---|
| `MONGODB_URI` | e.g. `mongodb://127.0.0.1:27017/cargo_system` or your Atlas string |
| `JWT_SECRET` | long random text used to sign logins. Generate one: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the first admin account (password: 6+ characters, letters and numbers only) |
| `CLIENT_URL` | where the React app runs (default `http://localhost:5173`) |

Then create the admin account and the starter services (safe to run more than once):

```bash
npm run seed
npm run dev          # API on http://localhost:5000   (use `npm start` in production)
```

Check it works: open http://localhost:5000/api/health → `{"ok":true}`.

## Connect the frontend

Start the frontend with `npm run dev` and open http://localhost:5173.
The Vite dev server forwards `/api` and `/uploads` to this backend, so there are no CORS problems in development.
Log in on the **Admin Login** tab with the `ADMIN_EMAIL` / `ADMIN_PASSWORD` from your `.env`.

## Tests

```bash
npm test
```

34 integration tests run against a real MongoDB using a separate `cargo_system_test` database (wiped each run — your
real data is never touched). They cover validation, login, ownership rules, the full status workflow, uploads, and
attacks such as NoSQL injection and privilege escalation.

## Endpoints

`Auth` = needs `Authorization: Bearer <token>`. Errors are always JSON `{ "message": "…" }`.

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/health` | anyone | |
| `POST /api/auth/register` | anyone | role is always `user` |
| `POST /api/auth/login` | anyone | → `{ token, user }` |
| `GET /api/auth/me` | logged in | |
| `PUT /api/users/me` | logged in | name and optional new password only |
| `GET /api/services` | anyone | |
| `POST /api/contact` | anyone | rate limited |
| `GET /api/shipments` | logged in | **own** shipments only |
| `POST /api/shipments` | logged in | server sets tracking ID, status, estimate |
| `GET /api/shipments/track/:trackingId` | logged in | own shipments only → `{ shipment, history }` |
| `DELETE /api/shipments/:id` | owner | not allowed once Delivered |
| `GET /api/admin/shipments` · `GET /api/admin/shipments/:trackingId` | admin | detail includes `history` |
| `PATCH /api/admin/shipments/:id/status` | admin | follows the workflow below |
| `DELETE /api/admin/shipments/:id` | admin | |
| `GET /api/admin/users` · `DELETE /api/admin/users/:id` | admin | admins can't be deleted |
| `POST /api/admin/services` · `DELETE /api/admin/services/:id` | admin | multipart field `service_image` (PNG/JPG/WEBP/GIF, ≤ 5 MB) |
| `GET /api/admin/messages` · `PATCH …/:id/read` · `DELETE …/:id` | admin | |

**Status workflow** (same as the PHP `update_status.php`):
`Pending → Approved | Rejected` · `Approved → In Transit` · `In Transit → Out For Delivery` · `Out For Delivery → Delivered`.
Each change adds a row to the tracking history.

## Folder guide

```
src/
  app.js, server.js     Express setup / startup checks
  routes/index.js       every route and who may call it
  controllers/          the logic (auth, public, shipments, admin)
  models/               User, Shipment, TrackingHistory, Service, ContactMessage, Counter
  middleware/           auth (JWT), upload (multer), error handling, id validation
  utils/                validators (all the PHP rules), constants, tracking ID + delivery estimate
scripts/seed.js         first admin + starter services
test/api.test.js        integration tests
uploads/                uploaded service images (served at /uploads)
```

## What's different from the PHP version

- **Passwords:** bcrypt hashes (as before), but login now says "Invalid email or password" for both a wrong email and a
  wrong password. The PHP version said which one was wrong, which lets attackers discover registered emails.
- **Tracking IDs** (`NCM-2026-001`) come from an atomic counter. The PHP version read the last row and added one, which
  could give two customers the same ID if they ordered at the same moment (tested with 10 simultaneous orders).
- **No SQL/NoSQL injection:** inputs must be plain strings; objects like `{"$gt": ""}` are rejected. (Several PHP files
  built SQL by pasting values into the query.)
- **Server decides** status, tracking ID, estimated delivery, origin country and ownership — whatever the browser sends
  for those is ignored.
- Deleted users lose access immediately (the token is checked against the database on every request).
- Two admins changing the same shipment at once can't both succeed.
- Uploaded files: the type is checked, the file name is cleaned, and only files inside `uploads/services` can be deleted.
- Rate limiting on login/register/contact, plus standard security headers (helmet).
- Deleting a customer keeps their shipments (they show with a blank customer name) so shipping records aren't lost.

## Before you deploy

- Use a **strong `JWT_SECRET`** and change the admin password from the example.
- Serve everything over **HTTPS**, and set `CLIENT_URL` to your real site address.
- Keep `.env` out of git (it's in `.gitignore`).
- `uploads/` must be on persistent storage (many hosts wipe the disk on redeploy — use a volume or a service like S3/Cloudinary).
- The frontend keeps the login token in `localStorage` (simple and common for MERN apps). It's readable by any script on
  the page, so never add untrusted third-party scripts. For stricter security, move the token to an httpOnly cookie.

## Not built yet (same as the original PHP app)

Online payment verification, emails/SMS on status changes, password reset, and editing a service after creating it.

## Flight schedule routing

Flight schedules, admin flight choices, assignment checks, and shipment live-status lookups use the server-side AirLabs
service configured with `AIRLABS_API_KEY` and `AIRLABS_BASE_URL`. The key must never be placed in frontend code or in a
`VITE_*` variable.

International routes query AirLabs schedules directly and use A* to search scheduled flight legs as directional edges.
The planner discovers connecting airports from those schedules, checks minimum connection time, and selects destination
airports using the configured destination country and the shipment city. International planning does not use the static
airport connection network or sample flights. Domestic road routing is unchanged. AirLabs schedule availability is
limited to the provider's published schedule window, so a route may not be available for dates outside that window.

If AirLabs cannot provide a connected itinerary, international planning reports that no route is currently available;
it does not silently substitute a sample or static air route. Passenger flight schedules are routing information only:
they do not guarantee cargo capacity and are not confirmed cargo bookings.

## AirLabs integration

Set the server-only `AIRLABS_API_KEY` in `backend/.env`. `AIRLABS_BASE_URL` defaults to `https://airlabs.co/api/v9`.
The protected admin diagnostic endpoint `GET /api/admin/flights/airlabs/test` checks key configuration and requests
Kathmandu (`KTM`) departure schedules. AirLabs credentials are never returned to the client. The AirLabs service
normalizes schedule, live-flight, single-flight, route, and airport records. International route search calls AirLabs
for KTM and reachable connecting airports at planning time. The request search is bounded by
`AIRLABS_ROUTE_MAX_AIRPORTS` (default 10) and `AIRLABS_ROUTE_MAX_LEGS` (default 4) to constrain API usage. Sample
flight data remains available for existing development features but is not used to plan international shipments.
