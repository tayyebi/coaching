# مرکز کوچینگ — Coaching Practice App

A Persian-language (RTL) web app for a small life/executive coaching practice: coaches manage
availability and run sessions, clients book against a Jalali calendar, buy session packages
through Zarinpal, and track goals and action items between sessions.

## Stack

| | |
|---|---|
| Framework | Next.js 16 (App Router, Server Components + Server Actions) |
| Database | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`) |
| Auth | Auth.js v5 — magic link + Google, **invite-only** |
| Payments | Zarinpal REST v4, behind a swappable `PaymentProvider` |
| Dates | UTC in the database, Jalali in the UI (`date-fns-jalali`) |
| Styling | Tailwind v4, RTL-first, self-hosted Vazirmatn |
| Tests | Vitest — pure unit tests plus integration tests against real Postgres |

## Running locally

Postgres runs in Docker — nothing to install on the host but Docker and Node.

```bash
./setup.sh                    # asks a few questions, then writes .env
npm run db:up                 # Postgres on 127.0.0.1:5432, plus coaching_test
npm install
npm run db:migrate            # applies schema + the exclusion constraint
npm run db:seed               # owner, 2 coaches, 3 clients, 3 packages
npm run dev                   # http://localhost:3000
```

`./setup.sh` validates every answer and generates secrets, writing `.env` only once all
steps pass — an abandoned run leaves an existing `.env` untouched. To fill it in by hand
instead, copy `.env.example` and set at least `AUTH_SECRET` and `CRON_SECRET`.

`npm run db:up` layers `docker-compose.dev.yml` over the base stack to publish Postgres on
`127.0.0.1:5432`. The base stack does **not** publish it — on a server nothing outside the
stack should reach the database, and 5432 is often already taken. Set `DB_PORT` in `.env` if
something on your machine wants 5432.

There is no `psql` on the host; get a shell with `npm run db:psql`.

Sign in at `/signin`. With `EMAIL_SERVER` unset the magic link is **printed to the server
console** rather than emailed, so no SMTP service is needed in development.

Seeded accounts: `owner@coaching.local`, `sara@coaching.local`, `reza@coaching.local`,
`client1@coaching.local` (starts with an active 5-session package), `client2`, `client3`.

With `PAYMENT_PROVIDER=fake` (the default), buying a package redirects to `/dev/gateway`, an
in-app stand-in for the bank, so the whole purchase round trip is walkable without a merchant
account.

## Tests

```bash
npm test          # 97 tests
npm run typecheck
npm run lint
```

Integration tests run against a separate `coaching_test` database, which
`docker/initdb/01-create-test-database.sh` creates automatically the first time the `db`
volume is initialised. Apply the schema to it once:

```bash
DATABASE_URL="postgresql://coaching:coaching@localhost:5432/coaching_test" npx prisma migrate deploy
```

## The three things worth knowing before changing this code

**1. Double-booking is prevented in Postgres, not in application code.**
`prisma/migrations/*_init/migration.sql` adds an `EXCLUDE USING gist` constraint on
`(coachId, tstzrange(startsAt, endsAt))` filtered to `status = 'SCHEDULED'`. Checking "is this
slot free?" and then inserting is a race; two clients clicking the last slot both pass that
check. `bookSession` catches the resulting `23P01` and reports a taken slot. Prisma cannot
express the constraint, so it is hand-written and must survive future migrations.

**2. Jalali never reaches the database.**
Every timestamp is `timestamptz` holding UTC. Availability is stored as weekday plus
minute-of-day in *practice-local* time and materialized into UTC instants at query time. All
conversion lives in [lib/time.ts](lib/time.ts); Jalali rendering lives in
[lib/jalali.ts](lib/jalali.ts) and is display-only.

**3. A paid invoice grants credits exactly once.**
Settlement is attempted more than once as a matter of course — the client refreshes the
callback, the reconciliation sweep races it, or Zarinpal answers `101` (already verified).
[lib/payments/service.ts](lib/payments/service.ts) claims the invoice with a conditional
`UPDATE ... WHERE status = 'PENDING'`; whoever loses that race grants nothing. `Payment.authority`
is unique as a backstop. A transport failure deliberately leaves the payment `PENDING` so the
sweep can retry rather than losing money.

Related: session notes are `PRIVATE` by default and the visibility filter is applied in the
Prisma query ([lib/authz.ts](lib/authz.ts) `visibleNoteFilter`), never in the template — hiding
a note in the UI would still ship its text in the page payload.

## Coach landing pages

Each coach can optionally publish a public page — `/c/<slug>` on the main domain, and
optionally the root of a domain they CNAME to the server. The app picks the coach from the
request's `Host`; an unrecognised host falls through and serves the app as usual, so the
feature costs nothing when unused.

It is resolved in the root route rather than in `proxy.ts` (Next 16's replacement for
`middleware.ts`), which keeps the lookup off every request in the app and lets unknown domains
behave exactly as before. Landing assets are host-relative so the same markup works on any
domain; the booking link is deliberately absolute to `APP_URL`, because Auth.js only issues
cookies for that origin.

Setup, TLS for domains you cannot enumerate ahead of time, and the required
`proxy_set_header Host $host` are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-coach-landing-pages-and-custom-domains).

## Deploying

**[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** is the full server guide — reverse proxy config,
cron, backups, upgrades, and a go-live checklist.

The short version:

```bash
cp .env.example .env    # set APP_URL/AUTH_URL to the https origin, secrets, merchant id
docker compose up -d --build
```

Three containers: `db`, `migrate` (applies migrations, then exits — `web` waits for it to
succeed), and `web`, published on **port 9234**. Put your existing nginx/Caddy in front of
`127.0.0.1:9234`, or run `docker compose --profile tls up -d` to have the stack terminate TLS
itself on 80/443.

Two cron jobs are required; `reconcile-payments` especially — without it a client who closes
the browser after paying is charged and receives nothing.

## Not built (deliberately)

Async messaging and in-app video were scoped out of v1. SMS notifications (Kavenegar, SMS.ir)
are likely more effective than email for Iranian clients — `lib/notify.ts` and `NotificationLog`
are shaped so a second channel drops in without touching callers. Group sessions, recurring
bookings, and coach payouts are not implemented, but the schema does not preclude them.
