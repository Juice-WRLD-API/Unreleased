package com.juicewrldapi.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.support.v4.media.MediaBrowserCompat.MediaItem;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media.MediaBrowserServiceCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The "keep the app alive and show real transport controls" half of Android
 * playback, and Android Auto's way in. Audio normally never touches this
 * class: it plays inside the WebView's own <audio> element, driven from
 * Player.tsx. This Service exists so the OS treats that playback as a real
 * foreground media session instead of background webview work it's free to
 * kill:
 *
 *  - startForeground() with a MediaStyle notification, so Android gives this
 *    process foreground priority instead of killing it as an idle background
 *    app the moment the user switches away.
 *  - A MediaSessionCompat, so the notification/lock-screen/Bluetooth/wear
 *    transport controls exist at all and hardware media buttons have
 *    somewhere to go.
 *  - A MediaBrowserService, so Android Auto lists the app and can browse
 *    playlists, favorites, eras and 999 FM (CarBrowseTree, from the snapshot
 *    JS saves through MediaSessionPlugin) and search them.
 *  - Pause when the headphones or car disconnect mid-song, and play again
 *    when a Bluetooth output connects (if "Resume when Bluetooth connects" is
 *    on). Being a running foreground service is what lets it see the
 *    reconnect at all while the app sits paused in the background.
 *
 * Who plays what the car asks for: the WebView whenever the app is running
 * (MediaSessionPlugin has set a Listener). With no WebView (the car woke the
 * app from cold, or its window was closed) NativePlayer plays it, and hands
 * its queue to the WebView once the app opens (takeNativePlayback).
 *
 * Deliberately does NOT request its own AudioManager focus for WebView
 * playback. Chromium already requests audio focus automatically the moment
 * the WebView's <audio> element starts playing
 * (org.chromium.content.browser.AudioFocusDelegate). A second AUDIOFOCUS_GAIN
 * request from this Service, in the same process, makes Android immediately
 * hand that first holder an AUDIOFOCUS_LOSS, and Chromium's delegate
 * responds by pausing the <audio> element. Found 2026-08-21: every play
 * attempt request-stole focus from itself and got paused ~100-300ms later,
 * in an endless loop. NativePlayer does request focus, but only plays while
 * the WebView doesn't.
 *
 * JS (see lib/mediaControl.ts) drives the WebView side through
 * MediaSessionPlugin: it reports metadata/playback state and reacts to the
 * Listener callbacks below.
 */
public class PlaybackService extends MediaBrowserServiceCompat implements NativePlayer.Host {

    private static final String CHANNEL_ID = "playback";
    private static final int NOTIFICATION_ID = 1;

    /** Routes MediaSession callbacks back to JS. Set by MediaSessionPlugin
     *  while the WebView is alive, cleared when it goes. This app never runs
     *  more than one plugin instance, so a static slot (rather than a
     *  bind/messenger dance) is the simplest thing that works. */
    public interface Listener {
        void onPlay();
        void onPause();
        void onNext();
        void onPrevious();
        void onSeekTo(long positionMs);
        /** Play `tracks` (the renderer's Track objects) from `index`. */
        void onCarPlay(JSONArray tracks, int index, boolean shuffle);
        void onCarRadio();
        void onSetShuffle(boolean on);
        void onSetRepeat(String mode);
    }

    private static volatile Listener listener;
    public static void setListener(Listener l) { listener = l; }
    /** Clears the slot only if `l` still holds it, so a stale plugin's
     *  teardown can't unhook its replacement. */
    public static void clearListener(Listener l) { if (listener == l) listener = null; }

    // volatile: getInstance() is read from the "CapacitorPlugins" HandlerThread
    // while onCreate() runs on the main thread, with no other synchronization
    // between them. Without this, a reader can observe `instance` non-null
    // before this object's own field writes (mediaSession, notably) have
    // become visible, and NPE on a half-constructed service. Publishing
    // `instance` only at the end of onCreate() (below), after everything else
    // is set up, is the other half of the fix.
    private static volatile PlaybackService instance;
    @Nullable
    public static PlaybackService getInstance() { return instance; }

    // Applied in onCreate() if set before the service finished starting:
    // covers the race between MediaSessionPlugin.ensureStarted() and this
    // Service's onCreate() actually running.
    public static String pendingTitle = "";
    public static String pendingArtist = "";
    public static String pendingAlbum = "";
    public static Bitmap pendingArtwork = null;
    public static long pendingDurationMs = 0L;
    public static boolean pendingPlaying = false;
    public static long pendingPositionMs = 0L;
    public static float pendingSpeed = 1f;
    public static boolean pendingShuffle = false;
    public static String pendingRepeat = "none";

    private MediaSessionCompat mediaSession;
    private NativePlayer nativePlayer;
    private CarBrowseTree browseTree;
    private final ExecutorService browseExecutor = Executors.newSingleThreadExecutor();

    // What the WebView last reported. Shown unless NativePlayer is playing.
    private String title = "";
    private String artist = "";
    private String album = "";
    private Bitmap artwork;
    private long durationMs = 0L;
    // volatile: written from the plugin thread, read by the audio-route
    // callbacks below on the main thread.
    private volatile boolean isPlaying = false;
    private long positionMs = 0L;
    private float speed = 1f;
    private boolean shuffle = false;
    private String repeat = "none";

    private Bitmap nativeArtwork;
    // Shown once when the car asks for something there's nothing to play for.
    private String errorMessage;
    private boolean foreground = false;

    // ── Bluetooth: pause on disconnect, resume on reconnect ──────────────────

    private static final String PREFS = "playback";
    private static final String PREF_RESUME_ON_BLUETOOTH = "resumeOnBluetooth";
    // A car stereo takes a moment after connecting before it plays what the
    // phone sends, and some send their own Play in that window anyway.
    private static final long RESUME_DELAY_MS = 2000L;

    /** Stored natively so it still applies when the process was restarted
     *  and JS hasn't pushed it again yet. JS sets it (MediaSessionPlugin). */
    public static void setResumeOnBluetooth(Context ctx, boolean enabled) {
        ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(PREF_RESUME_ON_BLUETOOTH, enabled).apply();
    }

    private boolean resumeOnBluetoothEnabled() {
        return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_RESUME_ON_BLUETOOTH, true);
    }

    // Set only when the output disappeared while a song was playing, cleared
    // once anything plays again or the notification is dismissed. A reconnect
    // only ever resumes on this flag, so a song the user paused themselves
    // never starts on its own.
    private volatile boolean resumeOnReconnect = false;
    private AudioManager audioManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // Sent when audio is about to move from headphones/Bluetooth to the
    // speaker. Pause on it: Player.tsx replays any pause it didn't ask for
    // (handleAudioPause), so otherwise the song carried on out loud from the
    // phone the moment the car turned off.
    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) || !shownPlaying()) return;
            resumeOnReconnect = true;
            if (nativeActive()) nativePlayer.pause();
            else if (listener != null) listener.onPause();
        }
    };

    // Registering calls onAudioDevicesAdded once with everything already
    // connected; resumeOnReconnect is false then, so that's ignored.
    private final AudioDeviceCallback deviceCallback = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            if (!resumeOnReconnect || !hasBluetoothOutput(added)) return;
            mainHandler.removeCallbacks(resumeAfterReconnect);
            mainHandler.postDelayed(resumeAfterReconnect, RESUME_DELAY_MS);
        }
    };

    private final Runnable resumeAfterReconnect = () -> {
        if (!resumeOnReconnect) return;
        resumeOnReconnect = false;
        if (shownPlaying() || !resumeOnBluetoothEnabled()) return;
        if (nativeActive()) nativePlayer.play();
        else if (listener != null) listener.onPlay();
    };

    // Classic Bluetooth audio plus LE Audio (API 31 constants; they're plain
    // ints, so they just never match on older phones). Not SCO: that's the
    // hands-free call link, which connects separately from the media one.
    private static boolean hasBluetoothOutput(AudioDeviceInfo[] devices) {
        for (AudioDeviceInfo d : devices) {
            if (!d.isSink()) continue;
            int type = d.getType();
            if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                || type == AudioDeviceInfo.TYPE_BLE_SPEAKER) return true;
        }
        return false;
    }

    @Override
    public void onCreate() {
        super.onCreate();

        nativePlayer = new NativePlayer(this, this);
        browseTree = new CarBrowseTree(this);

        mediaSession = new MediaSessionCompat(this, "UnreleasedPlayback");
        mediaSession.setFlags(
            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new SessionCallback());
        mediaSession.setActive(true);
        setSessionToken(mediaSession.getSessionToken());

        // Pick up whatever JS already reported before this onCreate() ran.
        title = pendingTitle; artist = pendingArtist; album = pendingAlbum;
        artwork = pendingArtwork; durationMs = pendingDurationMs;
        isPlaying = pendingPlaying; positionMs = pendingPositionMs; speed = pendingSpeed;
        shuffle = pendingShuffle; repeat = pendingRepeat;
        applyMetadataToSession();
        applyStateToSession();

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        // NOT_EXPORTED still receives broadcasts from the system, which is
        // the only sender of this one.
        ContextCompat.registerReceiver(this, noisyReceiver,
            new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
        if (audioManager != null) audioManager.registerAudioDeviceCallback(deviceCallback, mainHandler);

        createChannel();

        // Published last, and deliberately not until everything above is
        // ready; see the field's comment.
        instance = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // The first start (the plugin's startForegroundService, a media
        // button, NativePlayer starting) has to reach startForeground in
        // time; later starts find the service foreground already. When only
        // Android Auto has bound the service nothing starts it, and it shows
        // no notification.
        if (!foreground) goForeground();
        if (intent != null && mediaSession != null) {
            MediaButtonReceiver.handleIntent(mediaSession, intent);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(resumeAfterReconnect);
        unregisterReceiver(noisyReceiver);
        if (audioManager != null) audioManager.unregisterAudioDeviceCallback(deviceCallback);
        if (nativePlayer != null) nativePlayer.release();
        browseExecutor.shutdownNow();
        if (mediaSession != null) { mediaSession.setActive(false); mediaSession.release(); }
        if (instance == this) instance = null;
        super.onDestroy();
    }

    // ── Browse (Android Auto, Assistant, media resumption) ──────────────────

    // Who may read the browse tree: it lists the account's playlists, so
    // other apps get an empty root (they can still use the session's
    // controls, like any media controller).
    private static final Set<String> BROWSE_CALLERS = new HashSet<>(Arrays.asList(
        "com.google.android.projection.gearhead",       // Android Auto
        "com.google.android.carassistant",              // Automotive Assistant
        "com.google.android.googlequicksearchbox",      // Google Assistant
        "com.google.android.apps.automotive.templates.host",
        "com.android.car.media",                        // Android Automotive media center
        "com.android.systemui",                         // media resumption
        "com.google.android.wearable.app"               // Wear OS
    ));

    @Nullable
    @Override
    public BrowserRoot onGetRoot(@NonNull String clientPackageName, int clientUid, @Nullable Bundle rootHints) {
        boolean trusted = clientUid == Process.myUid() || clientUid == Process.SYSTEM_UID
            || BROWSE_CALLERS.contains(clientPackageName);
        if (!trusted) return new BrowserRoot(CarBrowseTree.EMPTY_ROOT, null);
        if (rootHints != null && rootHints.getBoolean(BrowserRoot.EXTRA_RECENT)) {
            Bundle extras = new Bundle();
            extras.putBoolean(BrowserRoot.EXTRA_RECENT, true);
            return new BrowserRoot(CarBrowseTree.RECENT_ROOT, extras);
        }
        Bundle extras = CarBrowseTree.rootExtras();
        if (rootHints != null) {
            int limit = rootHints.getInt(CarBrowseTree.ROOT_CHILDREN_LIMIT, 0);
            if (limit > 0) extras.putInt(CarBrowseTree.ROOT_CHILDREN_LIMIT, limit);
        }
        return new BrowserRoot(CarBrowseTree.ROOT, extras);
    }

    @Override
    public void onLoadChildren(@NonNull String parentId, @NonNull Result<List<MediaItem>> result) {
        onLoadChildren(parentId, result, new Bundle());
    }

    @Override
    public void onLoadChildren(@NonNull String parentId, @NonNull Result<List<MediaItem>> result, @NonNull Bundle options) {
        // The first read parses the snapshot from disk; keep it off the main thread.
        result.detach();
        int limit = getBrowserRootHints() != null
            ? getBrowserRootHints().getInt(CarBrowseTree.ROOT_CHILDREN_LIMIT, 0) : 0;
        browseExecutor.execute(() -> result.sendResult(browseTree.children(parentId, limit)));
    }

    @Override
    public void onSearch(@NonNull String query, @Nullable Bundle extras, @NonNull Result<List<MediaItem>> result) {
        result.detach();
        browseExecutor.execute(() -> result.sendResult(browseTree.search(query)));
    }

    /** JS saved a new snapshot: have connected cars re-read what they show. */
    public void onCarLibraryChanged() {
        mainHandler.post(() -> {
            for (String id : new String[] { CarBrowseTree.ROOT, CarBrowseTree.TAB_HOME, CarBrowseTree.TAB_PLAYLISTS,
                CarBrowseTree.TAB_FAVORITES, CarBrowseTree.TAB_ERAS }) {
                notifyChildrenChanged(id);
            }
        });
    }

    // ── Session commands ────────────────────────────────────────────────────

    private boolean nativeActive() { return nativePlayer != null && nativePlayer.isActive(); }

    private final class SessionCallback extends MediaSessionCompat.Callback {
        @Override public void onPlay() {
            clearError();
            if (nativeActive()) { nativePlayer.play(); return; }
            if (listener != null) { listener.onPlay(); return; }
            // Cold start: "play" from the car with nothing loaded.
            playRequest(browseTree.resumeDefault());
        }
        @Override public void onPause() {
            if (nativeActive()) nativePlayer.pause();
            else if (listener != null) listener.onPause();
        }
        @Override public void onStop() {
            resumeOnReconnect = false;
            if (nativeActive()) nativePlayer.pause();
            else if (listener != null) listener.onPause();
        }
        @Override public void onSkipToNext() {
            if (nativeActive()) nativePlayer.next();
            else if (listener != null) listener.onNext();
        }
        @Override public void onSkipToPrevious() {
            if (nativeActive()) nativePlayer.previous();
            else if (listener != null) listener.onPrevious();
        }
        @Override public void onSeekTo(long pos) {
            if (nativeActive()) nativePlayer.seekTo(pos);
            else if (listener != null) listener.onSeekTo(pos);
        }
        @Override public void onSetShuffleMode(int mode) {
            boolean on = mode == PlaybackStateCompat.SHUFFLE_MODE_ALL || mode == PlaybackStateCompat.SHUFFLE_MODE_GROUP;
            if (nativeActive()) nativePlayer.setShuffle(on);
            else if (listener != null) listener.onSetShuffle(on);
        }
        @Override public void onSetRepeatMode(int mode) {
            String m = mode == PlaybackStateCompat.REPEAT_MODE_ONE ? "one"
                : mode == PlaybackStateCompat.REPEAT_MODE_NONE ? "none" : "all";
            if (nativeActive()) nativePlayer.setRepeat(m);
            else if (listener != null) listener.onSetRepeat(m);
        }
        @Override public void onPlayFromMediaId(String mediaId, Bundle extras) {
            clearError();
            browseExecutor.execute(() -> {
                CarBrowseTree.PlayRequest r = browseTree.resolve(mediaId);
                mainHandler.post(() -> playRequest(r));
            });
        }
        @Override public void onPlayFromSearch(String query, Bundle extras) {
            clearError();
            browseExecutor.execute(() -> {
                CarBrowseTree.PlayRequest r = query == null || query.trim().isEmpty()
                    ? null : browseTree.resolveSearch(query);
                mainHandler.post(() -> {
                    if (r != null) playRequest(r);
                    else if (query == null || query.trim().isEmpty()) onPlay();
                    else showError("Couldn't find \"" + query + "\" in your library");
                });
            });
        }
    }

    /** Main thread. Sends the request to the WebView when there is one, else plays it here. */
    private void playRequest(@Nullable CarBrowseTree.PlayRequest r) {
        if (r == null) {
            CarLibrary lib = CarLibrary.get(this);
            showError(lib.isEmpty() ? "Open Unreleased on your phone to load your library" : "Nothing to play here");
            return;
        }
        Listener l = listener;
        if (l != null) {
            // The app is open: it plays, and the fallback player (if it was
            // still going) stops.
            if (nativeActive()) nativePlayer.release();
            if (r.radio) l.onCarRadio();
            else {
                JSONArray tracks = new JSONArray();
                for (JSONObject t : r.tracks) tracks.put(t);
                l.onCarPlay(tracks, r.index, r.shuffle);
            }
            return;
        }
        if (r.radio) {
            CarLibrary lib = CarLibrary.get(this);
            nativePlayer.playRadio(lib.radioUrl, lib.radioTitle, lib.radioArt);
        } else {
            nativePlayer.playTracks(r.tracks, r.index, r.shuffle);
        }
        startSelf();
    }

    private void showError(String message) {
        errorMessage = message;
        applyStateToSession();
    }

    private void clearError() {
        if (errorMessage == null) return;
        errorMessage = null;
        applyStateToSession();
    }

    // ── NativePlayer.Host ───────────────────────────────────────────────────

    @Override
    public void onNativeStateChanged() {
        applyMetadataToSession();
        applyStateToSession();
        refreshNotification();
        if (nativePlayer.isPlaying()) startSelf();
    }

    @Override
    public void onNativeArtwork(@Nullable Bitmap art) {
        nativeArtwork = art;
        applyMetadataToSession();
        refreshNotification();
    }

    /** What the WebView should carry on with, from the fallback player, which stops. */
    @Nullable
    public JSONObject takeNativePlayback() {
        if (!nativeActive()) return null;
        JSONObject out = nativePlayer.handOff();
        nativeArtwork = null;
        applyMetadataToSession();
        applyStateToSession();
        refreshNotification();
        return out;
    }

    /** Signing out: stop anything playing from the old account's library. */
    public void stopNativePlayback() {
        mainHandler.post(() -> { if (nativeActive()) nativePlayer.release(); });
    }

    // ── Reports from the WebView ────────────────────────────────────────────

    /** Called by MediaSessionPlugin whenever JS reports new track metadata. */
    public void update(String title, String artist, String album, Bitmap artwork, long durationMs) {
        this.title = title;
        this.artist = artist;
        this.album = album;
        this.artwork = artwork;
        this.durationMs = durationMs;
        if (nativeActive()) return;
        applyMetadataToSession();
        refreshNotification();
    }

    /** A cover that finished downloading. Does not touch title, artist, album
     *  or duration, so a fetch for a track the user already skipped cannot
     *  paint that track's name over the one that's playing. */
    public void updateArtwork(Bitmap artwork) {
        this.artwork = artwork;
        if (nativeActive()) return;
        applyMetadataToSession();
        refreshNotification();
    }

    /** Called by MediaSessionPlugin whenever JS reports a play/pause/seek. */
    public void updatePlaybackState(boolean playing, long positionMs, float speed, boolean shuffle, String repeat) {
        // Only a real start clears it: JS's periodic "still playing" push can
        // land just after the disconnect, before its own pause has.
        if (playing && !this.isPlaying) resumeOnReconnect = false;
        this.isPlaying = playing;
        this.positionMs = positionMs;
        this.speed = speed;
        this.shuffle = shuffle;
        this.repeat = repeat;
        // The WebView started playing on its own (the user pressed play in
        // the app): it owns the session now, and the fallback player stops.
        if (playing && nativeActive()) {
            mainHandler.post(() -> { if (nativeActive()) nativePlayer.release(); });
            return;
        }
        if (nativeActive()) return;
        applyStateToSession();
        refreshNotification();
    }

    // ── Session + notification ──────────────────────────────────────────────

    private boolean shownPlaying() { return nativeActive() ? nativePlayer.isPlaying() : isPlaying; }

    private void applyMetadataToSession() {
        boolean n = nativeActive();
        MediaMetadataCompat.Builder b = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, n ? nativePlayer.title() : title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, n ? nativePlayer.artist() : artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, n ? nativePlayer.album() : album)
            .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, n ? nativeArtwork : artwork)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, n ? nativePlayer.durationMs() : durationMs);
        mediaSession.setMetadata(b.build());
    }

    private void applyStateToSession() {
        boolean n = nativeActive();
        long actions = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_STOP | PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID
            | PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH | PlaybackStateCompat.ACTION_SET_SHUFFLE_MODE
            | PlaybackStateCompat.ACTION_SET_REPEAT_MODE;
        boolean playing = n ? nativePlayer.isPlaying() : isPlaying;
        if (playing) errorMessage = null;
        int state;
        if (n && nativePlayer.isBuffering()) state = PlaybackStateCompat.STATE_BUFFERING;
        else state = playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
        long pos = n ? nativePlayer.positionMs() : positionMs;
        float rate = n ? (nativePlayer.isRadio() || !nativePlayer.isPlaying() ? 0f : 1f) : speed;
        PlaybackStateCompat.Builder b = new PlaybackStateCompat.Builder().setActions(actions);
        if (errorMessage != null && !playing) {
            // Shown by the car in place of the player while nothing plays.
            b.setState(PlaybackStateCompat.STATE_ERROR, pos, 0f)
             .setErrorMessage(PlaybackStateCompat.ERROR_CODE_APP_ERROR, errorMessage);
        } else {
            b.setState(state, pos, rate);
        }
        mediaSession.setPlaybackState(b.build());
        boolean sh = n ? nativePlayer.isShuffle() : shuffle;
        String rp = n ? nativePlayer.repeatMode() : repeat;
        mediaSession.setShuffleMode(sh ? PlaybackStateCompat.SHUFFLE_MODE_ALL : PlaybackStateCompat.SHUFFLE_MODE_NONE);
        mediaSession.setRepeatMode("one".equals(rp) ? PlaybackStateCompat.REPEAT_MODE_ONE
            : "all".equals(rp) ? PlaybackStateCompat.REPEAT_MODE_ALL : PlaybackStateCompat.REPEAT_MODE_NONE);
    }

    /** NativePlayer is playing with nobody having started the service:
     *  start it, so Android keeps the process up once the car lets go. */
    private void startSelf() {
        if (foreground) return;
        try {
            ContextCompat.startForegroundService(this, new Intent(this, PlaybackService.class));
        } catch (RuntimeException e) {
            // Android 12+ refuses to start a foreground service from the
            // background outside its exemptions. Android Auto's binding
            // keeps the process up while the car is connected anyway.
        }
    }

    private void goForeground() {
        try {
            Notification notification = buildNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foreground = true;
        } catch (RuntimeException e) {
            // ForegroundServiceStartNotAllowedException (API 31+): see startSelf.
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Playback controls");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        }
    }

    private void refreshNotification() {
        // Only a started (foreground) service has a notification to update;
        // a service Android Auto merely bound shows none.
        if (!foreground) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIFICATION_ID, buildNotification());
    }

    private Notification buildNotification() {
        boolean n = nativeActive();
        boolean playing = shownPlaying();
        String shownTitle = n ? nativePlayer.title() : title;
        String shownArtist = n ? nativePlayer.artist() : artist;
        String shownAlbum = n ? nativePlayer.album() : album;
        Bitmap shownArt = n ? nativeArtwork : artwork;

        Intent openApp = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 0, openApp, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent playPausePI = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, playing ? PlaybackStateCompat.ACTION_PAUSE : PlaybackStateCompat.ACTION_PLAY
        );
        PendingIntent nextPI = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT
        );
        PendingIntent prevPI = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
        );
        PendingIntent stopPI = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_STOP
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(shownTitle.isEmpty() ? getString(R.string.app_name) : shownTitle)
            .setContentText(shownArtist)
            .setSubText(shownAlbum.isEmpty() ? null : shownAlbum)
            .setLargeIcon(shownArt)
            .setContentIntent(contentIntent)
            .setDeleteIntent(stopPI)
            .setOnlyAlertOnce(true)
            // Dismissible by a swipe while paused (matches most media apps'
            // convention), pinned in place while actually playing.
            .setOngoing(playing)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(android.R.drawable.ic_media_previous, "Previous", prevPI)
            .addAction(
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play",
                playPausePI
            )
            .addAction(android.R.drawable.ic_media_next, "Next", nextPI)
            .setStyle(new MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2)
                .setShowCancelButton(true)
                .setCancelButtonIntent(stopPI));
        return builder.build();
    }
}
