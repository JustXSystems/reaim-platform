#!/usr/bin/env bash
# Runs on the server. `deploy/preprod.mjs` copies it there and calls it; see docs/DEPLOYMENT.md.
#
#   server.sh setup [--open|--protected]   prepare folders, database, and access. Safe to repeat.
#   server.sh release <id>                 start an uploaded release, check it, and switch to it
#   server.sh rollback                     go back to the release that ran before
#   server.sh status | access | logs       look, without changing anything
#   server.sh detach                       take the site off nginx and stop it. Data is kept.
set -Eeuo pipefail
umask 022
trap 'echo "stopped at line $LINENO" >&2' ERR

ROOT=${REAIM_ROOT:-/var/www/reaim-vidit}
DOMAIN=${REAIM_DOMAIN:-justxsystems.com}
BASE=${REAIM_BASE:-/vidit}
SITE=${REAIM_SITE:-/etc/nginx/sites-available/justxsystems.com}
KEEP=5

NAME=reaim-vidit
SNIPPET=/etc/nginx/snippets/$NAME.conf
ACCESS=/etc/nginx/snippets/$NAME-access.conf
UPSTREAM=/etc/nginx/conf.d/$NAME.conf
PASSWORDS=/etc/nginx/$NAME.htpasswd
OPS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

say() { printf '\033[36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31mfailed:\033[0m %s\n' "$*" >&2; exit 1; }

web_port() { [ "$1" = blue ] && echo 3055 || echo 3056; }
api_port() { [ "$1" = blue ] && echo 8055 || echo 8056; }
other() { [ "$1" = blue ] && echo green || echo blue; }
live_slot() { cat "$ROOT/state/live" 2>/dev/null || true; }
release_in() { cat "$ROOT/state/$1" 2>/dev/null || true; }

load_env() {
  [ -f "$ROOT/.env" ] || die "the server is not set up yet. Run: npm run preprod:setup"
  set -a; . "$ROOT/.env"; set +a
}

lock() {
  exec 9>"$ROOT/state/lock"
  flock -n 9 || die "another deployment is running"
}

compose() { # slot, arguments...
  local slot=$1; shift
  local release; release=$(release_in "$slot")
  API_IMAGE=reaim-api:$(cat "$ROOT/releases/$release/api-image") RELEASE_DIR=$ROOT/releases/$release BASE_PATH=$BASE PUBLIC_ORIGIN=https://$DOMAIN \
    WEB_PORT=$(web_port "$slot") API_PORT=$(api_port "$slot") docker compose -p "reaim-$slot" -f "$ROOT/releases/$release/ops/compose.app.yml" "$@"
}

# --- nginx -----------------------------------------------------------------------------------------------
# This server block also serves other live products, so every change is backed up, tested, and undone if
# nginx rejects it.

upstream_conf() {
  cat <<EOF
# Written by $NAME. The live release is the $1 slot.
upstream reaim_vidit_web { server 127.0.0.1:$(web_port "$1"); keepalive 16; }
upstream reaim_vidit_api { server 127.0.0.1:$(api_port "$1"); keepalive 16; }
EOF
}

snippet_conf() {
  local proxy="proxy_http_version 1.1;
    proxy_set_header Connection \"\";
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Authorization \"\";"
  local headers="add_header X-Robots-Tag \"noindex, nofollow\" always;
    add_header X-Content-Type-Options nosniff always;"
  local types="gzip_proxied any;
    gzip_vary on;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types application/json text/x-component text/css application/javascript text/plain image/svg+xml;"
  cat <<EOF
# ViDiT Layout Studio, pre-production. Written by $NAME; changes made here are replaced by the next deployment.

# Files with their content in the name. They come straight from disk, compressed in advance, and never change.
location ^~ $BASE/_next/static/ {
    alias $ROOT/assets/_next/static/;
    gzip_static on;
    gzip_vary on;
    access_log off;
    add_header Cache-Control "public, max-age=31536000, immutable";
    $headers
}
location ^~ $BASE/vendor/libredwg/ {
    alias $ROOT/live/public/vendor/libredwg/;
    gzip_static on;
    gzip_vary on;
    access_log off;
    add_header Cache-Control "public, max-age=31536000, immutable";
    $headers
}

# Files that keep their name between releases are checked again before they are reused.
# The PDF reader is a module, which browsers only run when it is sent as JavaScript. nginx does not know .mjs.
location ^~ $BASE/vendor/pdfjs/ {
    alias $ROOT/live/public/vendor/pdfjs/;
    types { application/javascript js mjs; }
    gzip_static on;
    gzip_vary on;
    access_log off;
    add_header Cache-Control "public, no-cache";
    $headers
}
location ^~ $BASE/vendor/ {
    alias $ROOT/live/public/vendor/;
    gzip_static on;
    gzip_vary on;
    access_log off;
    add_header Cache-Control "public, no-cache";
    $headers
}
location ^~ $BASE/samples/ {
    alias $ROOT/live/public/samples/;
    gzip_static on;
    gzip_vary on;
    access_log off;
    add_header Cache-Control "public, no-cache";
    $headers
}

# The API, on the same address as the app. Saved layouts carry a picture of the plan, hence the size.
location ^~ $BASE/api/ {
    include $ACCESS;
    client_max_body_size 32m;
    rewrite ^$BASE/api/(.*)\$ /\$1 break;
    proxy_pass http://reaim_vidit_api;
    $proxy
    proxy_read_timeout 60s;
    $types
    $headers
}

location = $BASE {
    include $ACCESS;
    proxy_pass http://reaim_vidit_web;
    $proxy
    $types
    $headers
}
location ^~ $BASE/ {
    include $ACCESS;
    proxy_pass http://reaim_vidit_web;
    $proxy
    proxy_read_timeout 60s;
    $types
    $headers
}
EOF
}

put() { sudo -n tee "$1" >/dev/null; }

# Applies whatever the named function writes. Puts the earlier files back when nginx does not accept them.
nginx_change() {
  local kept; kept=$(mktemp -d "$ROOT/backups/nginx/$(date +%Y%m%d-%H%M%S).XXXX") || die "nginx could not be backed up, so it was not changed"
  local file
  for file in "$SITE" "$SNIPPET" "$ACCESS" "$UPSTREAM"; do
    [ ! -f "$file" ] || { cp "$file" "$kept/$(basename "$(dirname "$file")")--$(basename "$file")" && cmp -s "$file" "$kept/$(basename "$(dirname "$file")")--$(basename "$file")"; } || die "nginx could not be backed up, so it was not changed"
  done
  if "$@" && sudo -n nginx -t 2>"$kept/test.log"; then
    sudo -n systemctl reload nginx
  else
    cat "$kept/test.log" >&2 2>/dev/null || true
    for file in "$SITE" "$SNIPPET" "$ACCESS" "$UPSTREAM"; do
      local copy="$kept/$(basename "$(dirname "$file")")--$(basename "$file")"
      if [ -f "$copy" ]; then put "$file" <"$copy"; elif [ "$file" != "$SITE" ]; then sudo -n rm -f "$file"; fi
    done
    sudo -n nginx -t >/dev/null 2>&1 || die "nginx does not accept its earlier files either. They are in $kept"
    die "nginx did not accept the change, so the earlier files were put back"
  fi
  # Keep the last twenty.
  ls -1dt "$ROOT"/backups/nginx/*/ | tail -n +21 | xargs -r rm -rf
}

write_routes() { # slot
  upstream_conf "$1" | put "$UPSTREAM" || return 1
  snippet_conf | put "$SNIPPET" || return 1
  if ! grep -qF "include $SNIPPET;" "$SITE"; then
    # Goes into the first server block, which is the one that answers https.
    local next; next=$(mktemp)
    awk -v line="    include $SNIPPET; # ReAIM pre-production" '{ print } !done && /^[[:space:]]*server_name[[:space:]]/ { print ""; print line; done = 1 }' "$SITE" >"$next"
    grep -qF "include $SNIPPET;" "$next" || { rm -f "$next"; echo "no server_name line in $SITE" >&2; return 1; }
    # Two added lines and nothing else, or the shared file is left alone.
    [ "$(wc -l <"$next")" -eq "$(($(wc -l <"$SITE") + 2))" ] || { rm -f "$next"; echo "$SITE could not be prepared" >&2; return 1; }
    put "$SITE" <"$next" || return 1
    rm -f "$next"
  fi
}

write_access() { # open|protected
  if [ "$1" = open ]; then
    echo "# Anyone can use this site." | put "$ACCESS"
  else
    printf 'auth_basic "ViDiT pre-production";\nauth_basic_user_file %s;\n' "$PASSWORDS" | put "$ACCESS"
  fi
}

remove_routes() {
  local next; next=$(mktemp)
  grep -vF "include $SNIPPET;" "$SITE" >"$next" && put "$SITE" <"$next" || return 1
  rm -f "$next"
  sudo -n rm -f "$SNIPPET" "$UPSTREAM"
}

# --- checks ----------------------------------------------------------------------------------------------

# Asks through nginx on this machine, so DNS and the network outside play no part.
ask() { # path, curl arguments...
  local path=$1; shift
  curl -sS --max-time 20 --resolve "$DOMAIN:443:127.0.0.1" -u "$REAIM_USER:$REAIM_PASSWORD" "$@" "https://$DOMAIN$path"
}

check_public() {
  local release=$1 page chunk wasm answer
  answer=$(ask "$BASE/api/health") || return 1
  [[ $answer == *'"database":"ok"'* ]] || { echo "API: $answer" >&2; return 1; }
  page=$(ask "$BASE/studio" -f) || { echo "the studio page did not load" >&2; return 1; }
  chunk=$(grep -oE "$BASE/_next/static/[^\"\\]+\.js" <<<"$page" | head -1)
  [ -n "$chunk" ] || { echo "the studio page names no scripts" >&2; return 1; }
  answer=$(ask "$chunk" -o /dev/null -w '%{http_code} %{content_type}' -H 'Accept-Encoding: gzip')
  [[ $answer == 200*javascript* ]] || { echo "$chunk: $answer" >&2; return 1; }
  wasm=$(cd "$ROOT/releases/$release/public" && ls vendor/libredwg/*/libredwg-web.wasm | head -1)
  answer=$(ask "$BASE/$wasm" -o /dev/null -w '%{http_code} %{content_type}' -H 'Accept-Encoding: gzip')
  [ "$answer" = "200 application/wasm" ] || { echo "$wasm: $answer" >&2; return 1; }
  answer=$(ask "$BASE/vendor/pdfjs/pdf.worker.min.mjs" -o /dev/null -w '%{http_code} %{content_type}' -H 'Accept-Encoding: gzip')
  [[ $answer == 200*javascript* ]] || { echo "PDF reader: $answer" >&2; return 1; }
}

# --- commands --------------------------------------------------------------------------------------------

setup() {
  local mode=${1:-}
  for tool in docker curl openssl flock gzip; do command -v "$tool" >/dev/null || die "$tool is not installed"; done
  docker compose version >/dev/null || die "docker compose is not installed"
  sudo -n nginx -t 2>/dev/null || die "nginx is not healthy, so nothing was changed. Run: sudo nginx -t"
  [ -f "$SITE" ] || die "$SITE does not exist"
  [ "$(df --output=avail -m /var | tail -1)" -gt 4000 ] || die "less than 4 GB of disk is free"

  say "Folders in $ROOT"
  [ -d "$ROOT" ] || { sudo -n mkdir -p "$ROOT"; sudo -n chown "$(id -u):$(id -g)" "$ROOT"; }
  mkdir -p "$ROOT"/{assets/_next/static,public,releases,state,backups/nginx,backups/db,incoming}
  chmod 700 "$ROOT/backups" "$ROOT/state"
  lock

  if [ ! -f "$ROOT/.env" ]; then
    say "New passwords in $ROOT/.env"
    (umask 077; printf 'DB_PASSWORD=%s\nREAIM_USER=reaim\nREAIM_PASSWORD=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 8)" >"$ROOT/.env")
  fi
  load_env

  say "Database"
  docker compose -f "$OPS/compose.db.yml" up -d --quiet-pull --wait --wait-timeout 150

  printf '%s:%s\n' "$REAIM_USER" "$(openssl passwd -apr1 "$REAIM_PASSWORD")" | put "$PASSWORDS"
  sudo -n chown root:www-data "$PASSWORDS"; sudo -n chmod 640 "$PASSWORDS"
  case $mode in
    --open) say "Access: open to anyone"; nginx_change write_access open ;;
    --protected) say "Access: password"; nginx_change write_access protected ;;
    *) [ -f "$ACCESS" ] || { say "Access: password"; nginx_change write_access protected; } ;;
  esac

  say "Ready. The address starts to answer with the first release."
}

compress() { # folder. Files that are already compressed stay as they are.
  find "$1" -type f -size +1k \( -name '*.js' -o -name '*.css' -o -name '*.wasm' -o -name '*.json' -o -name '*.svg' -o -name '*.mjs' -o -name '*.dxf' -o -name '*.dwg' -o -name '*.map' \) -print0 |
    while IFS= read -r -d '' file; do [ -f "$file.gz" ] || printf '%s\0' "$file"; done |
    nice -n 15 xargs -0 -r -n 8 -P 2 gzip -9 -k
}

backup_db() { # name
  local file="$ROOT/backups/db/$(date +%Y%m%d-%H%M%S)-$1.sql.gz"
  (umask 077; docker exec reaim-db pg_dump -U reaim -d reaim --clean --if-exists | gzip >"$file.part")
  gzip -t "$file.part" && [ "$(gzip -dc "$file.part" | wc -c)" -gt 200 ] || die "the database could not be backed up, so nothing was deployed"
  mv "$file.part" "$file"
  ls -1t "$ROOT"/backups/db/*.sql.gz | tail -n +15 | xargs -r rm -f
  echo "$file"
}

point_live() { ln -sfn "$ROOT/releases/$1" "$ROOT/live.next" && mv -T "$ROOT/live.next" "$ROOT/live"; }

go_live() { # slot. Returns 1 with the earlier release still live when the public address does not answer properly.
  local slot=$1 before; before=$(live_slot)
  point_live "$(release_in "$slot")"
  # In a subshell, because a refused nginx change ends the script that asked for it.
  if (nginx_change write_routes "$slot") && sleep 1 && check_public "$(release_in "$slot")"; then
    echo "$slot" >"$ROOT/state/live"
    return 0
  fi
  if [ -n "$before" ]; then
    point_live "$(release_in "$before")"
    nginx_change write_routes "$before"
  else
    rm -f "$ROOT/live"
    nginx_change remove_routes
  fi
  return 1
}

release() {
  local id=${1:?release id} dir=$ROOT/releases/$1
  load_env; lock
  [ -f "$dir/web/server.js" ] && [ -f "$dir/api/app/main.py" ] || die "release $id was not uploaded completely"
  local before slot; before=$(live_slot); slot=$(other "${before:-green}")

  say "Files for $id"
  mkdir -p "$dir/web/.next/cache"
  compress "$ROOT/public/$(cat "$dir/public-id")"
  ln -sfn "$ROOT/public/$(cat "$dir/public-id")" "$dir/public"
  # Pages opened before this release still ask for the scripts they were built with, so old ones stay for a month.
  local source; for source in "$dir" ${before:+"$ROOT/releases/$(release_in "$before")"}; do [ ! -d "$source/static" ] || cp -r "$source/static/." "$ROOT/assets/_next/static/"; done
  compress "$ROOT/assets/_next/static"

  local image; image=$(cat "$dir/api/requirements.txt" "$dir/ops/api.Dockerfile" | sha256sum | cut -c1-12)
  echo "$image" >"$dir/api-image"
  if ! docker image inspect "reaim-api:$image" >/dev/null 2>&1; then
    say "Python packages"
    docker build -q -t "reaim-api:$image" -f "$dir/ops/api.Dockerfile" "$dir/api" >/dev/null
  fi

  say "Database backup"
  docker compose -f "$dir/ops/compose.db.yml" up -d --quiet-pull --wait --wait-timeout 150
  backup_db "$id"

  say "Starting $id beside the live release (slot $slot)"
  [ -z "$(release_in "$slot")" ] || [ ! -d "$ROOT/releases/$(release_in "$slot")" ] || compose "$slot" down --timeout 5 >/dev/null 2>&1 || true
  local replaced; replaced=$(release_in "$slot")
  echo "$id" >"$ROOT/state/$slot"
  if ! compose "$slot" up -d --quiet-pull --wait --wait-timeout 150; then
    compose "$slot" logs --tail 60 >&2 || true
    compose "$slot" down --timeout 5 >/dev/null 2>&1 || true
    echo "$replaced" >"$ROOT/state/$slot"
    die "$id did not start. ${before:+$(release_in "$before") is still live.}"
  fi

  say "Switching https://$DOMAIN$BASE to $id"
  if ! go_live "$slot"; then
    compose "$slot" logs --tail 40 >&2 || true
    compose "$slot" down --timeout 5 >/dev/null 2>&1 || true
    echo "$replaced" >"$ROOT/state/$slot"
    die "$id did not answer at the public address. ${before:+$(release_in "$before") is live again.}"
  fi

  if [ -n "$before" ]; then
    sleep 5 # Requests that were already on their way finish first.
    compose "$before" stop --timeout 10 >/dev/null 2>&1 || true
  fi
  clean
  say "Live: $id at https://$DOMAIN$BASE"
}

clean() {
  local used old; used="$(release_in blue) $(release_in green)"
  for old in $(ls -1t "$ROOT/releases" | tail -n +$((KEEP + 1))); do [[ " $used " == *" $old "* ]] || rm -rf "${ROOT:?}/releases/$old"; done
  for old in $(ls -1 "$ROOT/public"); do grep -qsxF "$old" "$ROOT"/releases/*/public-id || rm -rf "${ROOT:?}/public/$old"; done
  find "$ROOT/assets/_next/static" -type f ! -name '*.gz' -mtime +30 -delete
  find "$ROOT/assets/_next/static" -type f -name '*.gz' -print0 | while IFS= read -r -d '' old; do [ -f "${old%.gz}" ] || rm -f "$old"; done
  for old in $(docker image ls reaim-api --format '{{.Tag}}'); do grep -qsxF "$old" "$ROOT"/releases/*/api-image || docker image rm "reaim-api:$old" >/dev/null 2>&1 || true; done
  rm -rf "$ROOT"/incoming/*
}

rollback() {
  load_env; lock
  local now slot; now=$(live_slot); slot=$(other "${now:-blue}")
  [ -n "$now" ] && [ -n "$(release_in "$slot")" ] && [ -d "$ROOT/releases/$(release_in "$slot")" ] || die "there is no earlier release to go back to"
  say "Going back from $(release_in "$now") to $(release_in "$slot")"
  cp -r "$ROOT/releases/$(release_in "$slot")/static/." "$ROOT/assets/_next/static/"
  compress "$ROOT/assets/_next/static"
  compose "$slot" up -d --quiet-pull --wait --wait-timeout 150 || die "the earlier release did not start. $(release_in "$now") is still live."
  go_live "$slot" || die "the earlier release did not answer. $(release_in "$now") is live again."
  sleep 5
  compose "$now" stop --timeout 10 >/dev/null 2>&1 || true
  say "Live: $(release_in "$slot"). The database was not changed; backups are in $ROOT/backups/db"
}

status() {
  load_env
  local live; live=$(live_slot)
  echo "address    https://$DOMAIN$BASE ($(grep -q auth_basic "$ACCESS" 2>/dev/null && echo password || echo open))"
  echo "live       $([ -n "$live" ] && release_in "$live" || echo nothing yet)${live:+ (slot $live)}"
  echo "previous   $([ -n "$live" ] && release_in "$(other "$live")" || true)"
  [ -z "$live" ] || { check_public "$(release_in "$live")" && echo "health     ok" || echo "health     FAILING"; }
  local running; running=$(docker ps -q --filter name=^reaim-)
  [ -z "$running" ] || docker stats --no-stream --format 'container  {{.Name}}  {{.MemUsage}}  cpu {{.CPUPerc}}' $running
  echo "disk       $(du -sh "$ROOT" 2>/dev/null | cut -f1)"
  ls -1t "$ROOT"/backups/db/*.sql.gz 2>/dev/null | head -3 | sed 's/^/backup     /'
}

access() {
  load_env
  if grep -q auth_basic "$ACCESS" 2>/dev/null; then echo "user $REAIM_USER"; echo "password $REAIM_PASSWORD"; else echo "The site is open to anyone."; fi
}

logs() { load_env; local live; live=$(live_slot); [ -n "$live" ] || die "nothing is running"; compose "$live" logs --tail "${1:-120}"; }

detach() {
  load_env; lock
  nginx_change remove_routes
  for slot in blue green; do [ -z "$(release_in "$slot")" ] || compose "$slot" down --timeout 10 || true; done
  rm -f "$ROOT/state/live" "$ROOT/live"
  docker compose -f "$OPS/compose.db.yml" stop
  say "$BASE is off. The database volume and $ROOT were kept."
}

command=${1:-}; shift || true
case $command in
  setup | release | rollback | status | access | logs | detach) "$command" "$@" ;;
  *) sed -n '2,10p' "${BASH_SOURCE[0]}"; exit 1 ;;
esac
