#!/usr/bin/env bash
#
# Interactive setup wizard. Collects and validates every setting, then writes .env — and only
# then. Nothing is written until all steps pass, so an abandoned or failed run leaves any
# existing .env untouched.
#
#   ./setup.sh
#
# There is one deployment mode: production, on a server, in Docker. The database has no
# password (it is unreachable from outside the compose network) and the owner has no password
# (they sign in with a magic link, printed to `docker compose logs web`), so this asks for
# neither.
#
set -euo pipefail

cd "$(dirname "$0")"

BOLD=$(printf '\033[1m'); DIM=$(printf '\033[2m'); RED=$(printf '\033[31m')
GREEN=$(printf '\033[32m'); YELLOW=$(printf '\033[33m'); RESET=$(printf '\033[0m')

STEP=0
TOTAL=7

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
  info "Replacing it generates a new AUTH_SECRET, which signs every logged-in user out."
  yesno "Replace it? A timestamped backup is kept" n || die "Nothing written. Existing .env left as it is."
  ok "Will back up the current .env before writing."
  REPLACING=yes
else
  ok "No .env yet."
  REPLACING=no
fi

# ---------------------------------------------------------------- 3. address
step "Address"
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
ok "app at $APP_URL"

# ---------------------------------------------------------------- 4. secrets
step "Secrets"
AUTH_SECRET=$(secret)
CRON_SECRET=$(hexsec)
ok "AUTH_SECRET generated — sessions last five years and are signed with it; keep it stable."
ok "CRON_SECRET generated"

# ---------------------------------------------------------------- 5. payments
step "Payments"
PAYMENT_PROVIDER=fake
ZARINPAL_MERCHANT_ID=""
ZARINPAL_BASE_URL="https://payment.zarinpal.com"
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

# ---------------------------------------------------------------- 6. email and sign-in
step "Email and sign-in"
info "Sign-in links (and the 6-digit code) are always printed to 'docker compose logs web'. SMTP only adds delivery."
SMTP_HOST=""
SMTP_PORT="587"
SMTP_USER=""
SMTP_PASSWORD=""
EMAIL_FROM="no-reply@example.com"
AUTH_GOOGLE_ID=""
AUTH_GOOGLE_SECRET=""
if yesno "Configure SMTP for magic-link emails?" y; then
  while [ -z "$SMTP_HOST" ]; do
    ask SMTP_HOST "SMTP host"
  done
  ask REPLY_PORT "SMTP port" "587"
  case $REPLY_PORT in
    ''|*[!0-9]*) warn "Not a number, using 587"; SMTP_PORT="587" ;;
    *) SMTP_PORT=$REPLY_PORT ;;
  esac
  ask SMTP_USER "SMTP username (blank if the relay needs no auth)"
  if [ -n "$SMTP_USER" ]; then
    printf '  SMTP password: '
    IFS= read -rs SMTP_PASSWORD || true
    printf '\n'
  fi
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
  warn "No SMTP: the log is the only place sign-in links appear."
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

# ---------------------------------------------------------------- 7. first owner
step "First owner"
info "The only account that can invite everyone else. Created by the seed command printed at the end."
OWNER_EMAIL=""
while [ -z "$OWNER_EMAIL" ]; do
  ask REPLY_OWNER "Owner email"
  if printf '%s' "$REPLY_OWNER" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'; then
    OWNER_EMAIL=$(lower "$REPLY_OWNER")
  else
    warn "That does not look like an email address."
  fi
done

# ---------------------------------------------------------------- write
printf '\n%sReview%s\n' "$BOLD" "$RESET"
printf '  %-22s %s\n' "APP_URL"          "$APP_URL"
printf '  %-22s %s\n' "APP_PORT"         "$APP_PORT"
printf '  %-22s %s\n' "database"         "db:5432, no password, not published"
printf '  %-22s %s\n' "data directory"   "./data"
printf '  %-22s %s\n' "payments"         "$PAYMENT_PROVIDER"
printf '  %-22s %s\n' "smtp"             "$([ -n "$SMTP_HOST" ] && echo configured || echo 'not configured')"
printf '  %-22s %s\n' "google sign-in"   "$([ -n "$AUTH_GOOGLE_ID" ] && echo configured || echo 'not configured')"
printf '  %-22s %s\n' "owner"            "$OWNER_EMAIL"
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
# Generated by ./setup.sh on $(date -u '+%Y-%m-%d %H:%M:%S UTC').
# Contains secrets — never commit this file.

# ---- Database ---------------------------------------------------------------
# No password: Postgres has no host port, so only the other containers can reach it.
DATABASE_URL="postgresql://coaching@db:5432/coaching?schema=public"
POSTGRES_USER=coaching
POSTGRES_DB=coaching

# ---- App --------------------------------------------------------------------
APP_PORT=$APP_PORT
APP_URL="$APP_URL"
AUTH_URL="$APP_URL"
# Sessions are signed with this and last five years. Changing it signs everyone out.
AUTH_SECRET="$AUTH_SECRET"

# ---- Auth providers ---------------------------------------------------------
AUTH_GOOGLE_ID="$AUTH_GOOGLE_ID"
AUTH_GOOGLE_SECRET="$AUTH_GOOGLE_SECRET"
SMTP_HOST="$SMTP_HOST"
SMTP_PORT="$SMTP_PORT"
SMTP_USER="$SMTP_USER"
SMTP_PASSWORD="$SMTP_PASSWORD"
EMAIL_FROM="$EMAIL_FROM"

# ---- Payments ---------------------------------------------------------------
PAYMENT_PROVIDER="$PAYMENT_PROVIDER"
ZARINPAL_MERCHANT_ID="$ZARINPAL_MERCHANT_ID"
ZARINPAL_BASE_URL="$ZARINPAL_BASE_URL"

# ---- Cron -------------------------------------------------------------------
CRON_SECRET="$CRON_SECRET"

# ---- First owner ------------------------------------------------------------
# Read by prisma/seed.ts only, never by the app.
SEED_OWNER_EMAIL="$OWNER_EMAIL"
EOF
chmod 600 "$TMP"
mv "$TMP" .env
trap - EXIT
ok ".env written (permissions 600)"

printf '\n%sNext:%s\n' "$BOLD" "$RESET"
cat <<EOF
  docker compose run --rm build
  docker compose up -d
  docker compose run --rm web npx tsx prisma/seed.ts

  The seed creates $OWNER_EMAIL as the owner and nothing else. To sign in, enter that
  address at ${APP_URL}/signin, then read the link from:

  docker compose logs web

  Then point your reverse proxy at 127.0.0.1:${APP_PORT##*:} and add the two cron jobs.
  Full walkthrough: docs/DEPLOYMENT.md
EOF
printf '\n'
