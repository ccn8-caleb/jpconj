#!/usr/bin/env bash
# Generates Katachi's voice packs: every answer the drill can ask, in each voice.
#
#   tools/voicebank/run_batch.sh
#
# Steps: export every question with the app's engine, build the clip list (checking
# readings), then generate one voice at a time: each TTS engine is started, used and
# stopped before the next starts, so they never run together. MP3/Opus encoding overlaps
# with synthesis inside gen_clips.py. Re-running resumes: finished clips are skipped.
# A thermal guard pauses the batch while the GPU is too hot.
#
# Settings (environment variables):
#   VOICEBANK_WORK     work folder, outside the repository   (default ~/katachi-voicebank)
#                      -> questions.jsonl, answers.tsv, answers_map.tsv, misreads.tsv,
#                         audio/<voice>/<clip id>.ogg, logs/
#   SBV2_DIR           Style-Bert-VITS2 checkout               (default ~/sbv2)
#   SBV2_PYTHON        its Python                              (default $SBV2_DIR/venv/bin/python)
#   VOICEVOX_DIR       VOICEVOX engine folder (has ./run)       (default ~/voicevox/engine)
#   NODE               Node.js 22 or later                     (default: node on PATH)
#   ENCODE_WORKERS     parallel encoders                       (default 3)
#   THERMAL_PAUSE_C    pause at this GPU temperature            (default 90; 0 = no guard)
#   THERMAL_RESUME_C   resume after 2 min at or below this      (default 75)
#
# Stop: kill -- -<pgid> (logged at start). Log: $VOICEBANK_WORK/logs/run_batch.log
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
WORK="${VOICEBANK_WORK:-$HOME/katachi-voicebank}"
SBV2_DIR="${SBV2_DIR:-$HOME/sbv2}"
PY="${SBV2_PYTHON:-$SBV2_DIR/venv/bin/python}"
VOICEVOX_DIR="${VOICEVOX_DIR:-$HOME/voicevox/engine}"
NODE="${NODE:-node}"
ENCODERS="${ENCODE_WORKERS:-3}"
PAUSE_C="${THERMAL_PAUSE_C:-90}"
RESUME_C="${THERMAL_RESUME_C:-75}"

# Run in a process group of our own, so the thermal guard and `kill -- -<pgid>` reach
# the generator, ffmpeg and the engine, and nothing else.
if [[ "$(ps -o pgid= $$ | tr -d ' ')" != "$$" ]]; then
  exec setsid "$0" "$@"
fi

case "$(realpath -m "$WORK")/" in
  "$REPO"/*) echo "run_batch: VOICEBANK_WORK ($WORK) is inside the repository; generated audio stays out of git" >&2
             exit 1 ;;
esac
mkdir -p "$WORK/logs" "$WORK/audio"
LOG="$WORK/logs/run_batch.log"
log() { echo "$(date '+%F %T') $*" | tee -a "$LOG" >&2; }
die() { log "run_batch: $*"; exit 1; }
port_busy() { ss -ltn "sport = :$1" | grep -q LISTEN; }
[[ -x "$PY" ]] || die "no Python at $PY (set SBV2_PYTHON or SBV2_DIR)"
[[ -x "$VOICEVOX_DIR/run" ]] || die "no VOICEVOX engine at $VOICEVOX_DIR (set VOICEVOX_DIR)"
grep -q '"127.0.0.1", port' "$SBV2_DIR/style_bert_vits2/nlp/japanese/pyopenjtalk_worker/worker_server.py" \
  || die "Style-Bert-VITS2 isn't patched to keep its worker on localhost: cd $SBV2_DIR && git apply $HERE/sbv2/localhost-worker.patch"
"$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' 2>/dev/null \
  || die "Node.js 22 or later is needed (set NODE)"
for p in 50021 5000; do
  port_busy $p && die "port $p is in use (an engine is running); stop it first: this script starts and stops engines itself"
done

ENGINE_PID=""
stop_engine() {
  if [[ -n "$ENGINE_PID" ]] && kill -0 "$ENGINE_PID" 2>/dev/null; then
    log "stopping engine pid $ENGINE_PID"
    kill "$ENGINE_PID"
    for _ in $(seq 60); do kill -0 "$ENGINE_PID" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$ENGINE_PID" 2>/dev/null && { log "engine did not stop, sending KILL"; kill -9 "$ENGINE_PID"; }
  fi
  ENGINE_PID=""
}
trap 'stop_engine' EXIT
trap 'log "interrupted"; exit 130' INT TERM

wait_ready() {  # url
  for _ in $(seq 300); do
    curl -sf -o /dev/null "$1" && return 0
    kill -0 "$ENGINE_PID" 2>/dev/null || { log "engine exited during startup"; return 1; }
    sleep 1
  done
  log "engine not ready after 300 s"; return 1
}

log "=== batch start: work $WORK, process group $$ (stop with: kill -- -$$)"

# ---- 1. Clip list, from the app's own engine
"$NODE" "$HERE/export_answers.mjs" > "$WORK/questions.jsonl.tmp"
mv "$WORK/questions.jsonl.tmp" "$WORK/questions.jsonl"
"$PY" -I "$HERE/build_answers.py" "$WORK/questions.jsonl" 2>&1 | tee -a "$LOG" >&2
TSV="$WORK/answers.tsv"

# ---- 2. Thermal guard (its own session, so pausing this group doesn't pause it)
if (( PAUSE_C > 0 )); then
  THERMAL_LOG="$WORK/logs/thermal.log" setsid "$HERE/thermal_guard.sh" "$$" "$PAUSE_C" "$RESUME_C" \
    < /dev/null > /dev/null 2>&1 &
  log "thermal guard on (pause at ${PAUSE_C}C, resume at ${RESUME_C}C): $WORK/logs/thermal.log"
fi

# ---- 3. VOICEVOX: 春日部つむぎ (speaker 8), with reading/accent overrides
log "starting VOICEVOX"
( cd "$VOICEVOX_DIR" && exec ./run --host 127.0.0.1 --port 50021 --use_gpu \
    --cors_policy_mode localapps --output_log_utf8 ) >> "$WORK/logs/voicevox.log" 2>&1 &
ENGINE_PID=$!
wait_ready http://127.0.0.1:50021/version
log "VOICEVOX ready (pid $ENGINE_PID); generating tsumugi"
rc1=0
"$PY" "$HERE/gen_clips.py" "$TSV" --out "$WORK/audio" --engine voicevox --voices 8::tsumugi \
    --overrides "$HERE/overrides.tsv" --encode-workers "$ENCODERS" || rc1=$?
stop_engine
log "tsumugi done (exit $rc1)"

# ---- 4. Style-Bert-VITS2: 小春音アミ, ノーマル style
log "starting Style-Bert-VITS2"
( cd "$SBV2_DIR" && exec "$PY" "$HERE/sbv2/serve_local.py" server_fastapi.py ) \
    >> "$WORK/logs/sbv2.log" 2>&1 &
ENGINE_PID=$!
wait_ready http://127.0.0.1:5000/openapi.json
log "Style-Bert-VITS2 ready (pid $ENGINE_PID); generating ami"
rc2=0
"$PY" "$HERE/gen_clips.py" "$TSV" --out "$WORK/audio" --engine sbv2 \
    --voices "koharune-ami:ノーマル:ami" --encode-workers "$ENCODERS" || rc2=$?
stop_engine
log "ami done (exit $rc2)"

log "=== batch end: tsumugi exit $rc1, ami exit $rc2"
exit $(( rc1 || rc2 ))
