package com.juicewrldapi.player;

import android.content.Context;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * What Android Auto can browse: a snapshot of the listener's library that JS
 * builds (lib/carLibrary.ts) and saves here through MediaSessionPlugin. Kept
 * on disk so the car can browse and play after a cold start, when there is no
 * WebView to ask.
 *
 * Shape (version 1):
 * <pre>
 * { "v": 1,
 *   "radio": { "url", "title", "art" } | null,
 *   "tracks": { "&lt;track id&gt;": Track, ... },      // the renderer's Track objects
 *   "lists": [ { "id", "kind", "title", "subtitle", "art", "ids": [track id, ...] } ] }
 * </pre>
 * {@code kind} is favorites, recent, playlist or era. List ids never contain
 * '|', which the browse tree uses as a separator.
 */
final class CarLibrary {

    static final String FILE = "car-library.json";

    static final class CarList {
        final String id, kind, title, subtitle, art;
        final List<String> ids;
        CarList(String id, String kind, String title, String subtitle, String art, List<String> ids) {
            this.id = id; this.kind = kind; this.title = title; this.subtitle = subtitle; this.art = art; this.ids = ids;
        }
    }

    final Map<String, JSONObject> tracks;
    final List<CarList> lists;
    final Map<String, CarList> listById;
    @Nullable final String radioUrl;
    final String radioTitle;
    @Nullable final String radioArt;

    private CarLibrary(Map<String, JSONObject> tracks, List<CarList> lists, @Nullable String radioUrl, String radioTitle, @Nullable String radioArt) {
        this.tracks = tracks;
        this.lists = lists;
        this.listById = new HashMap<>();
        for (CarList l : lists) listById.put(l.id, l);
        this.radioUrl = radioUrl;
        this.radioTitle = radioTitle;
        this.radioArt = radioArt;
    }

    static final CarLibrary EMPTY = new CarLibrary(Collections.emptyMap(), Collections.emptyList(), null, "999 FM", null);

    private static CarLibrary cached;

    /** The saved snapshot, parsed once per process. Never null. */
    static synchronized CarLibrary get(Context ctx) {
        if (cached != null) return cached;
        File file = new File(ctx.getFilesDir(), FILE);
        CarLibrary lib = EMPTY;
        if (file.exists()) {
            try {
                lib = parse(new String(AtomicJson.readBytes(file), StandardCharsets.UTF_8));
            } catch (Exception e) {
                // A damaged snapshot only costs the car its browse tree until
                // the app next opens and writes a new one.
                lib = EMPTY;
            }
        }
        cached = lib;
        return lib;
    }

    /** Validates, stores and swaps in a snapshot from JS. Throws on bad JSON. */
    static void save(Context ctx, String json) throws Exception {
        CarLibrary lib = parse(json);
        AtomicJson.writeBytes(new File(ctx.getFilesDir(), FILE), json.getBytes(StandardCharsets.UTF_8));
        synchronized (CarLibrary.class) { cached = lib; }
    }

    /** Signing out: nothing of the account may stay browsable in the car. */
    static void clear(Context ctx) {
        //noinspection ResultOfMethodCallIgnored
        new File(ctx.getFilesDir(), FILE).delete();
        synchronized (CarLibrary.class) { cached = EMPTY; }
    }

    private static CarLibrary parse(String json) throws Exception {
        JSONObject root = new JSONObject(json);
        Map<String, JSONObject> tracks = new HashMap<>();
        JSONObject t = root.optJSONObject("tracks");
        if (t != null) {
            JSONArray names = t.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    String id = names.getString(i);
                    JSONObject track = t.optJSONObject(id);
                    if (track != null) tracks.put(id, track);
                }
            }
        }
        List<CarList> lists = new ArrayList<>();
        JSONArray l = root.optJSONArray("lists");
        if (l != null) {
            for (int i = 0; i < l.length(); i++) {
                JSONObject o = l.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                if (id.isEmpty() || id.indexOf('|') >= 0) continue;
                List<String> ids = new ArrayList<>();
                JSONArray a = o.optJSONArray("ids");
                if (a != null) {
                    for (int j = 0; j < a.length(); j++) {
                        String tid = a.optString(j, "");
                        if (tracks.containsKey(tid)) ids.add(tid);
                    }
                }
                lists.add(new CarList(id, o.optString("kind", ""), o.optString("title", ""),
                    o.optString("subtitle", ""), emptyToNull(o.optString("art", "")), ids));
            }
        }
        JSONObject radio = root.optJSONObject("radio");
        String radioUrl = radio != null ? emptyToNull(radio.optString("url", "")) : null;
        String radioTitle = radio != null ? radio.optString("title", "999 FM") : "999 FM";
        String radioArt = radio != null ? emptyToNull(radio.optString("art", "")) : null;
        return new CarLibrary(tracks, lists, radioUrl, radioTitle, radioArt);
    }

    @Nullable
    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
    }

    boolean isEmpty() {
        return lists.isEmpty() && radioUrl == null;
    }

    List<CarList> listsOfKind(String kind) {
        List<CarList> out = new ArrayList<>();
        for (CarList l : lists) if (kind.equals(l.kind)) out.add(l);
        return out;
    }

    @Nullable
    CarList firstOfKind(String kind) {
        for (CarList l : lists) if (kind.equals(l.kind)) return l;
        return null;
    }

    List<JSONObject> tracksOf(List<String> ids) {
        List<JSONObject> out = new ArrayList<>(ids.size());
        for (String id : ids) {
            JSONObject t = tracks.get(id);
            if (t != null) out.add(t);
        }
        return out;
    }

    // ── Search (the car's search box and "play X on Unreleased") ──────────

    static String normalize(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFKD).replaceAll("\\p{M}", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }

    /** Track ids whose title (best) or artist/album matches, best first. */
    List<String> searchTracks(String query, int limit) {
        String q = normalize(query);
        List<String> exact = new ArrayList<>(), starts = new ArrayList<>(), contains = new ArrayList<>(), other = new ArrayList<>();
        if (q.isEmpty()) return exact;
        // Every list's order first, so equal matches come out in a stable,
        // familiar order (favorites before eras) rather than hash order.
        List<String> seen = new ArrayList<>();
        java.util.HashSet<String> seenSet = new java.util.HashSet<>();
        for (CarList l : lists) for (String id : l.ids) if (seenSet.add(id)) seen.add(id);
        for (String id : tracks.keySet()) if (seenSet.add(id)) seen.add(id);
        for (String id : seen) {
            JSONObject t = tracks.get(id);
            if (t == null) continue;
            String title = normalize(t.optString("title", ""));
            if (title.equals(q)) exact.add(id);
            else if (title.startsWith(q)) starts.add(id);
            else if (title.contains(q)) contains.add(id);
            else if (normalize(t.optString("artist", "")).contains(q) || normalize(t.optString("album", "")).contains(q)) other.add(id);
        }
        List<String> out = new ArrayList<>(exact);
        out.addAll(starts);
        out.addAll(contains);
        out.addAll(other);
        return out.size() > limit ? new ArrayList<>(out.subList(0, limit)) : out;
    }

    /** A playlist or era whose name the query names, for "play &lt;playlist&gt;". */
    @Nullable
    CarList matchList(String query) {
        String q = normalize(query);
        if (q.isEmpty()) return null;
        CarList prefix = null;
        for (CarList l : lists) {
            if (!"playlist".equals(l.kind) && !"era".equals(l.kind) && !"favorites".equals(l.kind)) continue;
            String title = normalize(l.title);
            if (title.equals(q) || ("era".equals(l.kind) && normalize(l.id.substring(l.id.indexOf(':') + 1)).equals(q))) return l;
            if (prefix == null && q.length() >= 3 && title.startsWith(q)) prefix = l;
        }
        return prefix;
    }

    List<CarList> searchLists(String query, int limit) {
        String q = normalize(query);
        List<CarList> out = new ArrayList<>();
        if (q.isEmpty()) return out;
        for (CarList l : lists) {
            if (!"playlist".equals(l.kind) && !"era".equals(l.kind)) continue;
            if (normalize(l.title).contains(q)) out.add(l);
            if (out.size() >= limit) break;
        }
        return out;
    }
}
