# Plan: fill in BPM and key for the catalogue

Read `md/plans/README.md` (shared rules) and `AGENTS.md` first.
Backend doc: `docs/40-bpm-and-key.md`.

## Goal

Every song with audio gets a tempo (BPM) and musical key, shown on the song
page and in the Tracker, searchable (`bpm:140-160`, `key:"A minor"`), and
used by the catalogue stats, the song web and the studio.

## What exists

- `Song.bpm` and `Song.key` (CharFields) exist and are **empty on all 2,785
  songs** (checked 2026-12-02). `original_key` is a different thing (a
  tracker key), don't touch it.
- Many songs' `instrumentals` text names the beat file with a tempo, e.g.
  `Instrumental: NM - Cite 150BPM`. That is a strong hint.
- Song edits can already set `bpm` and `key` (`EditorPage.tsx`,
  `BulkEditModal.tsx`, `AddSongModal.tsx`); the Tracker can show them.
- The backend has ffmpeg and already decodes audio for fingerprints
  (`similarity/fingerprint.py`) and recognition (`juicewrld/recognition.py`).

## Backend

1. **Analysis command** `analyze_bpm_key [--only-missing] [--song id]`:
   - Decode with ffmpeg to 22,050 Hz mono, analyze the middle 60–90 s.
   - Tempo: onset-strength autocorrelation (librosa `beat.tempo` or an
     equivalent with numpy if librosa isn't installed; check
     `requirements.txt` and prefer what's there). Fold to 70–180 BPM, but
     prefer a value within 3 BPM of a tempo written in `instrumentals`
     text when one exists.
   - Key: chroma (CQT) correlated against Krumhansl-Schmuckler major and
     minor profiles; output like `A minor`, `F# minor`, `Eb major` (pick one
     spelling scheme and document it).
   - Store a confidence. Write only songs whose `bpm`/`key` are empty, or
     whose current value came from this command; never overwrite an
     editor's value.
2. **Provenance:** add `bpm_source` and `key_source` (`editor`, `analysis`,
   `filename`) plus confidence fields, so the UI can mark estimates and
   editors' edits win.
3. Run it in the background (it takes hours for the whole catalogue);
   print progress; resumable.
4. Add to `requirements.txt` only what's needed, and say so in the doc.

## Client

1. Show BPM and key on the song page and as Tracker columns (they may exist
   already; check `trackerFields.ts`). Mark analysis values with a small
   "estimated" hint; anyone signed in can confirm or correct it with one
   click (sends a proposal that sets the source to `editor` once a trusted
   account approves it).
2. Search fields `bpm:140-160`, `bpm:>150`, `key:"A minor"`, `mode:minor`
   (coordinate with `SEARCH_PLAN.md`, which owns the parser).
3. Terminal: `bpm <song>`, `key <song>`, and filters in `tracker search`.

## Done when

The command has filled BPM/key for songs with audio, the values show with
their provenance, and anyone signed in can propose a correction.

## Watch out

- Half/double-time errors are common; the filename hint fixes most. Spot
  check 30 known songs and report the accuracy.
- Session edits and remixes should be analyzed from their own files, not
  their parent's.
