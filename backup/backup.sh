#!/bin/sh
# Respaldo cifrado de la base y de uploads/ hacia un destino externo.
#
#   backup schedule   queda corriendo y respalda una vez por periodo (es el CMD del contenedor)
#   backup now        respalda en este momento
#   backup list       lista los respaldos completos que hay en el destino
. /opt/backup/common.sh

UPLOADS_DIR=${UPLOADS_DIR:-/data/uploads}
FREQUENCY=${BACKUP_FREQUENCY:-monthly}
KEEP=${BACKUP_KEEP:-12}
CHECK_EVERY_SECONDS=3600
# Las 3 am: el periodo nuevo empieza a contar a esa hora, no a medianoche.
START_OFFSET_SECONDS=10800

check_config() {
  require_destination
  case ${BACKUP_AGE_RECIPIENT:-} in
    age1*) ;;
    *) die 'BACKUP_AGE_RECIPIENT debe ser la llave PÚBLICA de age (empieza con age1).' ;;
  esac
  case $FREQUENCY in
    monthly | weekly | daily) ;;
    *) die "BACKUP_FREQUENCY debe ser monthly, weekly o daily, no '$FREQUENCY'." ;;
  esac
  case $KEEP in
    '' | *[!0-9]*) die "BACKUP_KEEP debe ser un número entero, no '$KEEP'." ;;
  esac
}

# Aviso opcional a un monitor externo, que alerta también si el VPS o el contenedor mueren.
ping_monitor() {
  [ -n "${BACKUP_PING_URL:-}" ] || return 0
  wget -q -T 15 -O /dev/null "$BACKUP_PING_URL$1" || log 'No se pudo avisar al monitor externo.'
}

# Primer día del periodo en curso (AAAA-MM-DD).
period_start() {
  _now=$(($(date +%s) - START_OFFSET_SECONDS))
  case $FREQUENCY in
    monthly) date -d "@$_now" +%Y-%m-01 ;;
    weekly) date -d "@$((_now - ($(date -d "@$_now" +%u) - 1) * 86400))" +%F ;;
    daily) date -d "@$_now" +%F ;;
  esac
}

# El destino es la única fuente de verdad: si el VPS estuvo apagado el día primero o la
# subida falló, el respaldo sigue pendiente y se reintenta cada hora.
is_due() {
  _latest=$(list_backups | tail -n 1) || die 'No se pudo consultar el destino.'
  _latest_date=$(printf '%s' "${_latest#ksared-}" | cut -c1-10)
  [ "$(printf '%s\n%s\n' "$_latest_date" "$(period_start)" | sort | head -n 1)" != "$(period_start)" ]
}

prune() {
  [ "$KEEP" -gt 0 ] || return 0
  list_backups | sort -r | tail -n "+$((KEEP + 1))" | while read -r _old; do
    log "Borrando respaldo antiguo: $_old"
    rclone purge "$BACKUP_DESTINATION/$_old" < /dev/null
  done
}

run_backup() {
  name="ksared-$(date +%F_%H%M%S)"
  staging=$(mktemp -d)
  uploading=
  trap 'status=$?
    rm -rf "$staging"
    if [ "$status" -ne 0 ]; then
      if [ -n "$uploading" ]; then rclone purge "$BACKUP_DESTINATION/$name" 2>/dev/null || true; fi
      log "ERROR: el respaldo $name falló." >&2
      ping_monitor /fail
    fi' EXIT

  log "Respaldando $name"
  # Todo se cifra al vuelo: nunca se escribe una copia legible a disco. La base va primero
  # para que las fotos que menciona ya existan cuando se empaque uploads/.
  pg_dump --format=custom --no-owner | age -r "$BACKUP_AGE_RECIPIENT" -o "$staging/db.dump.age"
  tar -cz -C "$UPLOADS_DIR" . | age -r "$BACKUP_AGE_RECIPIENT" -o "$staging/uploads.tar.gz.age"
  (cd "$staging" && sha256sum db.dump.age uploads.tar.gz.age > SHA256SUMS)

  uploading=1
  rclone copy --exclude SHA256SUMS "$staging" "$BACKUP_DESTINATION/$name"
  rclone copy "$staging/SHA256SUMS" "$BACKUP_DESTINATION/$name"
  uploading=

  log "Respaldo completo: $name ($(du -sh "$staging" | cut -f1))"
  # Con el respaldo ya a salvo, no poder borrar los viejos no lo convierte en fallido.
  prune || log 'No se pudieron borrar los respaldos antiguos.'
  ping_monitor ''
}

case ${1:-} in
  now)
    check_config
    run_backup
    ;;
  list)
    require_destination
    list_backups
    ;;
  schedule)
    check_config
    log "Respaldo programado: $FREQUENCY, se conservan $KEEP."
    while :; do
      # En un proceso aparte: un fallo termina ese intento, no el programador.
      "$0" run-if-due || log 'Se reintenta en una hora.'
      sleep "$CHECK_EVERY_SECONDS"
    done
    ;;
  run-if-due)
    check_config
    if is_due; then run_backup; fi
    ;;
  *)
    echo 'Uso: backup schedule | now | list' >&2
    exit 2
    ;;
esac
