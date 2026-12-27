#!/bin/sh
# Restaura un respaldo. La llave PRIVADA de age entra por stdin y nunca toca el disco.
#
#   restore latest < llave.txt                  simulacro: comprueba que el respaldo sirve
#   restore ksared-2027-01-01_030000 < llave.txt
#   restore --apply latest < llave.txt          reemplaza la base y las fotos actuales
. /opt/backup/common.sh

UPLOADS_DIR=${UPLOADS_DIR:-/data/uploads}

apply=
if [ "${1:-}" = --apply ]; then
  apply=1
  shift
fi
[ $# -eq 1 ] || { echo 'Uso: restore [--apply] <nombre|latest> < llave.txt' >&2; exit 2; }
require_destination

name=$1
if [ "$name" = latest ]; then
  name=$(list_backups | tail -n 1) || die 'No se pudo consultar el destino.'
  [ -n "$name" ] || die 'No hay respaldos completos en el destino.'
fi

key=$(cat)
case $key in
  *AGE-SECRET-KEY-*) ;;
  *) die 'Pasa la llave privada de age por stdin: restore latest < llave.txt' ;;
esac

current_db=$PGDATABASE
stamp=$(date +%Y%m%d%H%M%S)
restored_db="${current_db}_restore_$stamp"
staging=$(mktemp -d)

sql() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
decrypt() { printf '%s\n' "$key" | age -d -i - "$staging/$1"; }
active_connections() {
  sql -d postgres -v db="$current_db" <<'SQL'
SELECT count(*) FROM pg_stat_activity WHERE datname = :'db';
SQL
}

trap 'rm -rf "$staging"; dropdb --if-exists --maintenance-db=postgres "$restored_db" 2>/dev/null || true' EXIT

if [ -n "$apply" ] && [ "$(active_connections)" != 0 ]; then
  die "Hay conexiones abiertas a $current_db. Detén antes los servicios que la usan (backend)."
fi

log "Descargando $name"
rclone copy "$BACKUP_DESTINATION/$name" "$staging"
(cd "$staging" && sha256sum -c SHA256SUMS)

# Siempre se restaura en una base nueva: si el respaldo está dañado, la actual ni se entera.
log "Restaurando la base en $restored_db"
createdb --maintenance-db=postgres "$restored_db"
decrypt db.dump.age | pg_restore --no-owner --exit-on-error -d "$restored_db"
sql -d "$restored_db" -c 'SELECT
  (SELECT count(*) FROM "Property") || $$ propiedades, $$ ||
  (SELECT count(*) FROM "Tenant") || $$ inquilinos, $$ ||
  (SELECT count(*) FROM "Contract") || $$ contratos, $$ ||
  (SELECT count(*) FROM "RentPayment") || $$ pagos$$'

if [ -z "$apply" ]; then
  echo "$(decrypt uploads.tar.gz.age | tar -tz | grep -vc '/$' || true) archivos en uploads/"
  # `grep` sin coincidencias no es un error, pero un archivo ilegible sí.
  decrypt uploads.tar.gz.age | tar -tz > /dev/null
  log "Simulacro correcto: $name se puede restaurar. No se cambió nada."
  exit 0
fi

log 'Restaurando uploads/'
decrypt uploads.tar.gz.age | tar -xz -C "$UPLOADS_DIR"

# El intercambio es atómico y conserva la base anterior por si hay que volver.
previous_db="${current_db}_antes_$stamp"
sql -d postgres -v current="$current_db" -v previous="$previous_db" -v restored="$restored_db" <<'SQL'
BEGIN;
ALTER DATABASE :"current" RENAME TO :"previous";
ALTER DATABASE :"restored" RENAME TO :"current";
COMMIT;
SQL
log "Listo: $current_db viene de $name. La base anterior quedó como $previous_db."
