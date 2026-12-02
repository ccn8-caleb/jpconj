#!/usr/bin/env python3
"""Build the clip list for the voice batch from questions.jsonl (export_answers.mjs).

Writes, next to the input:
  answers.tsv      one row per unique clip: id, text, kana, kanji, source, uses, note
                   -> input for gen_clips.py / run_batch.sh
  answers_map.tsv  one row per question: word_id, form_id, affirmative, polite, kana, kanji, clip_id
                   -> how the app would find the clip for a question
  misreads.tsv     answers whose kanji OpenJTalk reads differently from the app's kana

text: the kanji answer, which gives the TTS better readings and accents. When OpenJTalk
reads that kanji differently from the app's kana answer (homographs such as 開く あく/ひらく,
来させられる -> きたさせられる), text falls back to the kana answer so the clip never says
the wrong word (source = "kana"). Readings and accents can still be fine-tuned per text in
overrides.tsv (VOICEVOX).

id: clip_id from the export, defined once in src/modules/voiceClips.js (SHA-1 of
"kanji|kana"); stable across dictionary edits, shared by questions with the same answer,
distinct for homographs.

Run with the SBV2 venv (needs pyopenjtalk): python build_answers.py WORK/questions.jsonl
"""
import csv
import json
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import pyopenjtalk  # noqa: E402


def kata2hira(s):
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in s)


def reading(text):
    # 'read' is the dictionary reading (マトウ), not the pronunciation (マトー)
    return kata2hira("".join(n["read"] for n in pyopenjtalk.run_frontend(text)))


def variant(q):
    parts = []
    if q["affirmative"] is not None:
        parts.append("aff" if q["affirmative"] else "neg")
    if q["polite"] is not None:
        parts.append("polite" if q["polite"] else "plain")
    return "/".join(parts) or "-"


def main():
    src = Path(sys.argv[1])
    out = src.parent
    qs = [json.loads(l) for l in src.open(encoding="utf-8")]

    clips = {}  # (kanji, kana) -> row
    qmap = []
    for q in qs:
        key = (q["kanji"], q["kana"])
        if key not in clips:
            clips[key] = {"id": q["clip_id"], "kanji": q["kanji"], "kana": q["kana"], "uses": 0,
                          "note": f"{q['word_id']} {q['form_label']} {variant(q)}"}
        clips[key]["uses"] += 1
        qmap.append([q["word_id"], q["form_id"], q["affirmative"], q["polite"],
                     q["kana"], q["kanji"], clips[key]["id"]])

    ids = [c["id"] for c in clips.values()]
    if len(ids) != len(set(ids)):
        sys.exit("build_answers: two different answers share a clip id")

    misreads = []
    for i, c in enumerate(clips.values(), 1):
        got = reading(c["kanji"])
        if got == c["kana"]:
            c["text"], c["source"] = c["kanji"], "kanji"
        else:
            c["text"], c["source"] = c["kana"], "kana"
            kana_read = reading(c["kana"])
            misreads.append([c["id"], c["kanji"], c["kana"], got, kana_read, c["note"]])
        if i % 5000 == 0:
            print(f"checked {i}/{len(clips)}", file=sys.stderr)

    with (out / "answers.tsv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(["id", "text", "kana", "kanji", "source", "uses", "note"])
        for c in clips.values():
            w.writerow([c["id"], c["text"], c["kana"], c["kanji"], c["source"], c["uses"], c["note"]])
    with (out / "answers_map.tsv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(["word_id", "form_id", "affirmative", "polite", "kana", "kanji", "clip_id"])
        w.writerows(qmap)
    with (out / "misreads.tsv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(["id", "kanji", "expected_kana", "openjtalk_read_kanji", "openjtalk_read_kana", "first_use"])
        w.writerows(misreads)

    bad_kana = [m for m in misreads if m[4] != m[2]]
    print(f"questions {len(qs)}, unique clips {len(clips)}, kanji misread -> kana fallback {len(misreads)}, "
          f"kana text also misread {len(bad_kana)}")


if __name__ == "__main__":
    main()
