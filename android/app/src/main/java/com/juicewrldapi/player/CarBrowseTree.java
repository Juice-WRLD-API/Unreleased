package com.juicewrldapi.player;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaDescriptionCompat;

import androidx.annotation.Nullable;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * Android Auto's browse tree, built from {@link CarLibrary}:
 *
 * <pre>
 * root
 *   Home       999 FM, Shuffle favorites, then "Recently played"
 *   Playlists  grid of playlists → Shuffle + songs
 *   Favorites  Shuffle + songs
 *   Eras       grid of eras → Shuffle + songs
 * </pre>
 *
 * Media ids: {@code tab:<name>}, {@code list|<listId>} (a playlist or era,
 * browsable and playable from the top), {@code shuffle|<listId>},
 * {@code track|<listId>|<trackId>} and {@code radio}. List ids never hold
 * '|' (CarLibrary drops any that do), so a track id may hold anything.
 */
final class CarBrowseTree {

    static final String ROOT = "root";
    static final String RECENT_ROOT = "recent";
    static final String EMPTY_ROOT = "empty";
    static final String TAB_HOME = "tab:home";
    static final String TAB_PLAYLISTS = "tab:playlists";
    static final String TAB_FAVORITES = "tab:favorites";
    static final String TAB_ERAS = "tab:eras";
    static final String RADIO = "radio";
    static final String SEARCH_LIST = "search";
    private static final String HINT = "hint";

    // Content-style extras Android Auto reads (androidx.media's MediaConstants
    // holds the same strings; spelled out so they don't depend on its version).
    static final String STYLE_SUPPORTED = "android.media.browse.CONTENT_STYLE_SUPPORTED";
    static final String SEARCH_SUPPORTED = "android.media.browse.SEARCH_SUPPORTED";
    static final String STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT";
    static final String STYLE_PLAYABLE = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT";
    static final String STYLE_GROUP_TITLE = "android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT";
    static final String ROOT_CHILDREN_LIMIT = "androidx.media.MediaBrowserCompat.Extras.KEY_ROOT_CHILDREN_LIMIT";
    static final int STYLE_LIST = 1;
    static final int STYLE_GRID = 2;

    /** What a media id asks to play. */
    static final class PlayRequest {
        final List<JSONObject> tracks;
        final int index;
        final boolean shuffle;
        final boolean radio;
        PlayRequest(List<JSONObject> tracks, int index, boolean shuffle, boolean radio) {
            this.tracks = tracks; this.index = index; this.shuffle = shuffle; this.radio = radio;
        }
    }

    private final Context ctx;
    /** The last search's results, so a result plays with the others queued after it. */
    private volatile List<String> lastSearch = Collections.emptyList();

    CarBrowseTree(Context ctx) { this.ctx = ctx.getApplicationContext(); }

    static Bundle rootExtras() {
        Bundle b = new Bundle();
        b.putBoolean(STYLE_SUPPORTED, true);
        b.putBoolean(SEARCH_SUPPORTED, true);
        b.putInt(STYLE_BROWSABLE, STYLE_LIST);
        b.putInt(STYLE_PLAYABLE, STYLE_LIST);
        return b;
    }

    // ── Children ──────────────────────────────────────────────────────────

    List<MediaItem> children(String parentId, int rootLimit) {
        CarLibrary lib = CarLibrary.get(ctx);
        List<MediaItem> out = new ArrayList<>();
        switch (parentId) {
            case ROOT: {
                out.add(tab(TAB_HOME, "Home", "ic_car_home", STYLE_LIST));
                out.add(tab(TAB_PLAYLISTS, "Playlists", "ic_car_playlists", STYLE_GRID));
                out.add(tab(TAB_FAVORITES, "Favorites", "ic_car_favorite", STYLE_LIST));
                out.add(tab(TAB_ERAS, "Eras", "ic_car_eras", STYLE_GRID));
                if (rootLimit > 0 && out.size() > rootLimit) return new ArrayList<>(out.subList(0, rootLimit));
                return out;
            }
            case RECENT_ROOT: {
                // Android 11+ media resumption: just the last song played.
                CarLibrary.CarList recent = lib.firstOfKind("recent");
                if (recent != null && !recent.ids.isEmpty()) {
                    JSONObject t = lib.tracks.get(recent.ids.get(0));
                    if (t != null) out.add(trackItem(recent.id, recent.ids.get(0), t, null));
                }
                return out;
            }
            case EMPTY_ROOT:
            case HINT:
                return out;
            case TAB_HOME: {
                if (lib.isEmpty()) {
                    out.add(new MediaItem(new MediaDescriptionCompat.Builder()
                        .setMediaId(HINT)
                        .setTitle("Open Unreleased on your phone")
                        .setSubtitle("Your playlists and favorites show up here after that")
                        .build(), MediaItem.FLAG_BROWSABLE));
                    return out;
                }
                if (lib.radioUrl != null) {
                    out.add(new MediaItem(new MediaDescriptionCompat.Builder()
                        .setMediaId(RADIO)
                        .setTitle(lib.radioTitle)
                        .setSubtitle("Live radio")
                        .setIconUri(artOr(lib.radioArt, "ic_car_radio"))
                        .build(), MediaItem.FLAG_PLAYABLE));
                }
                CarLibrary.CarList fav = lib.firstOfKind("favorites");
                if (fav != null && !fav.ids.isEmpty()) out.add(shuffleItem(fav, "Shuffle favorites"));
                CarLibrary.CarList recent = lib.firstOfKind("recent");
                if (recent != null) {
                    for (String id : recent.ids) {
                        JSONObject t = lib.tracks.get(id);
                        if (t != null) out.add(trackItem(recent.id, id, t, "Recently played"));
                    }
                }
                return out;
            }
            case TAB_PLAYLISTS:
                for (CarLibrary.CarList l : lib.listsOfKind("playlist")) out.add(listItem(l));
                return out;
            case TAB_ERAS:
                for (CarLibrary.CarList l : lib.listsOfKind("era")) out.add(listItem(l));
                return out;
            case TAB_FAVORITES: {
                CarLibrary.CarList fav = lib.firstOfKind("favorites");
                if (fav != null) return listChildren(lib, fav);
                return out;
            }
            default:
                if (parentId.startsWith("list|")) {
                    CarLibrary.CarList l = lib.listById.get(parentId.substring(5));
                    if (l != null) return listChildren(lib, l);
                }
                return out;
        }
    }

    private List<MediaItem> listChildren(CarLibrary lib, CarLibrary.CarList l) {
        List<MediaItem> out = new ArrayList<>();
        if (l.ids.size() > 1) out.add(shuffleItem(l, "Shuffle"));
        for (String id : l.ids) {
            JSONObject t = lib.tracks.get(id);
            if (t != null) out.add(trackItem(l.id, id, t, null));
        }
        return out;
    }

    List<MediaItem> search(String query) {
        CarLibrary lib = CarLibrary.get(ctx);
        List<MediaItem> out = new ArrayList<>();
        for (CarLibrary.CarList l : lib.searchLists(query, 8)) out.add(listItem(l));
        List<String> ids = lib.searchTracks(query, 60);
        lastSearch = ids;
        for (String id : ids) {
            JSONObject t = lib.tracks.get(id);
            if (t != null) out.add(trackItem(SEARCH_LIST, id, t, null));
        }
        return out;
    }

    // ── Resolving what to play ────────────────────────────────────────────

    @Nullable
    PlayRequest resolve(String mediaId) {
        CarLibrary lib = CarLibrary.get(ctx);
        if (RADIO.equals(mediaId)) {
            return lib.radioUrl != null ? new PlayRequest(Collections.emptyList(), 0, false, true) : null;
        }
        if (mediaId.startsWith("shuffle|") || mediaId.startsWith("list|")) {
            boolean shuffle = mediaId.startsWith("shuffle|");
            CarLibrary.CarList l = lib.listById.get(mediaId.substring(mediaId.indexOf('|') + 1));
            if (l == null || l.ids.isEmpty()) return null;
            List<JSONObject> tracks = lib.tracksOf(l.ids);
            if (tracks.isEmpty()) return null;
            int start = shuffle ? new Random().nextInt(tracks.size()) : 0;
            return new PlayRequest(tracks, start, shuffle, false);
        }
        if (mediaId.startsWith("track|")) {
            int sep = mediaId.indexOf('|', 6);
            if (sep < 0) return null;
            String listId = mediaId.substring(6, sep);
            String trackId = mediaId.substring(sep + 1);
            List<String> ids;
            if (SEARCH_LIST.equals(listId)) ids = lastSearch;
            else {
                CarLibrary.CarList l = lib.listById.get(listId);
                ids = l != null ? l.ids : Collections.emptyList();
            }
            int at = ids.indexOf(trackId);
            if (at < 0) {
                JSONObject t = lib.tracks.get(trackId);
                if (t == null) return null;
                List<JSONObject> one = new ArrayList<>();
                one.add(t);
                return new PlayRequest(one, 0, false, false);
            }
            // tracksOf drops ids with no track, which would shift the index.
            List<JSONObject> tracks = new ArrayList<>();
            int index = 0;
            for (int i = 0; i < ids.size(); i++) {
                JSONObject t = lib.tracks.get(ids.get(i));
                if (t == null) continue;
                if (i == at) index = tracks.size();
                tracks.add(t);
            }
            return new PlayRequest(tracks, index, false, false);
        }
        return null;
    }

    /** "Play X on Unreleased": a playlist or era by name, else songs. Empty
     *  query means "play something", answered by the caller. */
    @Nullable
    PlayRequest resolveSearch(String query) {
        CarLibrary lib = CarLibrary.get(ctx);
        String q = CarLibrary.normalize(query);
        if (q.equals("999 fm") || q.equals("999fm") || q.equals("radio") || q.equals("the radio")) {
            PlayRequest r = resolve(RADIO);
            if (r != null) return r;
        }
        if (q.equals("favorites") || q.equals("my favorites") || q.equals("liked songs")) {
            CarLibrary.CarList fav = lib.firstOfKind("favorites");
            if (fav != null) return resolve("shuffle|" + fav.id);
        }
        CarLibrary.CarList l = lib.matchList(query);
        if (l != null) return resolve("list|" + l.id);
        List<String> ids = lib.searchTracks(query, 60);
        if (ids.isEmpty()) return null;
        lastSearch = ids;
        return resolve("track|" + SEARCH_LIST + "|" + ids.get(0));
    }

    /** "Play" with nothing loaded: recently played from the top, else shuffle favorites. */
    @Nullable
    PlayRequest resumeDefault() {
        CarLibrary lib = CarLibrary.get(ctx);
        CarLibrary.CarList recent = lib.firstOfKind("recent");
        if (recent != null && !recent.ids.isEmpty()) return resolve("list|" + recent.id);
        CarLibrary.CarList fav = lib.firstOfKind("favorites");
        if (fav != null && !fav.ids.isEmpty()) return resolve("shuffle|" + fav.id);
        return null;
    }

    // ── Items ─────────────────────────────────────────────────────────────

    private MediaItem tab(String id, String title, String icon, int childStyle) {
        Bundle extras = new Bundle();
        extras.putInt(STYLE_BROWSABLE, childStyle);
        extras.putInt(STYLE_PLAYABLE, STYLE_LIST);
        return new MediaItem(new MediaDescriptionCompat.Builder()
            .setMediaId(id)
            .setTitle(title)
            .setIconUri(resourceUri(icon))
            .setExtras(extras)
            .build(), MediaItem.FLAG_BROWSABLE);
    }

    private MediaItem listItem(CarLibrary.CarList l) {
        Bundle extras = new Bundle();
        extras.putInt(STYLE_PLAYABLE, STYLE_LIST);
        return new MediaItem(new MediaDescriptionCompat.Builder()
            .setMediaId("list|" + l.id)
            .setTitle(l.title)
            .setSubtitle(l.subtitle.isEmpty() ? null : l.subtitle)
            .setIconUri(artOr(l.art, "era".equals(l.kind) ? "ic_car_eras" : "ic_car_playlists"))
            .setExtras(extras)
            .build(), MediaItem.FLAG_BROWSABLE | MediaItem.FLAG_PLAYABLE);
    }

    private MediaItem shuffleItem(CarLibrary.CarList l, String title) {
        return new MediaItem(new MediaDescriptionCompat.Builder()
            .setMediaId("shuffle|" + l.id)
            .setTitle(title)
            .setSubtitle(l.ids.size() == 1 ? "1 song" : l.ids.size() + " songs")
            .setIconUri(resourceUri("ic_car_shuffle"))
            .build(), MediaItem.FLAG_PLAYABLE);
    }

    private MediaItem trackItem(String listId, String trackId, JSONObject t, @Nullable String group) {
        MediaDescriptionCompat.Builder b = new MediaDescriptionCompat.Builder()
            .setMediaId("track|" + listId + "|" + trackId)
            .setTitle(t.optString("title", ""))
            .setSubtitle(t.optString("artist", ""))
            .setDescription(t.optString("album", ""));
        Uri art = CarArtProvider.uriFor(ctx, t.optString("imageUrl", ""));
        if (art != null) b.setIconUri(art);
        if (group != null) {
            Bundle extras = new Bundle();
            extras.putString(STYLE_GROUP_TITLE, group);
            b.setExtras(extras);
        }
        return new MediaItem(b.build(), MediaItem.FLAG_PLAYABLE);
    }

    private Uri artOr(@Nullable String url, String icon) {
        Uri art = CarArtProvider.uriFor(ctx, url);
        return art != null ? art : resourceUri(icon);
    }

    private Uri resourceUri(String drawable) {
        return Uri.parse("android.resource://" + ctx.getPackageName() + "/drawable/" + drawable);
    }
}
