#!/usr/bin/env bash
#
# Interactive setup wizard. Collects and validates every setting, then writes .env — and only
# then. Nothing is written until all steps pass, so an abandoned or failed run leaves any
# existing .env untouched.
#
#   ./setup.sh
#
set -euo pipefail

cd "$(dirname "$0")"

BOLD=$(printf '\033[1m'); DIM=$(printf '\033[2m'); RED=$(printf '\033[31m')
GREEN=$(printf '\033[32m'); YELLOW=$(printf '\033[33m'); RESET=$(printf '\033[0m')

STEP=0
TOTAL=10

step()  { STEP=$((STEP + 1)); printf '\n%s[%d/%d] %s%s\n' "$BOLD" "$STEP" "$TOTAL" "$1" "$RESET"; }
ok()    { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$1"; }
warn()  { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$1"; }
info()  { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
die()   { printf '\n%serror:%s %s\n' "$RED" "$RESET" "$1" >&2; exit 1; }

# ask <var> <prompt> [default]
ask() {
  local __var=$1 __prompt=$2 __default=${3:-} __reply=""
  if [ -n "$__default" ]; then
    printf '  %s [%s]: ' "$__prompt" "$__default"
  else
    printf '  %s: ' "$__prompt"
  fi
  IFS= read -r __reply || true
  [ -z "$__reply" ] && __reply=$__default
  eval "$__var=\$__reply"
}

# yesno <prompt> <default y|n>  -> returns 0 for yes
yesno() {
  local prompt=$1 default=$2 reply=""
  printf '  %s [%s]: ' "$prompt" "$([ "$default" = y ] && echo 'Y/n' || echo 'y/N')"
  IFS= read -r reply || true
  [ -z "$reply" ] && reply=$default
  case $(printf '%s' "$reply" | tr '[:upper:]' '[:lower:]') in
    y|yes) return 0 ;;
    *)     return 1 ;;
  esac
}

lower()  { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }
secret() { openssl rand -base64 32 | tr -d '\n'; }
hexsec() { openssl rand -hex 32 | tr -d '\n'; }
# Alphanumeric only: the password is interpolated into DATABASE_URL, where @ : / ? # would
# split the URL apart.
#
# `cut` rather than `head -c`: head closes the pipe as soon as it has its bytes, the writer
# takes SIGPIPE, and under `set -o pipefail` that non-zero status kills the whole script.
pgpass() { openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | cut -c1-32; }

# Percent-encode the characters that are reserved inside a URL's userinfo section, so a
# hand-typed password with punctuation still produces a valid DATABASE_URL.
urlencode() {
  local s=$1 out="" i c
  for (( i = 0; i < ${#s}; i++ )); do
    c=${s:i:1}
    case $c in
      [A-Za-z0-9._~-]) out+=$c ;;
      *) out+=$(printf '%%%02X' "'$c") ;;
    esac
  done
  printf '%s' "$out"
}

printf '%s\n' "${BOLD}مرکز کوچینگ — setup${RESET}"
info "Collects every setting, validates it, then writes .env at the end."

# ---------------------------------------------------------------- 1. prerequisites
step "Checking prerequisites"
command -v docker >/dev/null 2>&1 || die "docker is not installed. See https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "the docker compose plugin is missing (docker compose version)."
command -v openssl >/dev/null 2>&1 || die "openssl is required to generate secrets."
ok "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '(daemon not running)')"
ok "docker compose"
ok "openssl"
docker info >/dev/null 2>&1 || warn "the Docker daemon is not running — start it before bringing the stack up."

# ---------------------------------------------------------------- 2. existing .env
step "Checking for an existing .env"
if [ -f .env ]; then
  warn ".env already exists."
  yesno "Replace it? A timestamped backup is kept" n || die "Nothing written. Existing .env left as it is."
  ok "Will back up the current .env before writing."
  REPLACING=yes
else
  ok "No .env yet."
  REPLACING=no
fi

# ---------------------------------------------------------------- 3. mode
step "Deployment mode"
info "production — the stack runs behind your reverse proxy; the app talks to the db container."
info "development — you run 'npm run dev' on this machine against the db container."
MODE=""
while [ -z "$MODE" ]; do
  ask REPLY_MODE "production or development" "development"
  case $(lower "$REPLY_MODE") in
    prod|production) MODE=production ;;
    dev|development) MODE=development ;;
    *) warn "Type 'production' or 'development'." ;;
  esac
done
ok "$MODE"

# ---------------------------------------------------------------- 4. urls and ports
step "Address"
if [ "$MODE" = production ]; then
  APP_URL=""
  while [ -z "$APP_URL" ]; do
    ask REPLY_URL "Public URL of the app (https://coaching.example.com)"
    REPLY_URL=${REPLY_URL%/}
    case $REPLY_URL in
      https://*.*) APP_URL=$REPLY_URL ;;
      http://*.*)
        warn "Zarinpal will not call back to a plain-HTTP origin, and Auth.js cookies need HTTPS."
        yesno "Use it anyway?" n && APP_URL=$REPLY_URL
        ;;
      *) warn "Enter a full URL including the scheme, e.g. https://coaching.example.com" ;;
    esac
  done

  APP_PORT=""
  while [ -z "$APP_PORT" ]; do
    ask REPLY_PORT "Host port for the app (your proxy forwards here)" "9234"
    if printf '%s' "$REPLY_PORT" | grep -Eq '^(([0-9]{1,3}\.){3}[0-9]{1,3}:)?[0-9]{1,5}$'; then
      APP_PORT=$REPLY_PORT
    else
      warn "Enter a port (9234) or an address and port (127.0.0.1:9234)."
    fi
  done
  PORT_ONLY=${APP_PORT##*:}
  if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$PORT_ONLY" -sTCP:LISTEN >/dev/null 2>&1; then
    warn "Something is already listening on port $PORT_ONLY."
  fi
  DB_PORT=5432
else
  APP_URL="http://localhost:3000"
  APP_PORT=9234
  DB_PORT=""
  while [ -z "$DB_PORT" ]; do
    ask REPLY_DBPORT "Host port for Postgres in development" "5432"
    if printf '%s' "$REPLY_DBPORT" | grep -Eq '^[0-9]{1,5}$'; then
      DB_PORT=$REPLY_DBPORT
    else
      warn "Enter a port number."
    fi
  done
fi
ok "app at $APP_URL"

# ---------------------------------------------------------------- 5. database
step "Database"
POSTGRES_USER=coaching
POSTGRES_DB=coaching
if [ "$MODE" = production ]; then
  if yesno "Generate a random database password?" y; then
    POSTGRES_PASSWORD=$(pgpass)
    ok "Generated a 32-character password."
  else
    POSTGRES_PASSWORD=""
    while [ -z "$POSTGRES_PASSWORD" ]; do
      printf '  Database password: '
      IFS= read -rs POSTGRES_PASSWORD || true
      printf '\n'
      [ ${#POSTGRES_PASSWORD} -lt 12 ] && { warn "Use at least 12 characters."; POSTGRES_PASSWORD=""; }
    done
  fi
  # Inside compose the app reaches Postgres by service name, never localhost.
  DB_HOST=db
else
  POSTGRES_PASSWORD=coaching
  info "Development password is 'coaching' — the database is bound to 127.0.0.1 only."
  DB_HOST=localhost
fi
DATABASE_URL="postgresql://${POSTGRES_USER}:$(urlencode "$POSTGRES_PASSWORD")@${DB_HOST}:5432/${POSTGRES_DB}?schema=public"
[ "$MODE" = development ] && DATABASE_URL="postgresql://${POSTGRES_USER}:$(urlencode "$POSTGRES_PASSWORD")@localhost:${DB_PORT}/${POSTGRES_DB}?schema=public"
ok "DATABASE_URL points at ${DB_HOST}"

# ---------------------------------------------------------------- 6. secrets
step "Secrets"
AUTH_SECRET=$(secret)
CRON_SECRET=$(hexsec)
ok "AUTH_SECRET generated"
ok "CRON_SECRET generated"

# ---------------------------------------------------------------- 7. payments, email, oauth
step "Payments"
PAYMENT_PROVIDER=fake
ZARINPAL_MERCHANT_ID=""
ZARINPAL_BASE_URL="https://payment.zarinpal.com"
if [ "$MODE" = production ]; then
  if yesno "Enable Zarinpal now? (no keeps the in-app fake gateway)" y; then
    while [ -z "$ZARINPAL_MERCHANT_ID" ]; do
      ask REPLY_MID "Zarinpal merchant id (36 characters)"
      if printf '%s' "$REPLY_MID" | grep -Eq '^[0-9a-fA-F-]{36}$'; then
        ZARINPAL_MERCHANT_ID=$REPLY_MID
        PAYMENT_PROVIDER=zarinpal
      else
        warn "A merchant id is 36 characters, like aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
      fi
    done
    ok "Zarinpal enabled"
  else
    warn "Leaving PAYMENT_PROVIDER=fake. /dev/gateway stands in for the bank — do not take real money this way."
  fi
else
  info "Development uses the fake gateway at /dev/gateway."
fi

step "Email and sign-in"
EMAIL_SERVER=""
EMAIL_FROM="no-reply@example.com"
AUTH_GOOGLE_ID=""
AUTH_GOOGLE_SECRET=""
if yesno "Configure SMTP for magic-link emails?" "$([ "$MODE" = production ] && echo y || echo n)"; then
  while [ -z "$EMAIL_SERVER" ]; do
    ask REPLY_SMTP "SMTP URL (smtp://user:pass@host:587)"
    case $REPLY_SMTP in
      smtp://*|smtps://*) EMAIL_SERVER=$REPLY_SMTP ;;
      *) warn "Must start with smtp:// or smtps://" ;;
    esac
  done
  FROM_OK=""
  while [ -z "$FROM_OK" ]; do
    ask REPLY_FROM "From address" "no-reply@${APP_URL#*://}"
    if printf '%s' "$REPLY_FROM" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'; then
      EMAIL_FROM=$REPLY_FROM; FROM_OK=yes
    else
      warn "That does not look like an email address."
    fi
  done
  ok "SMTP configured"
else
  warn "Magic links will be printed to the container log instead of emailed."
fi

if yesno "Configure Google sign-in?" n; then
  ask AUTH_GOOGLE_ID "Google client id"
  printf '  Google client secret: '
  IFS= read -rs AUTH_GOOGLE_SECRET || true
  printf '\n'
  if [ -z "$AUTH_GOOGLE_ID" ] || [ -z "$AUTH_GOOGLE_SECRET" ]; then
    warn "Both values are needed; skipping Google sign-in."
    AUTH_GOOGLE_ID=""; AUTH_GOOGLE_SECRET=""
  else
    ok "Google sign-in configured"
    info "Authorised redirect URI: ${APP_URL}/api/auth/callback/google"
  fi
fi

# ---------------------------------------------------------------- 8. first owner
step "First owner"
info "The only account that can invite everyone else. Created by the seed command printed at the end."
OWNER_EMAIL=""
while [ -z "$OWNER_EMAIL" ]; do
  ask REPLY_OWNER "Owner email" "$([ "$MODE" = production ] && echo '' || echo 'owner@coaching.local')"
  if printf '%s' "$REPLY_OWNER" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'; then
    OWNER_EMAIL=$(lower "$REPLY_OWNER")
  else
    warn "That does not look like an email address."
  fi
done

# A password matters most when SMTP is not configured: without one the only way in is the
# magic link, which in that case is only written to the container log.
SEED_OWNER_PASSWORD=""
if yesno "Set a password for the owner? (they can always use the magic link too)" "$([ -z "$EMAIL_SERVER" ] && echo y || echo n)"; then
  while [ -z "$SEED_OWNER_PASSWORD" ]; do
    REPLY_PW=""; REPLY_PW2=""
    printf '  Owner password (at least 10 characters): '
    IFS= read -rs REPLY_PW || true
    printf '\n'
    if [ ${#REPLY_PW} -lt 10 ]; then
      warn "Use at least 10 characters."
      continue
    fi
    printf '  Repeat it: '
    IFS= read -rs REPLY_PW2 || true
    printf '\n'
    if [ "$REPLY_PW" != "$REPLY_PW2" ]; then
      warn "They do not match."
      continue
    fi
    # The value is single-quoted in .env — docker compose interpolates $ inside double
    # quotes, so a password containing one would reach the seed mangled. Single quoting
    # carries everything except a single quote itself.
    case $REPLY_PW in
      *\'*) warn "Avoid the ' character; anything else is fine."; continue ;;
    esac
    SEED_OWNER_PASSWORD=$REPLY_PW
  done
  ok "Password sign-in will be enabled for $OWNER_EMAIL"
else
  if [ -z "$EMAIL_SERVER" ]; then
    warn "No password and no SMTP: the owner's magic link will only appear in 'docker compose logs web'."
  fi
fi

# ---------------------------------------------------------------- 9. write
step "Review"
printf '  %-22s %s\n' "mode"             "$MODE"
printf '  %-22s %s\n' "APP_URL"          "$APP_URL"
printf '  %-22s %s\n' "APP_PORT"         "$APP_PORT"
printf '  %-22s %s\n' "database host"    "$DB_HOST"
printf '  %-22s %s\n' "payments"         "$PAYMENT_PROVIDER"
printf '  %-22s %s\n' "smtp"             "$([ -n "$EMAIL_SERVER" ] && echo configured || echo 'not configured')"
printf '  %-22s %s\n' "google sign-in"   "$([ -n "$AUTH_GOOGLE_ID" ] && echo configured || echo 'not configured')"
printf '  %-22s %s\n' "owner"            "$OWNER_EMAIL$([ -n "$SEED_OWNER_PASSWORD" ] && echo ' (with password)' || echo '')"
printf '\n'
yesno "Write .env now?" y || die "Nothing written."

if [ "$REPLACING" = yes ]; then
  BACKUP=".env.backup.$(date +%Y%m%d-%H%M%S)"
  cp .env "$BACKUP"
  ok "Backed up to $BACKUP"
fi

# Written to a temp file and moved into place, so an interrupted write cannot leave a
# half-finished .env behind.
TMP=$(mktemp ".env.tmp.XXXXXX")
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<EOF
# Generated by ./setup.sh on $(date -u '+%Y-%m-%d %H:%M:%S UTC') for $MODE.
# Contains secrets — never commit this file.

# ---- Database ---------------------------------------------------------------
DATABASE_URL="$DATABASE_URL"
POSTGRES_USER=$POSTGRES_USER
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGRES_DB=$POSTGRES_DB

# ---- App --------------------------------------------------------------------
APP_PORT=$APP_PORT
DB_PORT=$DB_PORT
APP_URL="$APP_URL"
AUTH_URL="$APP_URL"
AUTH_SECRET="$AUTH_SECRET"

# ---- Auth providers ---------------------------------------------------------
AUTH_GOOGLE_ID="$AUTH_GOOGLE_ID"
AUTH_GOOGLE_SECRET="$AUTH_GOOGLE_SECRET"
EMAIL_SERVER="$EMAIL_SERVER"
EMAIL_FROM="$EMAIL_FROM"

# ---- Payments ---------------------------------------------------------------
PAYMENT_PROVIDER="$PAYMENT_PROVIDER"
ZARINPAL_MERCHANT_ID="$ZARINPAL_MERCHANT_ID"
ZARINPAL_BASE_URL="$ZARINPAL_BASE_URL"

# ---- Cron -------------------------------------------------------------------
CRON_SECRET="$CRON_SECRET"

# ---- First owner ------------------------------------------------------------
# Read by prisma/seed.ts only. Delete SEED_OWNER_PASSWORD once the owner has signed in;
# the hash is in the database by then and this plaintext copy is no longer needed.
SEED_OWNER_EMAIL="$OWNER_EMAIL"
SEED_OWNER_PASSWORD='$SEED_OWNER_PASSWORD'
EOF
chmod 600 "$TMP"
mv "$TMP" .env
trap - EXIT
ok ".env written (permissions 600)"

printf '\n%sNext:%s\n' "$BOLD" "$RESET"
if [ "$MODE" = production ]; then
  cat <<EOF
  docker compose up -d --build
  docker compose run --rm migrate npx tsx prisma/seed.ts

  The seed reads SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD from the .env just written, and
  creates $OWNER_EMAIL as the owner. It also creates a demo practice — sample coaches,
  clients and sessions — so remove those from the app once you are in.

  Then point your reverse proxy at 127.0.0.1:${APP_PORT##*:} and add the two cron jobs.
  Full walkthrough: docs/DEPLOYMENT.md
EOF
else
  cat <<EOF
  npm install
  npm run db:up && npm run db:deploy && npm run db:seed
  npm run dev
EOF
fi
printf '\n'
