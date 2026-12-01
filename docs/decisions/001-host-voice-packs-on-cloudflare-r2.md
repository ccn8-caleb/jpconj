# 001 Host the voice packs on Cloudflare R2, outside the app and outside git

## Status

Draft (2026-12-02).

## Context

The audio plugin reads each answer aloud with the browser's own voice (Web Speech
`speechSynthesis`). Quality depends on the device: some system voices misread kanji,
and some browsers have no Japanese voice at all. Pre-generated clips from a
text-to-speech engine sound better and are the same on every device.

Two voices were chosen after a listening test:

- **春日部つむぎ** (VOICEVOX), the default.
- **小春音アミ** (Style-Bert-VITS2, ノーマル style).

There is one clip per distinct answer the drill can ask: 35,221 clips per voice for the
37,137 questions in today's dictionaries. Each clip is Opus at 16 kb/s in an Ogg file,
about 2 KB, so a voice is about 70 MB and both together about 140 MB.

Constraints:

- **The audio doesn't belong in git.** Clips are generated files, regenerated whenever
  the dictionaries or the voices change. 70,000 binary files would swell this repository
  and its history on every regeneration.
- **The app deploys to GitHub Pages** from the `dist` folder that CI builds from this
  repository. A Pages site is capped at 1 GB. **[guess: GitHub's published limit,
  not checked against our account]**
- **Clips are generated on one machine with a GPU**, not in CI. Generating both voices
  takes about six hours.
- **The voices' licences require a credit** wherever their audio is published:
  `VOICEVOX:春日部つむぎ`, and `Style-Bert-VITS2モデル: 小春音アミ、あみたろの声素材工房
  (https://amitaro.net/)`. 春日部つむぎ's full terms page couldn't be read (it needs
  JavaScript); the credit line comes from the terms text the VOICEVOX engine itself
  reports. **[unconfirmed]**
- **Katachi has no service worker today,** so nothing is cached for offline use yet.

## Criteria

- Clips load quickly for learners anywhere, and cost little or nothing to serve.
- Audio stays out of this repository and its history.
- The app never plays the wrong clip, and still speaks when a clip can't be played.
- Regenerating a voice, or adding one, doesn't need an app release.
- Little to run for one maintainer.
- Easy to undo: removing the voice packs leaves the app as it is today.

## Options

### Where the clips live

**A. Cloudflare R2 behind a custom domain (recommended).** A public bucket served at
`vox.katachi.concatn8.com`, through Cloudflare's CDN. R2 charges nothing for egress,
and 140 MB is well inside its free storage. **[guess: free tier of 10 GB storage, 1
million writes and 10 million reads a month, from Cloudflare's published pricing; check
before relying on it]** Uploading is a step on the generating machine. It's a new
service to keep an account for.

**B. A separate repository served by GitHub Pages.** Free and familiar, but the audio
is back in git, in another repository whose history grows with every regeneration.

**C. Packed into Katachi's own Pages deploy.** One packed file per voice plus an index,
added to `dist` during the deploy. One site to run, but CI would have to download the
packs from somewhere at every deploy, which is option A or B again. It also brings the
site to about a seventh of the Pages cap.

### How the clips are laid out

**One object per clip (recommended).** `/<voice>/<pack>/<clip id>.ogg`, for example
`/tsumugi/1/6abc259d7fc0.ogg`. Simple to upload, resume and replace, and an `<audio>`
element can play it directly.

**One packed file per voice, read with HTTP range requests.** Fewer objects to upload,
but the app needs an index and range handling, and a regeneration replaces the whole
pack.

### How the app finds a clip

**Derived from the answer (recommended).** A clip's id is the first 12 hex digits of
SHA-1 of `"<kanji answer>|<kana answer>"`: the first answer built from the written form
and from the reading, which the conjugation engine already produces. The generator uses
the same rule, so the app needs no lookup table. When the dictionaries or rules change
an answer, its id changes too. The app then finds no clip and uses the system voice,
rather than playing a recording of the old answer.

**A lookup table shipped with the app.** About 3 MB that has to be kept in step with
both the dictionaries and the uploaded clips: two copies of the same fact.

## Decision

**A, one object per clip, ids derived from the answer.** Pending the owner's approval
of this draft.

- **Bucket:** `concatn8-katachi-voicebank`, public read through `vox.katachi.concatn8.com`.
- **Layout:** `/<voice>/<pack>/<clip id>.ogg`, with `tsumugi` and `ami` as voice names and
  `pack` starting at `1`. A regeneration that changes existing clips uploads a new
  pack number, so each path's content never changes and can be cached for a year
  (`Cache-Control: public, max-age=31536000, immutable`).
- **The app** reads the base URL at build time (a Vite environment variable, with the
  public domain as the documented default) and the pack number per voice from its
  configuration. It holds no credentials. The read token is never used by the app or
  stored in this repository.
- **Fallback to the system voice,** logged to the console each time, when:
  - the browser can't play Ogg Opus (`canPlayType('audio/ogg; codecs=opus')`);
  - a clip is missing, fails to load, or doesn't start within a short timeout
    **[guess: about 1.5 s; to be tuned]**;
  - the device is offline.
- **Choosing a voice:** a setting with つむぎ (default), アミ and the system voice, with
  the credits shown next to it.
- **Uploading** runs on the generating machine with a read/write credential taken from
  the environment for that run only, never written to a file or to the repository.
  The credential is rotated after each upload.
- **CORS:** not needed for `<audio>` playback. The bucket allows `GET` from
  `https://katachi.concatn8.com` anyway, in case clips are later fetched by script
  (for example to cache them offline).

## Consequences

- **Better:** the same clear voice on every device, with correct readings for
  homographs and readings the system voice gets wrong. No audio in git. A new or
  regenerated voice needs only an upload and, for a new pack number, a configuration
  change.
- **Worse:** the voices depend on a service outside GitHub; when it's down, learners
  hear the system voice instead. Answers added to the dictionaries have no clip until
  the next generation and upload. The generation pipeline (VOICEVOX, Style-Bert-VITS2,
  the scripts) lives outside this repository for now. Voice packs don't work offline.
- **Next:**
  1. Owner approves or changes this draft.
  2. Upload the generated packs, set the bucket's cache headers and CORS rule, and check
     a few clips through the public domain.
  3. Add clip playback with the fallbacks to the audio plugin, the voice setting with
     credits, tests, README and changelog, on `feature/voice-packs`.
  4. Decide where the generation scripts live (this repository's `tools/`, or their own
     repository), so a regeneration can be repeated by someone else.
  5. Later, if wanted: cache played clips for offline use once Katachi has a service
     worker.

## Input

- Owner, 2026-12-01: tested Style-Bert-VITS2 voices, JVNV voices and VOICEVOX 春日部つむぎ.
  Chose つむぎ and 小春音アミ (ノーマル), Opus 16 kb/s, and the system voice as the
  fallback for any browser that can't use the voice packs (README to-do, PR #11).
- Owner, 2026-12-02: chose object storage with a CDN for hosting, a voice selector with
  つむぎ as the default, and the credits next to the voice setting. Set up the R2 bucket
  `concatn8-katachi-voicebank` and the domain `vox.katachi.concatn8.com`.
