# مرکز کوچینگ — Coaching Practice App

A Persian-language (RTL) web app for a small coaching practice: coaches manage availability and
run sessions, clients book against a Jalali calendar, buy session packages through Zarinpal, and
track goals and action items between sessions.

It runs one way — in Docker, on a server, behind your reverse proxy. There is no separate
development setup, no database password, and no user passwords. The server needs **Docker with
the compose plugin, and nothing else**.

---

## Install

Six commands on a fresh server:

```bash
git clone https://github.com/tayyebi/coaching.git /srv/coaching
cd /srv/coaching
./setup.sh                                              # asks a few questions, writes .env
docker compose run --rm build                           # installs deps, builds the app
docker compose up -d                                    # starts db and web
docker compose run --rm web npx tsx prisma/seed.ts      # creates the owner account
```

`docker compose ps` should show `db` and `web` both healthy. `web` applies any pending
migrations on boot, before it starts serving, so if it is stuck restarting instead the
migration failed — read `docker compose logs web`.

`./setup.sh` asks for the public URL, the port, the Zarinpal merchant id, SMTP (optional) and
the owner's email; it generates the secrets and writes `.env` only once every answer validates.
To fill it in by hand instead, copy `.env.example`.

## Sign in as the owner

There are no passwords anywhere. Open `https://your-domain/signin`, enter the owner's email,
then read the sign-in link out of the log — it is **always** printed there, whether or not SMTP
is configured:

```bash
docker compose logs web | tail -20
```

```
  لینک ورود برای you@example.com:
  https://your-domain/api/auth/callback/nodemailer?callbackUrl=...&token=...&email=...
```

Open that link and you are in as the owner. Invite everyone else from
**مراجعان → دعوت عضو جدید**, then set up packages and availability in the app.

The session **lasts five years** and survives `git pull && docker compose run --rm build &&
docker compose up -d`, because the cookie is signed with `AUTH_SECRET` from `.env` and a
deploy does not touch it. Do not re-run `./setup.sh` on a live install: a fresh `AUTH_SECRET`
signs everyone out.

Anyone who can read the log can sign in as anyone, so keep shell access to the server to people
who are already administrators.

## How it is wired

- Two containers: `db` (Postgres 16) and `web`, published on **port 9234** — `web` applies any
  pending migrations on boot, before it starts serving.
- **No image is built.** `web` is the stock `node:22-alpine` running the checkout, bind-mounted
  in — code, `node_modules`, and the `.next` build all live on the host, not in an image layer.
  `docker compose run --rm build` (installs and builds into that same checkout) is the only
  thing that needs re-running after a code or dependency change; starting `web` never does.
- **The database has no password.** It has no host port either, so the only things that can open
  a socket to it are the other containers. The isolation is the protection, and
  `POSTGRES_HOST_AUTH_METHOD=trust` is what lets the app connect. Never add a `ports:` entry to
  the `db` service — that would publish an unauthenticated Postgres.
- **All state is in `./data`** — just `./data/postgres`. A bind mount, not a named volume, so
  `docker compose down -v` cannot wipe it. It is gitignored, and it is the only thing here worth
  backing up.

## Behind a proxy

The app only ever serves plain HTTP, on `127.0.0.1:9234` — this stack does not terminate TLS
itself. Put your own reverse proxy (nginx or otherwise) in front of it. `proxy_set_header Host
$host` and `X-Forwarded-Proto $scheme` are both required — the first selects coach landing pages
by domain, the second keeps Auth.js from redirecting sign-ins to `http://` and dropping the
cookie. Example config is in
[docs/DEPLOYMENT.md §3](docs/DEPLOYMENT.md#3-reverse-proxy).

**Zarinpal will not call back to a plain-HTTP origin.** Get TLS working at the proxy before
switching `PAYMENT_PROVIDER` to `zarinpal`.

## Two cron jobs, on the host

```cron
CRON_SECRET=<the same value as in .env>

*/5  * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:9234/api/cron/reconcile-payments >/dev/null
*/15 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:9234/api/cron/reminders >/dev/null
```

`reconcile-payments` is **not optional**: it settles payments where the client paid but never
returned to the callback. Without it, those clients are charged and receive nothing.

## Updating

```bash
cd /srv/coaching
git pull
docker compose run --rm build
docker compose up -d
```

`web` applies any new migrations on boot before it starts serving again, `.env` is untouched,
and everyone stays logged in. Back up first if the release touches the schema — a `git checkout
<previous-tag>` rollback does not undo a migration.

## Day-to-day commands

```bash
docker compose ps                                      # what is running
docker compose logs -f web                             # app log — migrations at boot, and every sign-in link
docker compose restart web
docker compose exec db psql -U coaching -d coaching    # a psql shell
docker compose run --rm web npx tsx prisma/seed.ts     # re-assert the owner account

# Backup. ./data/postgres is the live directory; a dump is the portable form.
docker compose exec -T db pg_dump -U coaching coaching | gzip > coaching-$(date +%F).sql.gz
```

The same commands are wrapped as `npm run seed`, `npm run psql` and `npm run logs` if node is
around; nothing here needs it.

**[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** is the full guide: port layout, proxy config, coach
custom domains, backups and restores, a go-live checklist, and a troubleshooting table.

---

## Working on the code

Lint and typecheck run on the host and need no database:

```bash
npm install
npm run typecheck
npm run lint
```

Anything that needs SQL runs inside the stack, because the database has no host port. `web`
carries the full `node_modules`, Prisma CLI included (it's the bind-mounted checkout, not a
trimmed image), precisely so its `docker-entrypoint.sh` can run its own migrations on boot; the
same service is the way to run the seed or any one-off script:

```bash
docker compose run --rm web npx prisma migrate deploy
docker compose run --rm web npx tsx prisma/seed.ts
```

Run `docker compose run --rm build` first if `node_modules` or `.next` aren't already built on
this checkout — `web`'s bind mount reads whatever is already on disk, it doesn't build anything.

## Stack

| | |
|---|---|
| Framework | Next.js 16 (App Router, Server Components + Server Actions) |
| Database | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`) |
| Auth | Auth.js v5 — magic link and Google, **invite-only**, five-year sessions |
| Payments | Zarinpal REST v4, behind a swappable `PaymentProvider` |
| Dates | UTC in the database, Jalali in the UI (`date-fns-jalali`) |
| Styling | Tailwind v4, RTL-first, self-hosted Vazirmatn |

## Before changing this code

**1. Double-booking is prevented in Postgres, not in application code.**
`prisma/migrations/*_init/migration.sql` adds an `EXCLUDE USING gist` constraint on
`(coachId, tstzrange(startsAt, endsAt))` filtered to `status = 'SCHEDULED'`. Checking "is this
slot free?" and then inserting is a race; two clients clicking the last slot both pass that
check. `bookSession` catches the resulting `23P01`. Prisma cannot express the constraint, so it
is hand-written and must survive future migrations.

**2. Jalali never reaches the database.** Every timestamp is `timestamptz` holding UTC.
Availability is stored as weekday plus minute-of-day in *practice-local* time and materialized
into UTC instants at query time. Conversion lives in [lib/time.ts](lib/time.ts); Jalali rendering
in [lib/jalali.ts](lib/jalali.ts) is display-only.

**3. A paid invoice grants credits exactly once.** Settlement is attempted more than once as a
matter of course — the client refreshes the callback, the reconciliation sweep races it, or
Zarinpal answers `101`. [lib/payments/service.ts](lib/payments/service.ts) claims the invoice
with a conditional `UPDATE ... WHERE status = 'PENDING'`; whoever loses grants nothing. A
transport failure deliberately leaves the payment `PENDING` so the sweep can retry rather than
losing money.

Related: session notes are `PRIVATE` by default and the visibility filter is applied in the
Prisma query ([lib/authz.ts](lib/authz.ts) `visibleNoteFilter`), never in the template — hiding a
note in the UI would still ship its text in the page payload.

## Coach landing pages

Each coach can optionally publish a public page — `/c/<slug>` on the main domain, and optionally
the root of a domain they point at this server. The app picks the coach from the request's
`Host`; an unrecognised host falls through and serves the app as usual, so the feature costs
nothing when unused and needs no extra port or container. Setup, and TLS for domains you cannot
enumerate ahead of time, are in
[docs/DEPLOYMENT.md §4](docs/DEPLOYMENT.md#4-coach-landing-pages-and-custom-domains).

## Not built (deliberately)

Async messaging and in-app video were scoped out of v1. SMS (Kavenegar, SMS.ir) is likely more
effective than email for Iranian clients — `lib/notify.ts` and `NotificationLog` are shaped so a
second channel drops in without touching callers. Group sessions, recurring bookings, and coach
payouts are not implemented, but the schema does not preclude them.
