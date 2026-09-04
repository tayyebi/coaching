# Deployment guide

Running the coaching app on a server with Docker. The stack is two containers: `db`
(Postgres 16) and `web` (the Next.js app, published on **port 9234**) — `web` applies any
pending migrations on boot, before it starts serving.

Nothing needs to be installed on the host except Docker — no Node, no Postgres.

No image is built for `web`, either: it's the stock `node:22-alpine` running the checkout,
bind-mounted in. `docker compose run --rm build` installs dependencies and builds the app into
that same checkout — do that after `git pull` whenever code, dependencies, or `prisma/schema`
changed; `docker compose up -d`/`restart web` then just runs whatever is already on disk.

---

## 1. What the port layout is, and why

| Service | Binding | Reachable from |
|---|---|---|
| `web` | `0.0.0.0:9234` → container `3000` | the internet, via your reverse proxy |
| `db` | **not published** | only `web`, as `db:5432` on the compose network |

Postgres has no host port mapping at all, and no password: `POSTGRES_HOST_AUTH_METHOD=trust`
plus an unpublished port means the compose network *is* the access control. Only `web` can
open a socket to it. Reach it with `docker compose exec db psql -U coaching -d
coaching` when you need a shell — that goes through the container, not a host port.

> Never add a `ports:` entry to the `db` service. It would publish a Postgres that accepts
> every connection without a credential.

All state lives in **`./data`** next to the checkout — just `./data/postgres` for the database.
A bind mount, not a named volume: `docker compose down -v` cannot wipe it, and a backup is a
directory you can see.

The app is published on **9234**, not 80, and speaks plain HTTP only — this stack does not
terminate TLS itself, on the assumption that the server already runs a reverse proxy (nginx or
otherwise) terminating TLS for one or more sites. Point that proxy at `127.0.0.1:9234`.

> **Zarinpal will not call back to a plain-HTTP origin.** TLS must work before payments do.
> Get the domain resolving and the certificate issued *before* switching `PAYMENT_PROVIDER`
> to `zarinpal`.

Change the port by setting `APP_PORT` in `.env`.

---

## 2. First deploy

```bash
git clone https://github.com/tayyebi/coaching.git
cd coaching
./setup.sh
```

`setup.sh` is the recommended path. It checks prerequisites, asks for the public URL, port,
merchant id, SMTP details and the owner's email, validates each answer, generates `AUTH_SECRET`
and `CRON_SECRET`, and writes `.env` only after every step passes. There is one mode —
production — so there is nothing to choose between.

To write `.env` by hand instead, copy `.env.example`. The values that must change:

```bash
# The public HTTPS origin. Sign-in links and the Zarinpal callback are built from it.
APP_URL="https://coaching.example.com"
AUTH_URL="https://coaching.example.com"

# Sessions last five years and are signed with this. Keep it — changing it logs everyone out.
AUTH_SECRET="<openssl rand -base64 32>"
CRON_SECRET="<openssl rand -hex 32>"

# Payments: switch off the fake gateway.
PAYMENT_PROVIDER="zarinpal"
ZARINPAL_MERCHANT_ID="<36-character merchant id>"

# Optional. Sign-in links (and the 6-digit code) are printed to the log either way; this
# adds email delivery. Leave SMTP_HOST empty to skip SMTP. SMTP_USER/SMTP_PASSWORD are only
# needed if the relay requires auth.
SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_USER="user"
SMTP_PASSWORD="pass"
EMAIL_FROM="no-reply@coaching.example.com"

# Who the seed makes the owner.
SEED_OWNER_EMAIL="you@example.com"
```

> `DATABASE_URL` needs no password and points at **`db`**, the service name — not `localhost`:
> `postgresql://coaching@db:5432/coaching?schema=public`.

Then:

```bash
docker compose run --rm build
docker compose up -d
docker compose ps          # db healthy, web healthy
```

`web` runs `prisma migrate deploy` on every boot, before it starts serving — it only applies
committed migrations, never generates or resets. A failed migration makes the container exit,
so `restart: unless-stopped` keeps retrying until whatever is wrong (usually `db` not yet
reachable) clears; `docker compose logs web` shows the attempt.

### Create the first user, and sign in

Sign-up is invite-only and there is no bootstrap UI, so the first owner is seeded directly. The
seed reads `SEED_OWNER_EMAIL` from `.env`, creates that one account, and is safe to re-run:

```bash
docker compose run --rm web npx tsx prisma/seed.ts
```

There are no passwords anywhere. Enter that email at `https://coaching.example.com/signin`,
then read the link out of the log — it is **always** printed there, whether or not SMTP is
configured:

```bash
docker compose logs web | tail -20
```

Anyone who can read that log can sign in as anyone, which is the same trust boundary as the
Docker host itself. Keep shell access to the server to people who are already administrators.

Once in, invite everyone else from **مراجعان → دعوت عضو جدید**, and set up packages and
availability in the app. The session lasts five years and survives redeploys, so this is
normally done once.

---

## 3. Reverse proxy

### nginx

```nginx
server {
    listen 443 ssl http2;
    server_name coaching.example.com;

    ssl_certificate     /etc/letsencrypt/live/coaching.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/coaching.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:9234;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        # Auth.js builds callback URLs from these. Get them wrong and sign-in redirects
        # to http:// and the session cookie is dropped.
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host  $host;
    }
}

server {
    listen 80;
    server_name coaching.example.com;
    return 301 https://$host$request_uri;
}
```

### Firewall

Only 80/443 should be open. Port 9234 must **not** be reachable from the internet — the proxy
reaches it over loopback:

```bash
ufw allow 80,443/tcp
ufw deny 9234/tcp
```

There is no database port to firewall: Postgres is unpublished, so it is reachable only from
the other containers.

> Docker writes its own iptables rules, which bypass ufw for published ports. `ufw deny` alone
> is not enough — bind `web` to loopback by setting `APP_PORT=127.0.0.1:9234` in `.env` if the
> proxy runs on the same host. Verify from another machine with
> `curl http://<server>:9234` and confirm it is refused.

---

## 4. Coach landing pages and custom domains

Each coach can optionally publish a public landing page. It is reachable two ways:

- `https://<your-domain>/c/<slug>` — always available once the coach enables the page
- `https://<the-coach-s-own-domain>/` — if they point a domain at this server

**Everything arrives on the same port 9234.** Custom domains need no extra listener, no extra
container, and no second app instance — the app reads the request's `Host` header and decides
which coach's page to serve. A host that matches no coach falls through and serves the app
normally, so pointing an unrelated domain here is harmless.

### Setting one up

1. The coach fills in **صفحه معرفی** in the app: a slug, optionally their domain, and the page
   content, then ticks the enable box.
2. The domain's owner adds a DNS record pointing at this server:

   ```
   coach-domain.ir.   CNAME   coaching.example.com.
   ```

   A root/apex domain usually cannot take a CNAME — use an `A` record to the server's IP, or
   the provider's ALIAS/ANAME record.
3. The reverse proxy must terminate TLS for that domain and forward it to `127.0.0.1:9234`.

Coaches enter the domain **without** scheme or `www.`: `sara-coaching.ir`, not
`https://www.sara-coaching.ir/`. The app normalises the Host header the same way, so
`www.sara-coaching.ir` and a `:9234` suffix both still match.

### TLS for domains you do not know in advance

New coach domains appear whenever a coach adds one, so certificates cannot be listed up front.

If your reverse proxy supports on-demand ACME issuance with an authorising callback, point it
at `http://web:3000/api/landing/verify-domain`. It answers 200 only for a domain some coach has
registered and enabled, and 404 otherwise — the mandatory check that keeps the proxy from
attempting issuance for any hostname aimed at the server, which is both an abuse vector and a
quick way to exhaust Let's Encrypt rate limits.

**nginx** has no on-demand mode, so each domain needs its own certificate and server block:

```bash
certbot --nginx -d sara-coaching.ir -d www.sara-coaching.ir
```

```nginx
server {
    listen 443 ssl http2;
    server_name sara-coaching.ir www.sara-coaching.ir;
    ssl_certificate     /etc/letsencrypt/live/sara-coaching.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/sara-coaching.ir/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:9234;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;   # this is what selects the coach
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> `proxy_set_header Host $host` is not optional. If the proxy rewrites the Host to the
> upstream's name, every custom domain silently serves the main app instead of the landing
> page.

### Notes

- A coach cannot claim the app's own domain; the app rejects it. Otherwise the whole practice
  would resolve to one coach's landing page.
- Slugs and domains are unique across the practice.
- Page assets are host-relative, so the same markup works on every domain. The only absolute
  link is the booking call to action, which crosses to `APP_URL` deliberately: Auth.js issues
  cookies and callbacks for that origin only, so a sign-in begun on a coach's domain would
  return to a cookie that origin cannot read.

---

## 5. Cron jobs

Both endpoints authenticate with `CRON_SECRET` as a Bearer token and reject everything else
with 401. Add to the host's crontab (`crontab -e`):

```cron
CRON_SECRET=<the same value as in .env>

*/5  * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:9234/api/cron/reconcile-payments >/dev/null
*/15 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:9234/api/cron/reminders >/dev/null
```

**`reconcile-payments` is not optional.** It re-verifies payments where the client paid but
never returned to the callback — a closed tab, a dropped connection on the way back from the
bank. Without it, those clients are charged and receive nothing.

`reminders` sends the 24h and 1h session reminders. Both are safe to run repeatedly: the
reminder job is guarded by a unique `(sessionId, kind)` row, and settlement grants credits
exactly once.

---

## 6. Backups

Everything stateful is under `./data`. A `pg_dump` is the portable form of the database and is
what the script below takes.

```bash
# /usr/local/bin/coaching-backup.sh
set -euo pipefail
BACKUP_DIR=/var/backups/coaching
mkdir -p "$BACKUP_DIR"
cd /srv/coaching   # wherever the repo lives
docker compose exec -T db pg_dump -U coaching coaching \
  | gzip > "$BACKUP_DIR/coaching-$(date +%F-%H%M).sql.gz"
find "$BACKUP_DIR" -name 'coaching-*.sql.gz' -mtime +30 -delete
```

```cron
30 3 * * * /usr/local/bin/coaching-backup.sh
```

Restore:

```bash
gunzip -c coaching-2026-08-28-0330.sql.gz | docker compose exec -T db psql -U coaching -d coaching
```

Test a restore into a scratch database at least once — an untested backup is not a backup.

---

## 7. Updating

```bash
cd /srv/coaching
git pull
docker compose run --rm build
docker compose up -d
```

`web` applies any new migrations on boot, before it starts serving again. Take a backup first
if the release contains schema changes.

Roll back:

```bash
git checkout <previous-tag>
docker compose run --rm build
docker compose up -d
```

Note that a rollback does **not** undo a migration. If a release changed the schema
destructively, restore the database from backup as well.

### Moving an install that predates `./data`

Earlier versions kept the database in a named volume (`coaching_pgdata`) and used a password.
The data directory carries its own `pg_hba.conf`, written when it was first initialised, so
switching to passwordless auth means starting a fresh directory and restoring a dump into it:

```bash
cd /srv/coaching
docker compose exec -T db pg_dump -U coaching coaching | gzip > pre-move.sql.gz
docker compose down
git pull
docker compose up -d db                    # initialises ./data/postgres, no password
gunzip -c pre-move.sql.gz | docker compose exec -T db psql -U coaching -d coaching
docker compose run --rm build
docker compose up -d                       # web applies what is new, then starts serving
docker volume rm coaching_pgdata           # only once the app is verified working
```

Keep `pre-move.sql.gz` until you have signed in and clicked around. Everyone stays logged in
across this, provided `AUTH_SECRET` in `.env` is not regenerated.

---

## 8. Going-live checklist

- [ ] Domain resolves to the server; certificate issued and auto-renewing
- [ ] `APP_URL` and `AUTH_URL` are the `https://` origin, no trailing slash
- [ ] `AUTH_SECRET` and `CRON_SECRET` generated fresh (not the example values)
- [ ] Port 9234 firewalled off from the internet
- [ ] `PAYMENT_PROVIDER=zarinpal` and merchant id set
- [ ] `/dev/gateway` returns 404 (it refuses to render once the provider is zarinpal)
- [ ] `SMTP_HOST` set — otherwise sign-in links only appear in the container log
- [ ] `./data` included in the backup, and excluded from anything world-readable
- [ ] Both cron jobs installed and returning 200
- [ ] Nightly backup installed, and one restore rehearsed
- [ ] One real end-to-end purchase completed and the credits confirmed

---

## 9. Operations

```bash
docker compose ps                     # what is running
docker compose logs -f web            # app logs, including migrations run at boot
docker compose restart web
docker compose exec db psql -U coaching -d coaching   # a psql shell

# Verify the constraint that prevents double-booking is present:
docker compose exec db psql -U coaching -d coaching -c \
  "SELECT conname FROM pg_constraint WHERE conname = 'coaching_session_no_overlap';"
```

### Troubleshooting

| Symptom | Cause |
|---|---|
| `web` crash-looping right after `db` goes healthy | Migration failed. `web` runs `prisma migrate deploy` before serving, on every start — read `docker compose logs web`. |
| Sign-in redirects to `http://` and loses the session | Proxy is not sending `X-Forwarded-Proto`, or `AUTH_URL` is not the https origin. |
| Magic-link email never arrives | `SMTP_HOST` empty, or delivery failed — the link and code are always in `docker compose logs web`. |
| Payment succeeds but no credits | Check `reconcile-payments` cron is running; settlement is idempotent and will catch up. |
| `password authentication failed` | `./data/postgres` predates the switch to passwordless auth. Either keep the password in `DATABASE_URL`, or start a fresh data directory from a dump. |
| Everyone logged out after a deploy | `AUTH_SECRET` changed — usually `./setup.sh` re-run on an existing install. Restore it from the `.env.backup.*` it wrote. |
