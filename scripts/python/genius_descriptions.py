#!/usr/bin/env python3
"""
Genius descriptions -> additional_information

For every song in the Juice WRLD API, find the song on Genius and take its
description ("About" text). A song with no additional_information gets the
description; a song that already has some gets the description added under it.

The changes go in as one batch of song edit proposals, so a trusted account
reviews them in Admin -> Batch Review and they show in each song's page history.

    python genius_descriptions.py                  # dry run: writes the review file only
    python genius_descriptions.py --limit 25       # try it on a few songs first
    python genius_descriptions.py --song 94316     # one song (internal id)
    python genius_descriptions.py --submit         # also send the batch (needs JWA_TOKEN)

Genius lookups are cached in genius_cache.json, so a stopped run picks up where
it left off and --submit after a dry run sends no new Genius requests.
Songs sent with --submit are listed in genius_submitted.json and skipped on
later runs, even while their proposals still wait for review (--resubmit
sends them again).

Not sent: stubs (under 60 characters, or cut off with "..."), and songs whose
Genius page also matched a song of another era, usually two songs that share a
title. Those go to genius_held.json; --allow <id> or --include-held sends them.
No third-party deps: stdlib only.
"""

import argparse
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

API_BASE = "https://juicewrldapi.com/juicewrld"
GENIUS = "https://genius.com/api"
# Both APIs refuse urllib's default User-Agent (and Genius a bare "Mozilla/5.0").
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
ARTISTS = ("juice wrld", "juicethekidd")
BATCH_MAX = 5000
MIN_DESCRIPTION = 60  # shorter ones are stubs ("First previewed August 16, 2023.")  # /accounts/editor/proposals/batch/ limit
HERE = os.path.dirname(os.path.abspath(__file__))


# ── HTTP ─────────────────────────────────────────────────────────────────────

def request(url, method="GET", body=None, token=None, tries=5):
    headers = {"User-Agent": UA, "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Token {token}"
    for attempt in range(tries):
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and attempt < tries - 1:
                wait = float(e.headers.get("Retry-After") or 0) or 5 * (attempt + 1)
                print(f"  {e.code}, waiting {wait:.0f}s")
                time.sleep(wait)
                continue
            detail = e.read().decode("utf-8", "replace")[:500]
            raise RuntimeError(f"{method} {url} -> {e.code}: {detail}") from None
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt < tries - 1:
                time.sleep(3 * (attempt + 1))
                continue
            raise RuntimeError(f"{method} {url} failed: {e}") from None


# ── Matching ─────────────────────────────────────────────────────────────────

CREDIT = re.compile(r"\s*[\(\[]\s*(feat\.?|ft\.?|featuring|with|prod\.?|produced by)\s[^\)\]]*[\)\]]", re.I)


def bare(title):
    """The title without credit brackets: "Wasted (feat. Lil Uzi Vert)" -> "Wasted".
    Brackets that name a version ("(Skit)", "(forget me)") stay."""
    return CREDIT.sub("", title or "").strip()


def norm(s, drop_credits=False):
    if drop_credits:
        s = bare(s)
    s = unicodedata.normalize("NFKD", s or "").lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]+", "", s)


VERSION = re.compile(r"\s*[\(\[]\s*v\d+\s*[\)\]]", re.I)


def titles_of(song):
    """The song's name and other titles, without version tags: "Big (v7)" is
    "Big" on Genius, which has one page per song."""
    seen, out = set(), []
    for t in [song.get("name")] + list(song.get("track_titles") or []):
        t = VERSION.sub("", t or "").strip()
        if t and t not in seen:
            seen.add(t)
            out.append(t)
    return out


def is_juice(hit):
    names = (hit.get("artist_names") or "").lower()
    return any(a in names for a in ARTISTS)


ALIASED = re.compile(r"^(.+?)\s*\(([^()\[\]]+)\)\**$")


def aliased_to(genius_title, wanted):
    """Genius files many unreleased songs as "Title (Other Title)", as in
    "Crazy Things (CB XIV)". Both parts must be titles of the song, so
    "(Sessions)" or "(Extended)" pages don't count."""
    m = ALIASED.match(genius_title or "")
    return bool(m) and norm(m[1], True) in wanted and norm(m[2], True) in wanted \
        and norm(m[1], True) != norm(m[2], True)


def pick(song, hits):
    """Same title (case, punctuation and spacing ignored), then the same with
    credit brackets dropped on both sides, then "Title (Other Title)". Two
    Genius songs on one level is a tie: an exact-case title breaks it,
    otherwise skip rather than guess."""
    hits = [h for h in hits if is_juice(h) and "translation" not in (h.get("artist_names") or "").lower()]
    titles = titles_of(song)
    exact, dropped = ({norm(t, d) for t in titles} - {""} for d in (False, True))
    levels = (
        (lambda h: norm(h.get("title")) in exact, set(titles), lambda t: t),
        (lambda h: norm(h.get("title"), True) in dropped, {bare(t) for t in titles}, bare),
        (lambda h: aliased_to(h.get("title"), dropped), set(), bare),
    )
    for matches, cased, shown in levels:
        found = {h["id"]: h for h in hits if matches(h)}
        if len(found) == 1:
            return next(iter(found.values())), None
        if found:
            same_case = [h for h in found.values() if shown(h["title"]) in cased]
            if len(same_case) == 1:
                return same_case[0], None
            return None, "ambiguous: " + " / ".join(h["title"] for h in found.values())
    return None, "no match"


# ── Genius ───────────────────────────────────────────────────────────────────

def genius_search(q):
    url = f"{GENIUS}/search/song?{urllib.parse.urlencode({'q': q, 'per_page': 10})}"
    d = request(url)
    return [h["result"] for s in d["response"]["sections"] for h in s["hits"]]


def genius_description(gid):
    d = request(f"{GENIUS}/songs/{gid}?text_format=plain")
    text = ((d["response"]["song"].get("description") or {}).get("plain") or "").strip()
    return "" if text in ("", "?") else text


def lookup(song, cache, delay, retry=False):
    key = str(song["id"])
    if key in cache and not (retry and cache[key]["status"] != "matched"):
        return cache[key]
    result = {"status": "no match"}
    hits = []
    queries = list(dict.fromkeys(bare(t) for t in titles_of(song) if bare(t)))
    for t in queries[:3]:
        time.sleep(delay)
        hits += genius_search(f"Juice WRLD {t}")
        hit, why = pick(song, hits)
        if hit:
            time.sleep(delay)
            result = {"status": "matched", "genius_id": hit["id"], "genius_title": hit["title"],
                      "url": hit["url"], "description": genius_description(hit["id"])}
            break
        result = {"status": why}
        if why.startswith("ambiguous"):
            break
    cache[key] = result
    return result


# ── Main ─────────────────────────────────────────────────────────────────────

def era_of(song):
    era = song.get("era")
    return (era.get("name") if isinstance(era, dict) else era) or ""


def is_stub(desc):
    return len(desc) < MIN_DESCRIPTION or desc.rstrip().endswith(("\u2026", "..."))


def combined(existing, desc, url, source=True):
    block = f"{desc}\n\nSource: {url}" if source else desc
    existing = (existing or "").rstrip()
    if not existing:
        return block
    if desc in existing or (source and url in existing):
        return None  # already added on an earlier run
    return f"{existing}\n\n{block}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--submit", action="store_true", help="send the changes as one batch of proposals")
    ap.add_argument("--token", default=os.environ.get("JWA_TOKEN"), help="API token (default: $JWA_TOKEN)")
    ap.add_argument("--limit", type=int, help="only the first N songs")
    ap.add_argument("--song", type=int, action="append", help="only this internal song id (repeatable)")
    ap.add_argument("--category", help="only one category (released, unreleased, ...)")
    ap.add_argument("--delay", type=float, default=0.6, help="seconds between Genius requests")
    ap.add_argument("--retry-unmatched", action="store_true",
                    help="look up songs again that earlier runs found no Genius match for")
    ap.add_argument("--cache", default=os.path.join(HERE, "genius_cache.json"))
    ap.add_argument("--out", default=os.path.join(HERE, "genius_descriptions.json"))
    ap.add_argument("--submitted", default=os.path.join(HERE, "genius_submitted.json"),
                    help="songs already sent as proposals; they are skipped on later runs")
    ap.add_argument("--resubmit", action="store_true", help="include songs already in the submitted list")
    ap.add_argument("--held", default=os.path.join(HERE, "genius_held.json"),
                    help="where songs held for a manual check are written")
    ap.add_argument("--allow", type=int, action="append", default=[],
                    help="send this held song anyway (internal id, repeatable)")
    ap.add_argument("--include-held", action="store_true", help="send every held song")
    ap.add_argument("--no-source", action="store_true", help="leave out the 'Source: <genius url>' line")
    args = ap.parse_args()
    if args.submit and not args.token:
        sys.exit("--submit needs a token: set JWA_TOKEN or pass --token")

    params = {"all": "true", "omit": "lyrics,synced_lyrics,groupbuy_info"}
    if args.category:
        params["category"] = args.category
    print("Loading songs...")
    songs = request(f"{API_BASE}/songs/?{urllib.parse.urlencode(params)}")
    if args.song:
        songs = [s for s in songs if s["id"] in set(args.song)]
    if args.limit:
        songs = songs[: args.limit]
    print(f"{len(songs)} songs")

    cache = {}
    if os.path.exists(args.cache):
        with open(args.cache, encoding="utf-8") as f:
            cache = json.load(f)
    submitted = {}
    if os.path.exists(args.submitted):
        with open(args.submitted, encoding="utf-8") as f:
            submitted = json.load(f)

    changes, counts = [], {}
    try:
        for i, song in enumerate(songs, 1):
            if str(song["id"]) in submitted and not args.resubmit:
                counts["already submitted"] = counts.get("already submitted", 0) + 1
                print(f"[{i}/{len(songs)}] {song['name']} -> already submitted "
                      f"(batch {submitted[str(song['id'])].get('batch_id')})")
                continue
            try:
                r = lookup(song, cache, args.delay, args.retry_unmatched)
            except RuntimeError as e:
                print(f"[{i}/{len(songs)}] {song['name']}: {e}")
                counts["error"] = counts.get("error", 0) + 1
                continue
            status = r["status"]
            if status == "matched" and not r["description"]:
                status = "no description"
            elif status == "matched" and is_stub(r["description"]):
                status = "stub"
            new = None
            if status == "matched":
                new = combined(song.get("additional_information"), r["description"], r["url"],
                               source=not args.no_source)
                status = "already added" if new is None else ("appended" if song.get("additional_information") else "new")
            counts[status.split(":")[0]] = counts.get(status.split(":")[0], 0) + 1
            print(f"[{i}/{len(songs)}] {song['name']} -> {status}"
                  + (f" ({r['genius_title']})" if r.get("genius_title") else ""))
            if new:
                changes.append({"song": song["id"], "public_id": song.get("public_id"), "title": song["name"],
                                "era": era_of(song), "category": song.get("category"),
                                "genius_title": r["genius_title"], "genius_url": r["url"],
                                "before": song.get("additional_information") or "", "after": new})
            if i % 25 == 0:
                save(args.cache, cache)
    finally:
        save(args.cache, cache)

    # One Genius page matched to songs of different eras is usually two songs
    # that share a title (jute's "I Don't Know" and GB&GR's). Hold those for a
    # manual check; a session in another era than its release is held too.
    eras = {}
    for c in changes:
        eras.setdefault(c["genius_url"], set()).add(c["era"])
    allowed = set(args.allow)
    held = [c for c in changes if len(eras[c["genius_url"]]) > 1
            and c["song"] not in allowed and not args.include_held]
    held_ids = {c["song"] for c in held}
    changes = [c for c in changes if c["song"] not in held_ids]
    held.sort(key=lambda c: (c["genius_url"], c["era"]))
    for c in held:
        c["shared_with"] = sorted(eras[c["genius_url"]])

    save(args.out, changes)
    save(args.held, held)
    print("\n" + ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())))
    print(f"{len(changes)} changes written to {args.out}")
    print(f"{len(held)} held for a manual check in {args.held} (one Genius page, several eras); "
          "send one with --allow <song id>, or all with --include-held")

    if not args.submit or not changes:
        if changes:
            print("Check the file, then run again with --submit.")
        return
    for start in range(0, len(changes), BATCH_MAX):
        chunk = changes[start:start + BATCH_MAX]
        items = [{"change_type": "update", "song": c["song"], "title": c["title"],
                  "editor_notes": f"Description from Genius: {c['genius_url']}. "
                                  "Check it is this song and not a fan-made page.",
                  "proposed_data": {"additional_information": c["after"]}} for c in chunk]
        res = request(f"{API_BASE}/accounts/editor/proposals/batch/", "POST", {"items": items}, args.token)
        print(f"Sent {len(items)} proposals, batch {res.get('batch_id')}")
        at = time.strftime("%Y-%m-%dT%H:%M:%S")
        for c in chunk:
            submitted[str(c["song"])] = {"title": c["title"], "batch_id": res.get("batch_id"),
                                         "genius_url": c["genius_url"], "at": at}
        save(args.submitted, submitted)
    print(f"Submitted list: {args.submitted} ({len(submitted)} songs)")


def save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


if __name__ == "__main__":
    main()
