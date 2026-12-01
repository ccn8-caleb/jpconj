#!/usr/bin/env bash
# Pauses the voice batch if the GPU gets too hot, and resumes it once it has cooled.
#
#   scripts/thermal_guard.sh <batch process-group id> [pause_at_C] [resume_at_C]
#
# Every 10 s: at >= PAUSE_AT C the whole process group (batch script, generator,
# ffmpeg, TTS engine) gets SIGSTOP; once the GPU has stayed <= RESUME_AT C for
# 2 minutes it gets SIGCONT. If the temperature can't be read 3 times in a row the
# batch is paused too (fail safe). Exits when the batch group is gone, resuming it
# first if it was paused. Events go to logs/thermal.log (one line each, prefixed
# EVENT); a temperature sample is logged every 5 minutes.
# Log file: $THERMAL_LOG (default ~/katachi-voicebank/logs/thermal.log). run_batch.sh
# starts it; run it by hand only for a batch started some other way.
set -u
PGID="${1:?usage: thermal_guard.sh PGID [pause_at] [resume_at]}"
PAUSE_AT="${2:-90}"
RESUME_AT="${3:-75}"
LOG="${THERMAL_LOG:-$HOME/katachi-voicebank/logs/thermal.log}"
mkdir -p "$(dirname "$LOG")"
COOL_NEEDED=12   # consecutive cool readings (x 10 s) before resuming
paused=0; cool=0; readfail=0; n=0; max=0

log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
alive() { pgrep -g "$PGID" >/dev/null 2>&1; }
pause() { kill -STOP -- "-$PGID" 2>/dev/null && paused=1 && log "EVENT PAUSED batch (group $PGID): $1"; }
resume() { kill -CONT -- "-$PGID" 2>/dev/null; paused=0; cool=0; log "EVENT RESUMED batch (group $PGID): $1"; }

log "EVENT guard started for group $PGID (pause >= ${PAUSE_AT}C, resume after 2 min <= ${RESUME_AT}C)"
while alive; do
  t=$(nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -dc '0-9')
  if [[ -z "$t" ]]; then
    readfail=$((readfail + 1))
    log "could not read GPU temperature ($readfail)"
    if (( readfail >= 3 && paused == 0 )); then pause "GPU temperature unreadable 3 times"; fi
  else
    readfail=0
    (( t > max )) && max=$t
    if (( paused == 0 && t >= PAUSE_AT )); then
      pause "GPU ${t}C >= ${PAUSE_AT}C"
    elif (( paused == 1 )); then
      if (( t <= RESUME_AT )); then cool=$((cool + 1)); else cool=0; fi
      if (( cool >= COOL_NEEDED )); then resume "GPU ${t}C, cool for 2 min"; fi
    fi
  fi
  (( n % 30 == 0 )) && log "sample ${t:-?}C (max so far ${max}C, paused=$paused)"
  n=$((n + 1))
  sleep 10
done
(( paused == 1 )) && kill -CONT -- "-$PGID" 2>/dev/null
log "EVENT guard exiting: batch group $PGID finished (max ${max}C)"
