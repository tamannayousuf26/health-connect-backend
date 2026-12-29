# Health Connect - Backend

API for booking doctor appointments and following the queue live, for a clinic with many branches.

- Frontend repo: https://github.com/tamannayousuf26/health-connect-frontend
- Live site: https://health-connect-frontend-vercel.vercel.app
- Live API docs (Swagger): https://health-connect-backend-8squ.onrender.com/api-docs/

**Stack:** Node, Express 5, PostgreSQL (Supabase), Prisma 7, Socket.IO, Zod, JWT, Vitest

## What it does

| Problem in the clinic | What we built |
|---|---|
| Two patients get the same slot | A unique index in the database allows only one, the other gets a `409` |
| Two patients get the same serial number | The serial comes from one atomic SQL statement |
| Patients keep asking "when is my turn?" | The queue is pushed live to their phone with Socket.IO |
| Doctor changes the schedule and nobody knows | Affected patients get a notification automatically |
| Nobody knows who changed what | Every status change is saved in `audit_logs` |
| Everyone can do everything | Each route checks the role (patient, receptionist, doctor, admin) |

## Run it on your computer

You need Node 22 and a PostgreSQL database (a free Supabase project works).

```bash
git clone https://github.com/tamannayousuf26/health-connect-backend.git
cd health-connect-backend
npm install
cp .env.example .env      # then fill in the values
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The API runs on http://localhost:4000 and the docs are on http://localhost:4000/api-docs.

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Pooled connection (port 6543), used by the app |
| `DIRECT_URL` | Session connection (port 5432), used by migrations |
| `JWT_SECRET` | Long random string |
| `CLIENT_ORIGIN` | Frontend URL for CORS, without a `/` at the end |
| `PORT` | Optional, default 4000 |

## Demo accounts

All accounts use the password `Demo@1234`.

| Role | Email |
|---|---|
| Patient | patient@healthconnect.dev |
| Patient 2 | patient2@healthconnect.dev |
| Receptionist (Dhanmondi) | reception@healthconnect.dev |
| Doctor | doctor@healthconnect.dev |
| Admin | admin@healthconnect.dev |

The seed also adds more doctors, receptionists and patients (`doctor2` to `doctor10`, `reception2` to `reception4`, `patient3` to `patient14`). All names are made up.

## Tests

The tests need Docker. They use their own local database and never the one in `.env`.

```bash
npm run test:db   # start a clean test database
npm test
```

The most important test is in `tests/booking.test.js`: it sends 20 bookings for the same slot at the same moment and checks that exactly one wins. If you remove the unique index, this test fails.

## How the important parts work

**No double booking.** The app does not ask "is it free?" before saving, because two requests can both read "free". Instead there is a partial unique index on `(doctor_id, scheduled_start)`. Cancelled, no-show and needs-reschedule appointments are left out of the index, so their slot can be booked again.

**Serial numbers.** `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` adds 1 and returns the number in one statement. It runs in the same transaction as the check-in, so if the check-in fails the number is given back. `last_serial` (last number given) and `now_serving` (who is with the doctor) are two different columns.

**Live queue.** There is one Socket.IO room per doctor per day, so an update only goes to people who watch that queue. It has only numbers, no patient names.

**Schedule change.** One transaction updates the hours, finds bookings that no longer fit, marks them `needs_reschedule` and saves the notifications. Bookings lock the same rows, so nobody can book into the old hours meanwhile.

## Folder structure

```
prisma/         schema, migrations, seed
src/
  app.js        express app (tests import this)
  index.js      starts the server and socket.io
  middleware/   token + role check, error handler
  modules/      one folder per feature: routes -> controller -> service
  realtime/     socket.io rooms
  lib/          small helpers (time, audit, validation)
tests/
```

## Database

![ERD](docs/erd.png)

## Deploy

`render.yaml` has the settings for Render (free plan). Run `npm run db:seed` once against the live database. The free server sleeps when nobody uses it, so the first request can take about a minute.

## Known limits

- The schedule repeats weekly. A doctor can't close only one single date yet.
- No rate limit on login yet.
- Notifications are only inside the app, no SMS or email.
- Everything uses Dhaka time.
- Payments and lab reports are not part of this project.
