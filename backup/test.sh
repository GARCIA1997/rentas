#!/usr/bin/env bash
# Prueba de punta a punta con docker-compose.prod.yml: respalda, simula y restaura de verdad.
# Usa un proyecto de Compose desechable; no correr en el VPS (los contenedores se llaman igual).
#
#   COMPOSE_PROJECT_NAME=ksared_backup_test docker compose -f docker-compose.prod.yml \
#     --env-file .env.example build backup restore
#   backup/test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=ksared_backup_test
work=$(mktemp -d)
compose() { docker compose -f docker-compose.prod.yml --env-file "$work/env" "$@"; }
sql() { compose exec -T postgres psql -X -q -A -t -v ON_ERROR_STOP=1 -U rentas -d rentas_db "$@"; }
in_backup() { compose run --rm -T backup "$@" < /dev/null; }
in_uploads() { compose run --rm -T --entrypoint sh restore -c "$1" < /dev/null; }
check() { if [ "$2" = "$3" ]; then echo "✓ $1"; else echo "✗ $1: se esperaba '$3' y salió '$2'"; exit 1; fi; }
must_fail() {
  local label=$1; shift
  if "$@" > "$work/out" 2>&1; then echo "✗ $label: debió fallar"; cat "$work/out"; exit 1; fi
  echo "✓ $label"
}
trap 'compose --profile backup --profile restore down -v --remove-orphans > /dev/null 2>&1; rm -rf "$work"' EXIT

for key in key other-key; do
  docker run --rm --entrypoint age-keygen ksared_backup_test-backup > "$work/$key.txt" 2> /dev/null
done
cat > "$work/env" <<ENV
DB_USER=rentas
DB_PASSWORD=solo_pruebas
DB_NAME=rentas_db
BACKUP_AGE_RECIPIENT=$(sed -n 's/^# public key: //p' "$work/key.txt")
BACKUP_DESTINATION=/config/rclone/destino
BACKUP_KEEP=2
ENV

compose up -d --wait postgres
cat backend/prisma/migrations/*/migration.sql | sql > /dev/null
sql -c "INSERT INTO \"Tenant\" (id, \"fullName\", phone, \"updatedAt\") VALUES ('t1', 'Muñoz Peña', '3120000000', now())"
in_uploads 'mkdir -p /data/uploads/tenants/t1 && echo foto-original > "/data/uploads/tenants/t1/ine frente.jpg"'

check 'sin respaldos, la lista sale vacía' "$(in_backup backup list)" ''
in_backup backup run-if-due
first=$(in_backup backup list)
check 'el primer respaldo queda completo' "$(wc -l <<< "$first")" 1
in_backup backup run-if-due
check 'no se repite dentro del mismo mes' "$(in_backup backup list)" "$first"

in_uploads "cd /config/rclone/destino/$first && ! grep -aq 'PGDMP' db.dump.age && head -c 21 db.dump.age | grep -q age-encryption.org && head -c 21 uploads.tar.gz.age | grep -q age-encryption.org"
echo '✓ los archivos del destino están cifrados'

compose run --rm -T restore latest < "$work/key.txt" | tee "$work/drill"
grep -q '1 inquilinos' "$work/drill" && grep -q '^1 archivos' "$work/drill"
echo '✓ el simulacro lee la base y las fotos'
must_fail 'otra llave no puede abrirlo' compose run --rm -T restore latest < "$work/other-key.txt"
check 'ni el simulacro ni el fallo dejan bases sueltas' "$(sql -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'rentas_db_%'")" 0

sql -c "UPDATE \"Tenant\" SET \"fullName\" = 'Dañado'"
in_uploads 'echo dañada > "/data/uploads/tenants/t1/ine frente.jpg"'
compose exec -T postgres psql -U rentas -d rentas_db -c 'SELECT pg_sleep(20)' > /dev/null & sleeper=$!
sleep 2
must_fail 'no reemplaza una base en uso' compose run --rm -T restore --apply latest < "$work/key.txt"
sql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE '%pg_sleep%' AND pid <> pg_backend_pid()" > /dev/null
wait "$sleeper" || true
compose run --rm -T restore --apply latest < "$work/key.txt"
check 'la base vuelve a como estaba' "$(sql -c 'SELECT "fullName" FROM "Tenant"')" 'Muñoz Peña'
check 'la foto vuelve a como estaba' "$(in_uploads 'cat "/data/uploads/tenants/t1/ine frente.jpg"')" foto-original
check 'se conserva la base anterior' "$(sql -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'rentas_db_antes_%'")" 1

in_uploads "cd /config/rclone/destino && mv $first ksared-2020-01-01_030000 && mkdir ajeno ksared-2020-02-01_030000 && echo x > ajeno/SHA256SUMS"
in_backup backup run-if-due
check 'con el mes pendiente, vuelve a respaldar' "$(in_backup backup list | wc -l)" 2
in_backup backup now
check 'conserva sólo BACKUP_KEEP' "$(in_backup backup list | grep -c 2020 || true)" 0
check 'no borra carpetas ajenas' "$(in_uploads 'ls /config/rclone/destino | grep -c ajeno')" 1

compose exec -T postgres psql -q -U rentas -d postgres -c 'ALTER DATABASE rentas_db RENAME TO otra'
must_fail 'si pg_dump falla, el respaldo falla' in_backup backup now
check 'un respaldo fallido no deja rastro' "$(in_backup backup list | wc -l)" 2
echo 'Todo correcto.'
