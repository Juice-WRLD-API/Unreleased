package com.juicewrldapi.player;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Bridges JS playback state to a real Android media session — see
 * PlaybackService for the foreground Service / MediaSessionCompat mechanics
 * this starts and drives (deliberately no AudioManager focus request of its
 * own — see that class's doc comment for why). lib/mediaControl.ts is the
 * JS-side counterpart.
 *
 * Every playback *decision* (what "next" does, what track is loaded) stays
 * in JS — this plugin and PlaybackService only report state one way and
 * events the other; neither one plays or controls audio itself.
 */
@CapacitorPlugin(
    name = "MediaControl",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class MediaSessionPlugin extends Plugin implements PlaybackService.Listener {

    @Override
    public void load() {
        PlaybackService.setListener(this);
    }

    // The WebView is going (its activity was destroyed): car commands go to
    // NativePlayer from here on.
    @Override
    protected void handleOnDestroy() {
        PlaybackService.clearListener(this);
    }

    private void ensureStarted() {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, PlaybackService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(intent);
        } else {
            ctx.startService(intent);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermsCallback");
            return;
        }
        ensureStarted();
        call.resolve();
    }

    @PermissionCallback
    private void notificationPermsCallback(PluginCall call) {
        // ensureStarted() runs regardless of the outcome — a denied
        // permission just means the notification stays invisible while the
        // foreground service (and audio focus) keep working normally.
        ensureStarted();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
        call.resolve();
    }

    // Bumped on every updateMetadata call; a completed download only applies
    // if it's still the most recent request when it finishes — otherwise a
    // slow fetch for a track the user already skipped past would land its
    // artwork on whatever's playing by then.
    private static final AtomicInteger artworkRequestSeq = new AtomicInteger();
    private static final Object artworkLock = new Object();

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        String title = call.getString("title", "");
        String artist = call.getString("artist", "");
        String album = call.getString("album", "");
        Double durationSec = call.getDouble("duration");
        long durationMs = durationSec != null ? Math.round(durationSec * 1000) : 0L;
        // Two mutually-exclusive art sources from the JS side (see
        // mediaControl.ts): `artworkUrl` for http(s) API/CDN covers, fetched
        // natively here — the WebView's own fetch() is CORS-restricted and
        // the art CDN doesn't send Access-Control-Allow-Origin, even though
        // an <img> tag displays the same URL fine; a plain java.net request
        // isn't subject to that browser-only policy at all. `artworkBase64`
        // for local-library embedded covers, which JS already decoded from a
        // data:/blob: URI (no network involved, nothing for this to gain by
        // re-fetching).
        String artworkUrl = call.getString("artworkUrl");
        Bitmap localArtwork = decodeArtwork(call.getString("artworkBase64"));
        int seq;
        synchronized (artworkLock) {
            seq = artworkRequestSeq.incrementAndGet();
            PlaybackService.pendingTitle = title;
            PlaybackService.pendingArtist = artist;
            PlaybackService.pendingAlbum = album;
            PlaybackService.pendingArtwork = localArtwork;
            PlaybackService.pendingDurationMs = durationMs;

            ensureStarted();
            PlaybackService instance = PlaybackService.getInstance();
            if (instance != null) instance.update(title, artist, album, localArtwork, durationMs);
        }
        call.resolve();

        if (localArtwork == null && artworkUrl != null && !artworkUrl.isEmpty()) {
            fetchArtwork(artworkUrl, seq);
        }
    }

    private Bitmap decodeArtwork(String base64) {
        if (base64 == null || base64.isEmpty()) return null;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            return null;
        }
    }

    private void fetchArtwork(String url, int seq) {
        new Thread(() -> {
            // Offline, no IPv4 route either, 404, bad image data: the
            // notification just keeps its text-only look.
            Bitmap bitmap = ArtworkLoader.fetchBitmap(url);
            if (bitmap == null) return;
            synchronized (artworkLock) {
                // A skip that landed while this cover was downloading owns the
                // session now. Touch only the artwork, and only if this fetch
                // is still the latest one.
                if (seq != artworkRequestSeq.get()) return;
                PlaybackService.pendingArtwork = bitmap;
                PlaybackService instance = PlaybackService.getInstance();
                if (instance != null) instance.updateArtwork(bitmap);
            }
        }).start();
    }

    @PluginMethod
    public void updatePlaybackState(PluginCall call) {
        Boolean playingVal = call.getBoolean("playing");
        boolean playing = playingVal != null && playingVal;
        Double positionSec = call.getDouble("position");
        long positionMs = positionSec != null ? Math.round(positionSec * 1000) : 0L;
        Double speedVal = call.getDouble("speed");
        float speed = speedVal != null ? speedVal.floatValue() : 1f;
        boolean shuffle = Boolean.TRUE.equals(call.getBoolean("shuffle", false));
        String repeat = call.getString("repeat", "none");

        PlaybackService.pendingPlaying = playing;
        PlaybackService.pendingPositionMs = positionMs;
        PlaybackService.pendingSpeed = speed;
        PlaybackService.pendingShuffle = shuffle;
        PlaybackService.pendingRepeat = repeat;

        ensureStarted();
        PlaybackService instance = PlaybackService.getInstance();
        if (instance != null) instance.updatePlaybackState(playing, positionMs, speed, shuffle, repeat);
        call.resolve();
    }

    // ── Android Auto ────────────────────────────────────────────────────────

    /** Saves the browse snapshot lib/carLibrary.ts built (see CarLibrary for
     *  its shape). Parsed and written off the plugin thread's way. */
    @PluginMethod
    public void setCarLibrary(PluginCall call) {
        String json = call.getString("json");
        if (json == null) { call.reject("json is required"); return; }
        Context ctx = getContext();
        new Thread(() -> {
            try {
                CarLibrary.save(ctx, json);
            } catch (Exception e) {
                call.reject("Bad car library: " + e.getMessage());
                return;
            }
            PlaybackService instance = PlaybackService.getInstance();
            if (instance != null) instance.onCarLibraryChanged();
            call.resolve();
        }).start();
    }

    /** Signed out: the old account's playlists leave the car. */
    @PluginMethod
    public void clearCarLibrary(PluginCall call) {
        CarLibrary.clear(getContext());
        PlaybackService instance = PlaybackService.getInstance();
        if (instance != null) {
            instance.stopNativePlayback();
            instance.onCarLibraryChanged();
        }
        call.resolve();
    }

    /** What the car's fallback player was playing, for the WebView to carry
     *  on with; it stops. `{ value: null }` when it wasn't playing. */
    @PluginMethod
    public void takeNativePlayback(PluginCall call) {
        PlaybackService instance = PlaybackService.getInstance();
        if (instance == null) {
            JSObject ret = new JSObject();
            ret.put("value", JSONObject.NULL);
            call.resolve(ret);
            return;
        }
        // NativePlayer lives on the main thread.
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            JSONObject handOff = instance.takeNativePlayback();
            JSObject ret = new JSObject();
            ret.put("value", handOff != null ? handOff : JSONObject.NULL);
            call.resolve(ret);
        });
    }

    /** Settings → Playback → "Resume when Bluetooth connects". */
    @PluginMethod
    public void setResumeOnBluetooth(PluginCall call) {
        PlaybackService.setResumeOnBluetooth(getContext(), call.getBoolean("enabled", true));
        call.resolve();
    }

    // ── PlaybackService.Listener — native callbacks routed to JS ────────────

    @Override public void onPlay() { notifyListeners("play", new JSObject()); }
    @Override public void onPause() { notifyListeners("pause", new JSObject()); }
    @Override public void onNext() { notifyListeners("next", new JSObject()); }
    @Override public void onPrevious() { notifyListeners("previous", new JSObject()); }

    @Override
    public void onSeekTo(long positionMs) {
        JSObject data = new JSObject();
        data.put("position", positionMs / 1000.0);
        notifyListeners("seek", data);
    }

    // Kept until a listener takes them: the car can ask before
    // NativeMediaSession has mounted and subscribed.
    @Override
    public void onCarPlay(JSONArray tracks, int index, boolean shuffle) {
        JSObject data = new JSObject();
        try {
            data.put("tracks", new JSArray(tracks.toString()));
        } catch (Exception e) {
            return;
        }
        data.put("index", index);
        data.put("shuffle", shuffle);
        notifyListeners("carPlay", data, true);
    }

    @Override public void onCarRadio() { notifyListeners("carRadio", new JSObject(), true); }

    @Override
    public void onSetShuffle(boolean on) {
        JSObject data = new JSObject();
        data.put("on", on);
        notifyListeners("shuffle", data);
    }

    @Override
    public void onSetRepeat(String mode) {
        JSObject data = new JSObject();
        data.put("mode", mode);
        notifyListeners("repeat", data);
    }
}
