package com.juicewrldapi.player;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;

import androidx.annotation.Nullable;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;

import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Downloads cover art natively: the notification (MediaSessionPlugin), the
 * Android Auto browse tree (CarArtProvider) and the car fallback player all
 * need covers the WebView can't hand over (the art CDN sends no CORS headers,
 * and with no WebView there is nobody to ask). Blocking; call off the main
 * thread.
 */
final class ArtworkLoader {
    private ArtworkLoader() {}

    private static final int TIMEOUT_MS = 8000;
    private static final int MAX_BYTES = 8 * 1024 * 1024;

    @Nullable
    static Bitmap fetchBitmap(String url) {
        byte[] bytes = fetchBytes(url);
        if (bytes == null) return null;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    }

    @Nullable
    static byte[] fetchBytes(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", "Unreleased-Android");
            if (conn.getResponseCode() / 100 != 2) return null;
            try (InputStream in = conn.getInputStream()) {
                return readAll(in);
            }
        } catch (Exception e) {
            // Android's built-in HttpURLConnection (com.android.okhttp, an
            // old bundled fork, not real OkHttp3) tries whichever address DNS
            // returns first and gives up on that one attempt; it has none of
            // Chromium's Happy-Eyeballs fallback. Networks with a broken IPv6
            // route (the emulator, some carriers and routers) then fail on the
            // AAAA record although the A record works. Retry once over IPv4.
            try {
                return fetchViaIPv4(url);
            } catch (Exception e2) {
                return null;
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            body.write(buf, 0, n);
            if (body.size() > MAX_BYTES) throw new IOException("cover too large");
        }
        return body.toByteArray();
    }

    /** Connects to an explicit IPv4 address for the host but keeps TLS SNI
     *  and hostname verification against the real hostname, through
     *  SSLSocketFactory's createSocket(Socket, host, port, autoClose), which
     *  wraps an already-connected socket. Art URLs are always https. */
    private static byte[] fetchViaIPv4(String urlStr) throws Exception {
        URL url = new URL(urlStr);
        if (!"https".equals(url.getProtocol())) throw new IOException("https only");
        String host = url.getHost();
        int port = url.getPort() == -1 ? url.getDefaultPort() : url.getPort();
        String path = url.getFile().isEmpty() ? "/" : url.getFile();

        InetAddress ipv4 = null;
        for (InetAddress addr : InetAddress.getAllByName(host)) {
            if (addr instanceof Inet4Address) { ipv4 = addr; break; }
        }
        if (ipv4 == null) throw new IOException("no IPv4 address for " + host);

        Socket raw = new Socket();
        raw.connect(new InetSocketAddress(ipv4, port), TIMEOUT_MS);
        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        try (SSLSocket ssl = (SSLSocket) factory.createSocket(raw, host, port, true)) {
            ssl.setSoTimeout(TIMEOUT_MS);
            ssl.startHandshake();
            if (!javax.net.ssl.HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ssl.getSession())) {
                throw new IOException("hostname mismatch for " + host);
            }

            OutputStream out = ssl.getOutputStream();
            String request = "GET " + path + " HTTP/1.1\r\n"
                + "Host: " + host + "\r\n"
                + "Connection: close\r\n"
                + "User-Agent: Unreleased-Android\r\n\r\n";
            out.write(request.getBytes("UTF-8"));
            out.flush();

            InputStream in = ssl.getInputStream();
            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b, p1 = -1, p2 = -1, p3 = -1;
            while ((b = in.read()) != -1) {
                headerBuf.write(b);
                if (p3 == '\r' && p2 == '\n' && p1 == '\r' && b == '\n') break;
                p3 = p2; p2 = p1; p1 = b;
                if (headerBuf.size() > 64 * 1024) throw new IOException("header too large");
            }
            String statusLine = headerBuf.toString("UTF-8").split("\r\n", 2)[0];
            if (!statusLine.contains(" 200 ")) throw new IOException("HTTP " + statusLine);

            // "Connection: close": the server closing the socket ends the
            // body, whatever Content-Length or chunking says.
            return readAll(in);
        }
    }
}
