package com.juicewrldapi.player;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Hands cover art to Android Auto. The car only loads browse-item artwork from
 * content:// (or android.resource://) URIs, never http, so every cover in the
 * browse tree goes through here: {@link #uriFor} swaps a cover's https URL for
 * content://&lt;pkg&gt;.carart/&lt;hash&gt;, and {@link #openFile} downloads it
 * once into the cache folder.
 *
 * Exported, because Android Auto is another app. It only ever serves URLs the
 * browse tree itself registered in this process: any other hash is "not found",
 * so another app can't use it to make this one fetch arbitrary URLs.
 */
public class CarArtProvider extends ContentProvider {

    private static final ConcurrentHashMap<String, String> urls = new ConcurrentHashMap<>();
    private static final int MAX_CACHED = 400;

    /** A content URI for an http(s) cover, or null when there's none. */
    @Nullable
    static Uri uriFor(Context ctx, @Nullable String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return null;
        String key = hash(url);
        if (key == null) return null;
        urls.put(key, url);
        return new Uri.Builder().scheme("content").authority(ctx.getPackageName() + ".carart").appendPath(key).build();
    }

    @Nullable
    private static String hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-1").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public boolean onCreate() { return true; }

    @Nullable
    @Override
    public ParcelFileDescriptor openFile(@NonNull Uri uri, @NonNull String mode) throws FileNotFoundException {
        Context ctx = getContext();
        String key = uri.getLastPathSegment();
        if (ctx == null || key == null || !key.matches("[0-9a-f]{40}")) throw new FileNotFoundException();
        File dir = new File(ctx.getCacheDir(), "carart");
        File file = new File(dir, key);
        if (!file.exists()) {
            String url = urls.get(key);
            if (url == null) throw new FileNotFoundException();
            byte[] bytes = ArtworkLoader.fetchBytes(url);
            if (bytes == null || bytes.length == 0) throw new FileNotFoundException();
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            try {
                AtomicJson.writeBytes(file, bytes);
            } catch (IOException e) {
                throw new FileNotFoundException();
            }
            trim(dir);
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    /** Keeps the folder to the most recently written covers. */
    private static void trim(File dir) {
        File[] files = dir.listFiles();
        if (files == null || files.length <= MAX_CACHED) return;
        java.util.Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (int i = 0; i < files.length - MAX_CACHED; i++) {
            //noinspection ResultOfMethodCallIgnored
            files[i].delete();
        }
    }

    @Nullable
    @Override
    public String getType(@NonNull Uri uri) { return "image/*"; }

    @Nullable
    @Override
    public Cursor query(@NonNull Uri uri, @Nullable String[] projection, @Nullable String selection,
                        @Nullable String[] selectionArgs, @Nullable String sortOrder) { return null; }

    @Nullable
    @Override
    public Uri insert(@NonNull Uri uri, @Nullable ContentValues values) { return null; }

    @Override
    public int delete(@NonNull Uri uri, @Nullable String selection, @Nullable String[] selectionArgs) { return 0; }

    @Override
    public int update(@NonNull Uri uri, @Nullable ContentValues values, @Nullable String selection,
                      @Nullable String[] selectionArgs) { return 0; }
}
