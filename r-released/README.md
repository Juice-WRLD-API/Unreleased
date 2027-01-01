# Unreleased Lite (r-released)

By [juiceweird](https://github.com/juiceweird). Contributor: [OpenAI Codex](https://openai.com/codex/).

A native Windows music player for the Juice WRLD catalog and community archive. It comes with the Windows version of Unreleased, which opens it in its place when **Settings → App → Use the Lite version** is on. `r-released.exe` also runs by itself. The player uses standard Windows controls, WinHTTP and Windows Media Foundation.

## Listening

- Choose **Discography** to browse songs and versions. Type to filter title, artist, aliases, era or category. Press **Enter** in the search field to include server-side lyric matches.
- Choose **Community** for published fan edits, **Albums** for release tracklists, or **Files** to browse the compilation and community file trees.
- Double-click a playable row to start a queue from the current results. Right-click a row or open **Track actions** beside search for queueing, likes, playlists, and offline saves. In the queue and local playlists, the same menu provides ordering.
- Use **Library → Library tools → Add audio file** or **Scan local folder**, or drop audio files and folders onto the window. Local lyrics can be supplied as same-name `.lrc` and `.txt` files.
- Use **Save offline** for a stream, or **Library tools → Save current playlist offline** for an album or playlist. Existing downloads play automatically when the same track is opened again.
- Use **999 FM** for live radio, **Lyrics** for a plain or timed transcript, and **Wrapped** for local play counts.

## Accounts and playlists

Use **Settings → Sign in with Discord** to open the Unreleased player website in your default browser. Finish signing in there and go back to the app when prompted. The website sends it a one-time code that only this app can trade for a session, never the session itself. When Unreleased starts Lite, it passes the same kind of code on, so you are signed in already. The app saves your session using Windows encryption and restores it at launch to load your cloud playlists and likes. Use **Settings → Sign out** to remove the saved session from this PC and end it on the server.

Right-click a song or open **Track actions → Add to playlist**. Pick an existing playlist or choose **New playlist…** to create a local playlist with that song. For catalog songs and supported archive tracks, picking a **Cloud ·** playlist adds the track to your signed-in account. Files that exist only on this PC can be added to local playlists.

Use **Playlists** to open Liked Songs, browse playlist covers, import a playlist or create one. Use **Library tools** inside a playlist to export it. **Profile** shows recently played tracks, play counts and playlists. Reordering and removing tracks are available for local playlists. Likes, recent plays and listening stats are stored locally. The app stores its state, catalog cache, and saved audio in `%LOCALAPPDATA%\r-released`.

The sidebar and overview pages use a subset of [Lucide icons](assets/LUCIDE-LICENSE.txt).

## Desktop controls

- **Ctrl+F** focuses search.
- **Space** toggles playback from the song list.
- **Ctrl+Left / Ctrl+Right** switch tracks.
- **Shift+L** toggles lyrics outside text fields.
- **F5** refreshes the current online section.
- The Windows media controls display the current track and artist and support play, pause, stop, and skipping tracks once playback starts.
- The **View** menu provides a mini player and tray mode. Right-click the tray icon for playback controls.
- The queue button in the player bar opens the queue in a side panel. Double-click a track to play it, or right-click to reorder or remove it.
- Click or drag the timeline to seek. While dragging, the time shows where playback will resume when you let go.
- Click or drag the volume slider, or scroll over it or the speaker. Click the speaker to mute or restore the previous volume.
- Closing the player saves the track, position, original playlist or archive folder, queue order, shuffle and repeat. The next launch opens paused. Press Play to resume. Live 999 FM broadcasts have no saved timestamp.

## Discord Rich Presence

With Discord desktop open, click **View → Discord presence: off** to enable sharing. Click the same menu item again to disable it. The preference is saved in the main player profile. Sharing starts off for new profiles and upgrades from versions without this setting.

While a track plays, the player sends Discord a **Listening to Unreleased Lite** activity with its title, artist, public cover art where available, and elapsed time. Local song titles can be visible. Local file paths and player credentials are not sent. The cover label uses the era or public archive folder. Live 999 FM shows the current track without an elapsed timer. Pausing, stopping, disabling sharing or exiting clears the activity.

**Waiting** means a connection or acknowledgement is pending. **Live** means Discord acknowledged the activity. Visibility and the final card layout depend on Discord and the account’s activity settings.

Audio format support depends on the installed Windows codecs. Discography entries without a published audio file may still have a separately available session edit. The player attempts to match those on demand, and the Files and Community screens can be browsed directly.

## Starting it from another app

| Argument | What it does |
|---|---|
| `--activate` | Brings a running copy forward. Exit code 1 when there is none |
| `--unreleased=<path>` | The full app's exe. Settings then offers **Switch to full version**, which starts it with `--full-version` |
| `--handoff` | Signs in with `{"code", "verifier"}` read from stdin |

## Build

Use a current Rust toolchain on Windows 10 or 11. For the GNU Windows target, place MinGW-w64 binutils (including `dlltool.exe` and `as.exe`) and the GCC linker on PATH. The MSVC Rust target uses the Visual Studio C++ Build Tools and Windows SDK, and links the C runtime in, so the exe needs nothing installed. Unreleased's own builds run `npm run build:lite` in the folder above, which puts it in `build/lite/`.

```powershell
cargo build --release --locked
cargo test --locked
cargo test --locked public_catalog_archive_community_albums_and_radio -- --ignored
```

`build.rs` puts the icon and version details from `r-released.rc` in the exe. The Discord card is defined in `src/discord.rs` by `DISPLAY_NAME` and `Snapshot::activity`. The default public application ID is from [Unreleased](https://github.com/Juice-WRLD-API/Unreleased/blob/app/electron/discordRpc.js). To use a separate registration, set `R_RELEASED_DISCORD_APP_ID` before compiling and upload a fallback image with key `logo`.

The [Unreleased desktop repository](https://github.com/Juice-WRLD-API/Unreleased/tree/app) and its public API usage informed this implementation.
