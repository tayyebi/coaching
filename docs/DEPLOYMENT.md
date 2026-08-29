# Deployment guide

Running the coaching app on a server with Docker. The stack is three containers: `db`
(Postgres 16), `migrate` (one-shot, applies migrations then exits), and `web` (the Next.js
app, published on **port 9234**).

Nothing needs to be installed on the host except Docker — no Node, no Postgres.

---

## 1. What the port layout is, and why

| Service | Binding | Reachable from |
|---|---|---|
| `web` | `0.0.0.0:9234` → container `3000` | the internet, via your reverse proxy |
| `db` | **not published** | only `web` and `migrate`, as `db:5432` on the compose network |
| `migrate` | none | runs and exits |

Postgres has no host port mapping at all. Nothing outside the stack needs it, and leaving it
unpublished means this stack cannot collide with another Postgres already using 5432 on the
server. Reach it with `docker compose exec db psql -U coaching -d coaching` when you need a
shell — that goes through the container, not a host port.

The app is published on **9234**, not 80, on the assumption that the server already runs a
reverse proxy (nginx, Caddy, Traefik) terminating TLS for one or more sites. Point that proxy
at `127.0.0.1:9234`.

> **Zarinpal will not call back to a plain-HTTP origin.** TLS must work before payments do.
> Get the domain resolving and the certificate issued *before* switching `PAYMENT_PROVIDER`
> to `zarinpal`.

Change the port by setting `APP_PORT` in `.env`.

### If the server has nothing on 80/443

This stack can terminate TLS itself. Set your hostname in `Caddyfile`, then bring it up with
the `tls` profile — Caddy takes 80/443 and provisions a certificate automatically:

```bash
docker compose --profile tls up -d
```

Do **not** use that profile if nginx or another proxy already owns those ports.

---

## 2. First deploy

```bash
git clone https://github.com/tayyebi/coaching.git
cd coaching
cp .env.example .env
```

Fill in `.env`. The values that must change from their defaults:

```bash
# A strong database password, and the SAME password inside DATABASE_URL.
POSTGRES_PASSWORD=<strong password>
DATABASE_URL="postgresql://coaching:<strong password>@db:5432/coaching?schema=public"

# The public HTTPS origin. Magic-link emails and the Zarinpal callback are built from it.
APP_URL="https://coaching.example.com"
AUTH_URL="https://coaching.example.com"

AUTH_SECRET="<openssl rand -base64 32>"
CRON_SECRET="<openssl rand -hex 32>"

# Payments: switch off the fake gateway.
PAYMENT_PROVIDER="zarinpal"
ZARINPAL_MERCHANT_ID="<36-character merchant id>"

# Magic-link delivery. With this empty, links are printed to the container log instead of
# being emailed — fine for a first smoke test, not for real users.
EMAIL_SERVER="smtp://user:pass@smtp.example.com:587"
EMAIL_FROM="no-reply@coaching.example.com"
```

> Inside Docker the database host is **`db`**, not `localhost`. The `.env.example` default uses
> `localhost` because that is what local development needs.

Then:

```bash
docker compose up -d --build
docker compose ps          # db healthy, migrate exited 0, web healthy
```

`migrate` runs `prisma migrate deploy`, which only applies committed migrations — it never
generates or resets. `web` will not start until it succeeds.

### Create the first user

Sign-up is invite-only and there is no bootstrap UI, so the first owner is seeded directly:

```bash
docker compose run --rm -e SEED_OWNER_EMAIL=you@example.com migrate npx tsx prisma/seed.ts
```

On a **production** database, seed once and then edit or remove the sample coaches and clients
through the app. To create only the owner and nothing else, insert the row directly instead:

```bash
docker compose exec db psql -U coaching -d coaching -c \
  "INSERT INTO \"User\" (id,email,name,role,status,\"createdAt\",\"updatedAt\")
   VALUES (gen_random_uuid()::text,'you@example.com','Your Name','OWNER','ACTIVE',now(),now());
   INSERT INTO \"CoachProfile\" (id,\"userId\")
   SELECT gen_random_uuid()::text, id FROM \"User\" WHERE email='you@example.com';"
```

Then sign in at `https://coaching.example.com/signin` and invite everyone else from
**مراجعان → دعوت عضو جدید**.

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

### Caddy (already on the host)

```caddyfile
coaching.example.com {
	encode gzip
	reverse_proxy 127.0.0.1:9234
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

## 4. Cron jobs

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

## 5. Backups

The database is the only stateful part. Everything else is rebuildable from the repo.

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

## 6. Updating

```bash
cd /srv/coaching
git pull
docker compose up -d --build
```

`migrate` applies any new migrations before `web` restarts. Take a backup first if the release
contains schema changes.

Roll back:

```bash
git checkout <previous-tag>
docker compose up -d --build
```

Note that a rollback does **not** undo a migration. If a release changed the schema
destructively, restore the database from backup as well.

---

## 7. Going-live checklist

- [ ] Domain resolves to the server; certificate issued and auto-renewing
- [ ] `APP_URL` and `AUTH_URL` are the `https://` origin, no trailing slash
- [ ] `AUTH_SECRET` and `CRON_SECRET` generated fresh (not the example values)
- [ ] `POSTGRES_PASSWORD` changed **and** matching inside `DATABASE_URL`
- [ ] Port 9234 firewalled off from the internet
- [ ] `PAYMENT_PROVIDER=zarinpal` and merchant id set
- [ ] `/dev/gateway` returns 404 (it refuses to render once the provider is zarinpal)
- [ ] `EMAIL_SERVER` set — otherwise magic links only appear in the container log
- [ ] Both cron jobs installed and returning 200
- [ ] Nightly backup installed, and one restore rehearsed
- [ ] One real end-to-end purchase completed and the credits confirmed

---

## 8. Operations

```bash
docker compose ps                     # what is running
docker compose logs -f web            # app logs
docker compose logs migrate           # last migration run
docker compose restart web
docker compose exec db psql -U coaching -d coaching   # a psql shell

# Verify the constraint that prevents double-booking is present:
docker compose exec db psql -U coaching -d coaching -c \
  "SELECT conname FROM pg_constraint WHERE conname = 'coaching_session_no_overlap';"
```

### Troubleshooting

| Symptom | Cause |
|---|---|
| `web` restarting, `migrate` exited non-zero | Migration failed. Read `docker compose logs migrate`; the app is intentionally held back. |
| Sign-in redirects to `http://` and loses the session | Proxy is not sending `X-Forwarded-Proto`, or `AUTH_URL` is not the https origin. |
| Magic-link email never arrives | `EMAIL_SERVER` empty — the link is in `docker compose logs web`. |
| Payment succeeds but no credits | Check `reconcile-payments` cron is running; settlement is idempotent and will catch up. |
| `password authentication failed` | `POSTGRES_PASSWORD` and the password inside `DATABASE_URL` disagree. |
| Changed `POSTGRES_PASSWORD` had no effect | Postgres only reads it when the volume is first created. Change it with `ALTER ROLE`, or recreate the volume. |
