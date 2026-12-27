# Compartido por backup.sh y restore.sh. Se escribe para el `sh` de Alpine (busybox).
set -eu
set -o pipefail
umask 077

log() { echo "$(date '+%F %T') $*"; }
die() { log "ERROR: $*" >&2; exit 1; }

require_destination() {
  [ -n "${BACKUP_DESTINATION:-}" ] || die 'Falta BACKUP_DESTINATION (por ejemplo, copias:ksared-respaldos).'
}

# Nombres de los respaldos completos, del más viejo al más nuevo. SHA256SUMS se sube al
# final, así que una carpeta sin él es una subida a medias y no cuenta.
list_backups() {
  _status=0
  _files=$(rclone lsf -R --files-only --include '/ksared-*/SHA256SUMS' "$BACKUP_DESTINATION") || _status=$?
  # 3 = la carpeta todavía no existe: es el primer respaldo, no un error.
  case $_status in
    0) ;;
    3) return 0 ;;
    *) return "$_status" ;;
  esac
  printf '%s\n' "$_files" | sed -n 's|^\(ksared-[0-9_-]*\)/SHA256SUMS$|\1|p' | sort
}
