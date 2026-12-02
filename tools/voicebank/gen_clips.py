#!/usr/bin/env python3
"""Generate Katachi voice clips via a local Style-Bert-VITS2 or VOICEVOX server.

Synthesis is sequential (one request at a time); MP3 encoding runs in a small
thread pool (--encode-workers) so it overlaps with synthesis.

Resumable: an output that already exists is skipped. Each clip is written to a
.tmp file and renamed into place, so an interrupted run never leaves a
half-written clip that would later be skipped as "done".

Usually run by run_batch.sh, which starts and stops the engines. Safe to run detached.
Progress goes to --log (default <out>/../logs/gen_clips.log); per-clip timings go to
--timings (CSV, appended, default <out>/../logs/timings.csv).

Input: TSV with header containing at least `id` and `text` columns.
Output: <out>/<voice>/<id>.ogg (Opus 16 kb/s, mono; --format mp3 for 48 kb/s MP3),
        loudnorm I=-18 TP=-1.5 LRA=11,
         leading/trailing silence trimmed then 0.08 s pad before / 0.18 s after).
"""
import argparse
import csv
import json
import logging
import os
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LOUDNORM = "I=-18:TP=-1.5:LRA=11"
PRE_PAD_MS = 80
POST_PAD_S = 0.18
# Trim SBV2's own leading/trailing silence so the pads above are exact.
TRIM = ("silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,"
        "areverse,"
        "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,"
        "areverse")


def find_ffmpeg(explicit):
    if explicit:
        return explicit
    from shutil import which
    if which("ffmpeg"):
        return "ffmpeg"
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found (install it or `pip install imageio-ffmpeg`)")


def _post_json(url, body=None, timeout=60):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def synth_voicevox(server, text, speaker, override, timeout):
    """VOICEVOX: audio_query (+ optional AquesTalk-kana override of reading/accent) -> synthesis."""
    q = urllib.parse.urlencode
    query = json.loads(_post_json(f"{server}/audio_query?{q({'text': text, 'speaker': speaker})}", timeout=timeout))
    if override:
        aps = json.loads(_post_json(
            f"{server}/accent_phrases?{q({'text': override, 'speaker': speaker, 'is_kana': 'true'})}",
            timeout=timeout))
        query["accent_phrases"] = aps
    return _post_json(f"{server}/synthesis?{q({'speaker': speaker})}", query, timeout=timeout)


def load_overrides(path):
    """TSV with header `text<TAB>aquestalk` (e.g. 書かれる<TAB>カカレ'ル). Lines starting # are ignored."""
    if not path:
        return {}
    out = {}
    with open(path, encoding="utf-8", newline="") as f:
        for r in csv.DictReader((l for l in f if not l.startswith("#")), delimiter="\t"):
            if r.get("text") and r.get("aquestalk"):
                out[r["text"].strip()] = r["aquestalk"].strip()
    return out


def synth(server, text, voice, style, timeout):
    q = urllib.parse.urlencode({
        "text": text, "model_name": voice, "style": style,
        "language": "JP", "auto_split": "false",
    })
    req = urllib.request.Request(f"{server}/voice?{q}", method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        if r.status != 200:
            raise RuntimeError(f"HTTP {r.status}")
        return r.read()


def measure_loudness(ffmpeg, wav_bytes, loops=0):
    """Run loudnorm in analysis mode. With loops>0 the trimmed clip is repeated,
    for clips shorter than the 400 ms EBU R128 block (else measured_I = -inf)."""
    if loops:
        n = loops + 1
        fc = (f"[0:a]{TRIM},asplit={n}" + "".join(f"[s{i}]" for i in range(n)) + ";"
              + "".join(f"[s{i}]" for i in range(n))
              + f"concat=n={n}:v=0:a=1,loudnorm={LOUDNORM}:print_format=json")
        af = ["-filter_complex", fc]
    else:
        af = ["-af", f"{TRIM},loudnorm={LOUDNORM}:print_format=json"]
    p = subprocess.run([ffmpeg, "-hide_banner", "-nostats", "-i", "pipe:0", *af, "-f", "null", "-"],
                       input=wav_bytes, capture_output=True, check=True)
    err = p.stderr.decode("utf-8", "replace")
    return json.loads(err[err.rindex("{"):err.rindex("}") + 1])


# Output formats: extension and ffmpeg codec arguments.
# opus: 16 kb/s VBR, speech-tuned (chosen from the compression ladder, ~2 KiB/clip).
# mp3: the original 48 kb/s CBR, kept for a fallback set (e.g. browsers without Ogg Opus).
FORMATS = {
    "opus": ("ogg", ["-c:a", "libopus", "-b:a", "16k", "-application", "voip", "-f", "ogg"]),
    "mp3": ("mp3", ["-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3"]),
}


def encode(ffmpeg, wav_bytes, dst_tmp, fmt="opus"):
    # Pass 1: measure loudness of the trimmed clip.
    m = measure_loudness(ffmpeg, wav_bytes)
    if "inf" in m["input_i"]:  # too short to measure: measure it repeated instead
        m = measure_loudness(ffmpeg, wav_bytes, loops=7)
    ln2 = (f"loudnorm={LOUDNORM}:linear=true"
           f":measured_I={m['input_i']}:measured_TP={m['input_tp']}"
           f":measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}"
           f":offset={m['target_offset']}")
    # Pass 2: trim, normalise, resample to 24 kHz mono, pad, encode.
    af = (f"{TRIM},{ln2},aresample=24000,"
          f"adelay={PRE_PAD_MS}:all=1,apad=pad_dur={POST_PAD_S}")
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", "pipe:0",
         "-af", af, "-ac", "1", "-ar", "24000", "-map_metadata", "-1",
         *FORMATS[fmt][1], str(dst_tmp)],
        input=wav_bytes, check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tsv")
    ap.add_argument("--out", default="audio")
    ap.add_argument("--voices", required=True,
                    help="comma-separated; sbv2: model[:style[:dirname]], voicevox: speaker_id::dirname")
    ap.add_argument("--style", default="Neutral")
    ap.add_argument("--engine", choices=["sbv2", "voicevox"], default="sbv2",
                    help="voicevox: voice spec is speaker_id[::dirname], e.g. 8::tsumugi")
    ap.add_argument("--server", default=None,
                    help="default http://127.0.0.1:5000 (sbv2) / http://127.0.0.1:50021 (voicevox)")
    ap.add_argument("--overrides", default=None,
                    help="VOICEVOX only: TSV text<TAB>aquestalk to force reading/accent")
    ap.add_argument("--log", default=None)
    ap.add_argument("--timings", default=None)
    ap.add_argument("--ffmpeg", default=None)
    ap.add_argument("--timeout", type=float, default=120)
    ap.add_argument("--retries", type=int, default=2)
    ap.add_argument("--no-warmup", action="store_true")
    ap.add_argument("--format", choices=sorted(FORMATS), default="opus",
                    help="opus (default, 16 kb/s .ogg) or mp3 (48 kb/s)")
    ap.add_argument("--encode-workers", type=int, default=3,
                    help="parallel ffmpeg encoders (synthesis itself is always sequential)")
    args = ap.parse_args()

    logs = Path(args.out).resolve().parent / "logs"
    args.log = args.log or str(logs / "gen_clips.log")
    args.timings = args.timings or str(logs / "timings.csv")
    Path(args.log).parent.mkdir(parents=True, exist_ok=True)
    Path(args.timings).parent.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s",
        handlers=[logging.FileHandler(args.log, encoding="utf-8"),
                  logging.StreamHandler(sys.stdout)])
    log = logging.getLogger("gen")
    ffmpeg = find_ffmpeg(args.ffmpeg)
    # Each voice spec is "model[:style[:dirname]]"; style defaults to --style,
    # dirname to the model name. Output goes to <out>/<dirname>/<id>.<ext>.
    specs = {}
    for spec in (s.strip() for s in args.voices.split(",") if s.strip()):
        parts = spec.split(":")
        model = parts[0]
        style = parts[1] if len(parts) > 1 and parts[1] else args.style
        dirname = parts[2] if len(parts) > 2 else model
        specs[dirname] = (model, style)
    voices = list(specs)
    if args.server is None:
        args.server = "http://127.0.0.1:50021" if args.engine == "voicevox" else "http://127.0.0.1:5000"
    overrides = load_overrides(args.overrides)
    if overrides and args.engine != "voicevox":
        sys.exit("--overrides is only supported with --engine voicevox")

    def do_synth(text, v):
        model, style = specs[v]
        if args.engine == "voicevox":
            return synth_voicevox(args.server, text, int(model), overrides.get(text), args.timeout)
        return synth(args.server, text, model, style, args.timeout)

    with open(args.tsv, encoding="utf-8", newline="") as f:
        rows = [r for r in csv.DictReader(f, delimiter="\t") if r.get("id") and r.get("text")]
    jobs = [(r, v) for v in voices for r in rows]  # voice-major: friendlier to model caching
    ext = FORMATS[args.format][0]
    todo = [(r, v) for r, v in jobs if not (Path(args.out) / v / f"{r['id']}.{ext}").exists()]
    log.info("start: %d rows x %d voices = %d clips, %d already done, %d to do",
             len(rows), len(voices), len(jobs), len(jobs) - len(todo), len(todo))
    if not todo:
        return

    if not args.no_warmup:
        for v in sorted({v for _, v in todo}):
            t = time.perf_counter()
            do_synth("テスト", v)
            log.info("warmup %s %.2fs", v, time.perf_counter() - t)

    new_timings = not Path(args.timings).exists()
    tf = open(args.timings, "a", encoding="utf-8", newline="")
    tw = csv.writer(tf)
    if new_timings:
        tw.writerow(["id", "voice", "text", "synth_s", "encode_s", "total_s", "bytes"])

    # Synthesis runs strictly one clip at a time in this thread (one request to
    # the engine at a time). Encoding (ffmpeg, CPU) is handed to a small pool so
    # it overlaps with the next synthesis. The pending-encode count is capped so
    # WAVs can't pile up in memory if encoding falls behind.
    lock = threading.Lock()
    stats = {"done": 0, "failed": 0, "encoded": 0}
    pending = threading.BoundedSemaphore(args.encode_workers * 3)

    def encode_job(r, v, wav, synth_s, dst):
        tmp = dst.with_suffix(f".{ext}.tmp")
        try:
            for attempt in range(2):
                t1 = time.perf_counter()
                try:
                    encode(ffmpeg, wav, tmp, args.format)
                    os.replace(tmp, dst)
                    enc_s = time.perf_counter() - t1
                    with lock:
                        tw.writerow([r["id"], v, r["text"], f"{synth_s:.4f}", f"{enc_s:.4f}",
                                     f"{synth_s + enc_s:.4f}", dst.stat().st_size])
                        tf.flush()
                        stats["done"] += 1
                    return
                except Exception as e:  # noqa: BLE001
                    tmp.unlink(missing_ok=True)
                    log.warning("encode fail %s %s %s attempt %d: %s", v, r["id"], r["text"], attempt + 1, e)
            with lock:
                stats["failed"] += 1
        finally:
            pending.release()

    t_run = time.perf_counter()
    with ThreadPoolExecutor(max_workers=args.encode_workers) as pool:
        for i, (r, v) in enumerate(todo, 1):
            dst = Path(args.out) / v / f"{r['id']}.{ext}"
            if dst.exists():  # another process may have made it meanwhile
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            for attempt in range(args.retries + 1):
                try:
                    t0 = time.perf_counter()
                    wav = do_synth(r["text"], v)
                    synth_s = time.perf_counter() - t0
                    pending.acquire()  # blocks only if encoders are far behind
                    pool.submit(encode_job, r, v, wav, synth_s, dst)
                    break
                except Exception as e:  # noqa: BLE001 - log and retry/skip
                    log.warning("synth fail %s %s %s attempt %d: %s", v, r["id"], r["text"], attempt + 1, e)
                    if attempt == args.retries:
                        with lock:
                            stats["failed"] += 1
                    else:
                        time.sleep(2 * (attempt + 1))
            if i % 50 == 0 or i == len(todo):
                el = time.perf_counter() - t_run
                rate = el / i
                with lock:
                    d, fl = stats["done"], stats["failed"]
                log.info("progress synth %d/%d (encoded ok %d, failed %d) %.3fs/clip, ETA %.1f min",
                         i, len(todo), d, fl, rate, rate * (len(todo) - i) / 60)
    tf.close()
    log.info("finished: ok %d, failed %d, %.1fs", stats["done"], stats["failed"],
             time.perf_counter() - t_run)
    sys.exit(1 if stats["failed"] else 0)


if __name__ == "__main__":
    main()
