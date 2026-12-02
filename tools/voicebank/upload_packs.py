#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["boto3>=1.34,<2"]
# ///
"""Uploads a generated voice pack to the R2 bucket (docs/decisions/001-...).

  uv run tools/voicebank/upload_packs.py AUDIO_DIR VOICE PACK [--answers answers.tsv]

AUDIO_DIR holds <clip id>.ogg files (VOICEBANK_WORK/audio/<voice>). They're uploaded to
<VOICE>/<PACK>/<clip id>.ogg as audio/ogg, cacheable for a year: a pack's files never
change, a regeneration that changes clips gets a new pack number. Clips already in the
bucket with the same content (MD5 = ETag) are skipped, so a run can be repeated.

With --answers, only clips listed there are uploaded, and any that are missing locally are
reported (exit 1). --cors-origin sets the bucket's CORS rule (GET/HEAD from those origins).

Settings (environment; never stored in the repository):
  R2_ENDPOINT          https://<account id>.r2.cloudflarestorage.com
  R2_BUCKET            bucket name (concatn8-katachi-voicebank)
  R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, or
  R2_API_TOKEN         a Cloudflare API token with R2 write access; the S3 credentials are
                       derived from it (key id = the token's id, secret = SHA-256 of it)
"""
import argparse
import csv
import hashlib
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import boto3
from botocore.config import Config

CACHE_CONTROL = "public, max-age=31536000, immutable"


def fail(msg, code=1):
    print(f"upload_packs: {msg}", file=sys.stderr)
    sys.exit(code)


def credentials():
    key, secret = os.environ.get("R2_ACCESS_KEY_ID"), os.environ.get("R2_SECRET_ACCESS_KEY")
    if key and secret:
        return key, secret
    token = os.environ.get("R2_API_TOKEN")
    if not token:
        fail("set R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, or R2_API_TOKEN", 2)
    req = urllib.request.Request("https://api.cloudflare.com/client/v4/user/tokens/verify",
                                 headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        result = json.load(r).get("result") or {}
    if result.get("status") != "active":
        fail(f"API token is not active ({result.get('status')})")
    return result["id"], hashlib.sha256(token.encode()).hexdigest()


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("audio_dir", type=Path)
    ap.add_argument("voice", help="voice name in the bucket, e.g. tsumugi, ami")
    ap.add_argument("pack", type=int, help="pack number, e.g. 1")
    ap.add_argument("--answers", type=Path, help="answers.tsv: upload exactly these clips")
    ap.add_argument("--limit", type=int, help="upload at most this many (for a trial run)")
    ap.add_argument("--workers", type=int, default=16)
    ap.add_argument("--cors-origin", action="append", default=[],
                    help="set the bucket CORS rule to allow GET/HEAD from this origin (repeatable)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    endpoint, bucket = os.environ.get("R2_ENDPOINT"), os.environ.get("R2_BUCKET")
    if not endpoint or not bucket:
        fail("set R2_ENDPOINT and R2_BUCKET", 2)
    if not args.audio_dir.is_dir():
        fail(f"no such folder: {args.audio_dir}", 2)
    if args.pack < 1:
        fail("pack numbers start at 1", 2)

    files = {p.stem: p for p in args.audio_dir.glob("*.ogg")}
    if args.answers:
        with args.answers.open(encoding="utf-8", newline="") as f:
            wanted = [r["id"] for r in csv.DictReader(f, delimiter="\t")]
        missing = [i for i in wanted if i not in files]
        if missing:
            fail(f"{len(missing)} clips in {args.answers} are missing from {args.audio_dir}, e.g. {missing[:3]}")
        files = {i: files[i] for i in wanted}
    if args.limit:
        files = dict(list(files.items())[: args.limit])

    key_id, secret = credentials()
    s3 = boto3.client("s3", endpoint_url=endpoint, region_name="auto",
                      aws_access_key_id=key_id, aws_secret_access_key=secret,
                      config=Config(retries={"max_attempts": 8, "mode": "adaptive"},
                                    max_pool_connections=args.workers))
    prefix = f"{args.voice}/{args.pack}/"

    if args.cors_origin and not args.dry_run:
        s3.put_bucket_cors(Bucket=bucket, CORSConfiguration={"CORSRules": [{
            "AllowedOrigins": args.cors_origin, "AllowedMethods": ["GET", "HEAD"],
            "AllowedHeaders": ["*"], "MaxAgeSeconds": 86400}]})
        print(f"CORS: GET/HEAD from {', '.join(args.cors_origin)}", file=sys.stderr)

    existing = {}
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        for o in page.get("Contents", []):
            existing[o["Key"][len(prefix):-len(".ogg")]] = o["ETag"].strip('"')
    todo = [(cid, p) for cid, p in files.items() if existing.get(cid) != md5(p)]
    print(f"{prefix}: {len(files)} clips, {len(files) - len(todo)} already uploaded, {len(todo)} to upload",
          file=sys.stderr)
    if args.dry_run or not todo:
        return

    def put(cid, path):
        s3.put_object(Bucket=bucket, Key=f"{prefix}{cid}.ogg", Body=path.read_bytes(),
                      ContentType="audio/ogg", CacheControl=CACHE_CONTROL)

    done = failed = 0
    t0 = time.monotonic()
    with ThreadPoolExecutor(args.workers) as pool:
        futures = {pool.submit(put, cid, p): cid for cid, p in todo}
        for f in as_completed(futures):
            try:
                f.result()
                done += 1
            except Exception as e:  # noqa: BLE001 - report each and keep going
                failed += 1
                print(f"upload_packs: {futures[f]}: {e}", file=sys.stderr)
            if (done + failed) % 1000 == 0:
                print(f"  {done + failed}/{len(todo)} ({time.monotonic() - t0:.0f}s)", file=sys.stderr)
    print(f"uploaded {done}, failed {failed}, {time.monotonic() - t0:.0f}s", file=sys.stderr)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
