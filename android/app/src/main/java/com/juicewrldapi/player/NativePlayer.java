package com.juicewrldapi.player;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The car's fallback player, for when Android Auto asks for music and there
 * is no WebView to play it: the app was never opened since the phone started,
 * or its window was closed. Everything else plays in the WebView (see
 * PlaybackService); this only covers that gap, and hands its queue and
 * position to the WebView once the app opens (MediaSessionPlugin.takeNativePlayback).
 *
 * Plays the renderer's own Track objects from the car snapshot: streamUrl
 * when it's http(s), else a content:// or file path. Plays nothing it can't
 * reach (session-edit placeholders and the like); those are skipped.
 *
 * All methods run on the main thread.
 */
final class NativePlayer implements AudioManager.OnAudioFocusChangeListener {

    interface Host {
        /** Anything shown changed: track, play state, position jump, modes. */
        void onNativeStateChanged();
        /** A cover finished loading for the current track. */
        void onNativeArtwork(@Nullable android.graphics.Bitmap art);
    }

    private final Context ctx;
    private final Host host;
    private final AudioManager audioManager;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private MediaPlayer mp;
    private boolean prepared = false;
    private boolean wantPlaying = false;
    private boolean resumeOnFocusGain = false;
    private AudioFocusRequest focusRequest;
    private int consecutiveErrors = 0;
    private int loadSeq = 0;

    // Queue: `order` is the play order (shuffled or not), `original` the order given.
    private List<JSONObject> original = new ArrayList<>();
    private List<JSONObject> order = new ArrayList<>();
    private int index = -1;
    private boolean shuffle = false;
    private String repeat = "none"; // none | all | one

    // 999 FM: a live stream, no queue, no seeking.
    private boolean radio = false;
    private String radioUrl, radioTitle, radioArt;

    NativePlayer(Context ctx, Host host) {
        this.ctx = ctx.getApplicationContext();
        this.host = host;
        this.audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
    }

    // ── State ─────────────────────────────────────────────────────────────

    boolean isActive() { return radio || (index >= 0 && index < order.size()); }
    boolean isPlaying() { return wantPlaying && isActive(); }
    boolean isRadio() { return radio; }
    boolean isShuffle() { return shuffle; }
    String repeatMode() { return repeat; }

    @Nullable
    JSONObject current() {
        return !radio && index >= 0 && index < order.size() ? order.get(index) : null;
    }

    String title() {
        if (radio) return radioTitle;
        JSONObject t = current();
        return t != null ? t.optString("title", "") : "";
    }

    String artist() {
        if (radio) return "Live radio";
        JSONObject t = current();
        return t != null ? t.optString("artist", "") : "";
    }

    String album() {
        if (radio) return "999 FM";
        JSONObject t = current();
        return t != null ? t.optString("album", "") : "";
    }

    @Nullable
    String artUrl() {
        if (radio) return radioArt;
        JSONObject t = current();
        if (t == null) return null;
        String url = t.optString("imageUrl", "");
        return url.startsWith("http") ? url : null;
    }

    long positionMs() {
        if (radio || mp == null || !prepared) return 0L;
        try { return mp.getCurrentPosition(); } catch (IllegalStateException e) { return 0L; }
    }

    long durationMs() {
        if (radio) return 0L;
        if (mp != null && prepared) {
            try {
                int d = mp.getDuration();
                if (d > 0) return d;
            } catch (IllegalStateException ignored) {}
        }
        JSONObject t = current();
        return t != null ? Math.round(t.optDouble("duration", 0) * 1000) : 0L;
    }

    /** Buffering counts as playing for the car, which shows a spinner itself. */
    boolean isBuffering() { return wantPlaying && !prepared && isActive(); }

    // ── Commands ──────────────────────────────────────────────────────────

    void playTracks(List<JSONObject> tracks, int start, boolean shuffleOn) {
        radio = false;
        original = new ArrayList<>(tracks);
        shuffle = shuffleOn;
        if (original.isEmpty()) { release(); return; }
        int s = Math.max(0, Math.min(start, original.size() - 1));
        if (shuffle) {
            JSONObject first = original.get(s);
            List<JSONObject> rest = new ArrayList<>(original);
            rest.remove(s);
            Collections.shuffle(rest);
            order = new ArrayList<>();
            order.add(first);
            order.addAll(rest);
            index = 0;
        } else {
            order = new ArrayList<>(original);
            index = s;
        }
        consecutiveErrors = 0;
        wantPlaying = true;
        load(0);
    }

    void playRadio(String url, String title, @Nullable String art) {
        original = new ArrayList<>();
        order = new ArrayList<>();
        index = -1;
        radio = true;
        radioUrl = url;
        radioTitle = title == null || title.isEmpty() ? "999 FM" : title;
        radioArt = art;
        wantPlaying = true;
        load(0);
    }

    void play() {
        if (!isActive()) return;
        wantPlaying = true;
        if (mp == null) { load(0); return; }
        if (prepared && requestFocus()) mp.start();
        host.onNativeStateChanged();
    }

    void pause() {
        wantPlaying = false;
        resumeOnFocusGain = false;
        if (mp != null && prepared && mp.isPlaying()) mp.pause();
        // A live stream can't pause; letting go of it is the pause.
        if (radio) releasePlayer();
        host.onNativeStateChanged();
    }

    void next() { advance(1, true); }

    void previous() {
        if (radio || !isActive()) return;
        if (positionMs() > 3000) { seekTo(0); return; }
        if (index > 0) { index--; load(0); }
        else if ("all".equals(repeat)) { index = order.size() - 1; load(0); }
        else seekTo(0);
    }

    void seekTo(long ms) {
        if (radio || mp == null || !prepared) return;
        mp.seekTo((int) Math.max(0, ms));
        host.onNativeStateChanged();
    }

    void setShuffle(boolean on) {
        if (radio || on == shuffle || !isActive()) { shuffle = on; host.onNativeStateChanged(); return; }
        JSONObject cur = current();
        shuffle = on;
        if (on) {
            List<JSONObject> rest = new ArrayList<>(original);
            rest.remove(cur);
            Collections.shuffle(rest);
            order = new ArrayList<>();
            order.add(cur);
            order.addAll(rest);
            index = 0;
        } else {
            order = new ArrayList<>(original);
            index = Math.max(0, order.indexOf(cur));
        }
        host.onNativeStateChanged();
    }

    void setRepeat(String mode) {
        repeat = "one".equals(mode) || "all".equals(mode) ? mode : "none";
        host.onNativeStateChanged();
    }

    /** Stops and forgets the queue. */
    void release() {
        wantPlaying = false;
        releasePlayer();
        original = new ArrayList<>();
        order = new ArrayList<>();
        index = -1;
        radio = false;
        abandonFocus();
        host.onNativeStateChanged();
    }

    /** What the WebView needs to carry on from here, then stops. Null when idle. */
    @Nullable
    JSONObject handOff() {
        if (!isActive()) return null;
        JSONObject out = new JSONObject();
        try {
            out.put("playing", wantPlaying);
            if (radio) {
                out.put("radio", true);
            } else {
                JSONArray tracks = new JSONArray();
                for (JSONObject t : order) tracks.put(t);
                out.put("tracks", tracks);
                out.put("index", index);
                out.put("position", positionMs() / 1000.0);
                out.put("repeat", repeat);
            }
        } catch (Exception ignored) {}
        release();
        return out;
    }

    // ── Loading ───────────────────────────────────────────────────────────

    @Nullable
    private Uri uriOf(JSONObject t) {
        String stream = t.optString("streamUrl", "");
        if (stream.startsWith("https://") || stream.startsWith("http://")) return Uri.parse(stream);
        String path = t.optString("path", "");
        if (path.startsWith("content://") || path.startsWith("file://")) return Uri.parse(path);
        if (path.startsWith("/")) return Uri.fromFile(new java.io.File(path));
        return null;
    }

    private void load(long startMs) {
        releasePlayer();
        final int seq = ++loadSeq;
        Uri uri;
        if (radio) {
            uri = radioUrl != null ? Uri.parse(radioUrl) : null;
        } else {
            JSONObject t = current();
            uri = t != null ? uriOf(t) : null;
        }
        if (uri == null) { onLoadFailed(seq); return; }

        MediaPlayer player = new MediaPlayer();
        mp = player;
        prepared = false;
        player.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build());
        player.setWakeMode(ctx, PowerManager.PARTIAL_WAKE_LOCK);
        player.setOnPreparedListener(p -> {
            if (seq != loadSeq) return;
            prepared = true;
            consecutiveErrors = 0;
            if (startMs > 0) p.seekTo((int) startMs);
            if (wantPlaying && requestFocus()) p.start();
            host.onNativeStateChanged();
        });
        player.setOnCompletionListener(p -> {
            if (seq != loadSeq) return;
            if (radio) { load(0); return; } // the stream dropped; reconnect
            if ("one".equals(repeat)) { p.seekTo(0); p.start(); return; }
            advance(1, false);
        });
        player.setOnErrorListener((p, what, extra) -> {
            if (seq == loadSeq) onLoadFailed(seq);
            return true;
        });
        try {
            Map<String, String> headers = new HashMap<>();
            headers.put("User-Agent", "Unreleased-Android");
            player.setDataSource(ctx, uri, headers);
            player.prepareAsync();
        } catch (Exception e) {
            onLoadFailed(seq);
            return;
        }
        host.onNativeStateChanged();
        loadArtwork(seq);
    }

    private void loadArtwork(int seq) {
        final String url = artUrl();
        host.onNativeArtwork(null);
        if (url == null) return;
        new Thread(() -> {
            android.graphics.Bitmap art = ArtworkLoader.fetchBitmap(url);
            handler.post(() -> { if (seq == loadSeq && art != null) host.onNativeArtwork(art); });
        }).start();
    }

    private void onLoadFailed(int seq) {
        if (seq != loadSeq) return;
        releasePlayer();
        consecutiveErrors++;
        if (radio || consecutiveErrors >= Math.max(1, Math.min(order.size(), 10))) {
            // Nothing in reach (offline, or every song failed): stop rather
            // than spin through the whole queue.
            wantPlaying = false;
            host.onNativeStateChanged();
            return;
        }
        handler.postDelayed(() -> { if (seq == loadSeq) advance(1, false); }, 300);
    }

    /** Next song; `user` means a skip, which wraps even without repeat. */
    private void advance(int step, boolean user) {
        if (radio || !isActive()) return;
        int nextIndex = index + step;
        if (nextIndex >= order.size()) {
            if ("all".equals(repeat) || user) nextIndex = 0;
            else {
                // End of the queue: stay on the last song, stopped.
                wantPlaying = false;
                releasePlayer();
                host.onNativeStateChanged();
                return;
            }
        }
        index = nextIndex;
        load(0);
    }

    private void releasePlayer() {
        loadSeq++;
        if (mp != null) {
            try { mp.reset(); } catch (Exception ignored) {}
            try { mp.release(); } catch (Exception ignored) {}
            mp = null;
        }
        prepared = false;
    }

    // ── Audio focus ───────────────────────────────────────────────────────
    // The WebView isn't playing while this is (otherwise it would have the
    // car's commands), so asking for focus here can't make Chromium pause
    // itself the way PlaybackService's comment describes.

    private boolean requestFocus() {
        if (audioManager == null) return true;
        if (focusRequest == null) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build())
                .setOnAudioFocusChangeListener(this, handler)
                .setWillPauseWhenDucked(false)
                .build();
        }
        return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonFocus() {
        if (audioManager != null && focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
    }

    @Override
    public void onAudioFocusChange(int change) {
        switch (change) {
            case AudioManager.AUDIOFOCUS_GAIN:
                if (mp != null && prepared) mp.setVolume(1f, 1f);
                if (resumeOnFocusGain) { resumeOnFocusGain = false; play(); }
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                if (mp != null && prepared) mp.setVolume(0.3f, 0.3f);
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT: {
                boolean was = isPlaying();
                pause();
                resumeOnFocusGain = was;
                break;
            }
            case AudioManager.AUDIOFOCUS_LOSS:
                // Another app (or the WebView, once the app is opened and
                // plays) took over for good.
                pause();
                abandonFocus();
                break;
            default:
                break;
        }
    }
}
