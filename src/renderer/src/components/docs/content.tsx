import { useMemo } from 'react'
import { ExternalLink } from 'lucide-react'
import { Pre, Table } from './shared'
import { DocsSearchContext, type DocsSearchValue } from './searchContext'
import { usePrimitives } from './primitivesContext'

// ─── Tab content ──────────────────────────────────────────────────────────────
// Single source of truth for API docs content. Desktop and mobile both
// render this, supplying their own Code/Section/Endpoint/MethodPath via
// DocsPrimitivesProvider so touch vs. hover chrome stays platform-specific
// without duplicating the actual documentation text.

function OverviewTab() {
  const { Code, Section, Endpoint, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Introduction">
        <p className="text-sm text-text-secondary leading-relaxed">
          The Juice WRLD API gives programmatic access to the largest Juice WRLD music database: over 2,700
          catalogued songs, unreleased tracks, file browsing, and rich metadata. Public read endpoints need
          no API key.
        </p>
        <div className="flex items-center gap-2 mt-2">
          <span className="text-xs text-text-muted">Base URL</span>
          <Code>https://juicewrldapi.com/juicewrld</Code>
        </div>
        <a
          href="https://juicewrldapi.com/api-docs"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
        >
          Open live API docs <ExternalLink size={11} />
        </a>
      </Section>

      <Section title="Index & Health Check">
        <MethodPath method="GET" path={`/`} />
        <p className="text-xs text-text-muted mb-2">API index. Absolute URIs to the major collections, useful as a quick sanity check or a starting point for API explorers.</p>
        <Pre>{`{
  "artists": "https://…/juicewrld/artists/",
  "albums": "https://…/juicewrld/albums/",
  "songs": "https://…/juicewrld/songs/",
  "versions": "https://…/juicewrld/versions/",
  "eras": "https://…/juicewrld/eras/",
  "stats": "https://…/juicewrld/stats/",
  "categories": "https://…/juicewrld/categories/"
}`}</Pre>
        <MethodPath method="GET" path={`/health/`} className="mt-3" />
        <p className="text-xs text-text-muted">Liveness check. <Code>{'{ "status": "ok" }'}</Code>, nothing else.</p>
      </Section>

      <Section title="Endpoint Overview">
        <div className="divide-y divide-[var(--border)]">
          <Endpoint method="GET" path="/" description="API index with links to the major collections" />
          <Endpoint method="GET" path="/health/" description="Health check" />
          <Endpoint method="GET" path="/artists/" description="List artists" />
          <Endpoint method="GET" path="/artists/{id}/" description="Single artist by ID" />
          <Endpoint method="GET" path="/albums/" description="List albums" />
          <Endpoint method="GET" path="/albums/{id}/" description="Single album by ID" />
          <Endpoint method="GET" path="/songs/" description="List, filter, search and paginate songs" />
          <Endpoint method="GET" path="/songs/{id}/" description="Single song by internal ID" />
          <Endpoint method="GET" path="/categories/" description="Available category values with labels" />
          <Endpoint method="GET" path="/eras/" description="All eras, paginated (34 total, 20 per page)" />
          <Endpoint method="GET" path="/eras/{id}/" description="Single era by ID" />
          <Endpoint method="GET" path="/stats/" description="Database-wide counts by category and era" />
          <Endpoint method="GET" path="/playable_songs/" description="Every song that has a file attached: id, name, path" />
          <Endpoint method="GET" path="/radio/random/" description="Random playable song with full metadata" />
          <Endpoint method="GET" path="/radio/live/" description="Live 999 FM station state: now playing, votes, listeners" />
          <Endpoint method="GET" path="/radio/library/" description="Track list backing the live station, grouped by era" />
          <Endpoint method="GET" path="/radio/stream.mp3" description="Live radio MP3 stream (WebSocket /ws/radio/ carries the same audio + metadata)" />
          <Endpoint method="GET" path="/files/channels/" description="List active comp channels (public)" />
          <Endpoint method="GET" path="/files/browse/" description="Browse the file system" />
          <Endpoint method="GET" path="/files/list-all/" description="Flat listing of every file in a comp channel" />
          <Endpoint method="GET" path="/files/info/" description="Metadata for a single file" />
          <Endpoint method="GET" path="/files/cover-art/" description="Cover art image for an audio file" />
          <Endpoint method="GET" path="/files/thumbnail/" description="Thumbnail image for a file" />
          <Endpoint method="GET" path="/files/download/" description="Stream/download audio, supports Range requests" />
          <Endpoint method="GET" path="/files/download-compressed/" description="Transcoded MP3 stream at a chosen bitrate" />
          <Endpoint method="GET" path="/files/image-thumbnail/" description="Resized JPEG thumbnail for an image file" />
          <Endpoint method="GET" path="/versions/" description="All song-version rows (bulk mode via ?all=true)" />
          <Endpoint method="GET" path="/versions/{song_id}/" description="Version rows for one song, if linked" />
          <Endpoint method="GET" path="/versions/{song_id}/{id}/" description="A single version row by its own ID" />
          <Endpoint method="POST" path="/versions/{song_id}/" description="Link a song into a version group (trusted)" />
          <Endpoint method="PATCH" path="/versions/{song_id}/{id}/" description="Update a song's version label/title/group (trusted)" />
          <Endpoint method="POST" path="/playlists/share/" description="Create a public shared playlist link" />
          <Endpoint method="GET" path="/playlists/shared/{share_id}/" description="Fetch a shared playlist by ID" />
          <Endpoint method="POST" path="/plays/" description="Record a play event (no auth required)" />
          <Endpoint method="GET" path="/plays/stats/" description="Site-wide play stats: top songs, albums, eras, recent plays" />
          <Endpoint method="GET" path="/plays/top-songs/" description="Song chart: range=7d|30d|all, sort=plays|likes, era; plays, minutes, listeners, rank movement" />
          <Endpoint method="GET" path="/heardle/leaderboard/" description="Heardle leaderboards: streak, today, versus" />
          <Endpoint method="GET" path="/heardle/clip/" description="Signed Heardle audio clip (HMAC round token, not a user token)" />
          <Endpoint method="GET" path="/feeds/tracker.rss" description="RSS feed of approved song edits" />
          <Endpoint method="GET" path="/feeds/comp.rss" description="RSS feed of comp file commits" />
          <Endpoint method="GET" path="/feeds/tracker.json" description="JSON feed of approved song edits" />
          <Endpoint method="GET" path="/feeds/comp.json" description="JSON feed of comp file commits" />
          <Endpoint method="GET" path="/cover/{name}" description="Static cover art image by filename" />
          <Endpoint method="GET" path="/media/{path}" description="Static media file (news covers, attachments, etc.)" />
          <Endpoint method="GET" path="/accounts/account/me/" description="Current user info (public-facing), incl. per-song preferences + playlist folders" />
          <Endpoint method="PATCH" path="/accounts/account/me/" description="Update display_name, user_preferences (custom titles, covers, default version, playcounts), user_settings (muted users, theme), and/or playlist_folders" />
          <Endpoint method="GET" path="/accounts/me/" description="Current user with role, for editor/admin dashboards" />
          <Endpoint method="POST" path="/feedback/" description="Submit API feedback (no auth)" />
          <Endpoint method="GET" path="/feedback/" description="List submitted feedback (requires auth)" />
          <Endpoint method="POST" path="/reports/" description="Report wrong info on a song (no auth)" />
          <Endpoint method="GET" path="/reports/" description="List song reports (editor+)" />
          <Endpoint method="PATCH" path="/reports/{id}/" description="Review a song report (trusted)" />
          <Endpoint method="GET" path="/accounts/donor/files/" description="List donor cloud files + quota (donor only, 1 GB)" />
          <Endpoint method="POST" path="/accounts/donor/files/upload/" description="Upload an audio/image file to donor storage (donor only)" />
          <Endpoint method="PATCH" path="/accounts/donor/files/{file_id}/" description="Rename a donor file or toggle its share link" />
          <Endpoint method="GET" path="/accounts/donor/shared/{share_token}/" description="Download a shared donor file (no auth)" />
          <Endpoint method="POST" path="/accounts/logout/" description="Invalidate the current token" />
          <Endpoint method="GET" path="/accounts/application/?type=artist" description="Fetch your artist folder application (editor and contributor applications are closed: 410)" />
          <Endpoint method="POST" path="/accounts/application/" description="Apply for an artist cover folder" />
          <Endpoint method="GET" path="/accounts/editor/proposals/" description="List your own edit proposals (paginated summaries, limit/offset)" />
          <Endpoint method="POST" path="/accounts/editor/proposals/" description="Submit an edit proposal (anyone signed in)" />
          <Endpoint method="GET" path="/accounts/editor/proposals/{id}/" description="Fetch a single proposal by id, any status" />
          <Endpoint method="PATCH" path="/accounts/editor/proposals/{id}/" description="Edit a pending proposal" />
          <Endpoint method="DELETE" path="/accounts/editor/proposals/{id}/" description="Withdraw a proposal" />
          <Endpoint method="POST" path="/accounts/editor/proposals/batch/" description="Submit many edit proposals as one batch (JSON)" />
          <Endpoint method="POST" path="/accounts/editor/proposals/batch/withdraw/" description="Withdraw a batch, or a list of your pending proposals" />
          <Endpoint method="GET" path="/accounts/editor/leaderboard/" description="Editor approved-count leaderboard with badges" />
          <Endpoint method="GET" path="/accounts/contributor/proposals/" description="List your own comp-file proposals (contributor+)" />
          <Endpoint method="POST" path="/accounts/contributor/proposals/" description="Submit a comp-file proposal (multipart, contributor+)" />
          <Endpoint method="PATCH" path="/accounts/contributor/proposals/{id}/" description="Edit a pending comp-file proposal (multipart)" />
          <Endpoint method="DELETE" path="/accounts/contributor/proposals/{id}/" description="Withdraw a comp-file proposal" />
          <Endpoint method="POST" path="/accounts/contributor/proposals/upload/stage/" description="Stage many small files in one multipart request, get an upload_id each" />
          <Endpoint method="POST" path="/accounts/contributor/proposals/batch/" description="Submit many comp-file proposals as one ordered batch (JSON)" />
          <Endpoint method="POST" path="/accounts/contributor/proposals/batch/withdraw/" description="Withdraw a batch, or a list of your pending comp-file proposals" />
          <Endpoint method="POST" path="/accounts/admin/proposals/batch/review/" description="Approve/reject a batch or list of edit proposals (admin/manager)" />
          <Endpoint method="POST" path="/accounts/admin/proposals/batch/reverse/" description="Reverse a batch or list of approved edit proposals (admin/manager)" />
          <Endpoint method="GET" path="/accounts/admin/comp-proposals/" description="List all comp-file proposals (admin)" />
          <Endpoint method="POST" path="/accounts/admin/comp-proposals/{id}/review/" description="Approve/reject a comp-file proposal (admin)" />
          <Endpoint method="POST" path="/accounts/admin/comp-proposals/{id}/reverse/" description="Reverse an approved comp-file proposal (admin)" />
          <Endpoint method="GET" path="/accounts/admin/comp-proposals/{id}/staging/" description="Download the staged file for review (admin)" />
          <Endpoint method="POST" path="/accounts/admin/comp-proposals/batch/review/" description="Approve/reject a batch or list of comp-file proposals, in order (admin/manager)" />
          <Endpoint method="POST" path="/accounts/admin/comp-proposals/batch/reverse/" description="Reverse a batch or list of approved comp-file proposals, newest first (admin/manager)" />
          <Endpoint method="GET" path="/accounts/admin/comp-files/{filepath}/history/" description="Revision history for a compilation file (admin)" />
          <Endpoint method="GET" path="/accounts/admin/channels/" description="List all comp channels, incl. inactive (admin)" />
          <Endpoint method="POST" path="/accounts/admin/channels/" description="Create a comp channel (admin)" />
          <Endpoint method="PATCH" path="/accounts/admin/channels/{id}/" description="Rename/describe/reactivate a comp channel (admin)" />
          <Endpoint method="DELETE" path="/accounts/admin/channels/{id}/" description="Deactivate a comp channel (admin)" />
          <Endpoint method="GET" path="/accounts/admin/channels/{id}/members/" description="List a comp channel's per-user role memberships (admin)" />
          <Endpoint method="POST" path="/accounts/admin/channels/{id}/members/" description="Set a user's editor/contributor/manager flags for a comp channel (admin)" />
          <Endpoint method="GET" path="/accounts/admin/eras/" description="List all eras, ordered by name (admin)" />
          <Endpoint method="POST" path="/accounts/admin/eras/" description="Create an era (admin)" />
          <Endpoint method="PATCH" path="/accounts/admin/eras/{id}/" description="Update an era (admin)" />
          <Endpoint method="DELETE" path="/accounts/admin/eras/{id}/" description="Delete an era (admin)" />
          <Endpoint method="GET" path="/accounts/admin/albums/" description="List all albums, ordered by title, nested artist (admin)" />
          <Endpoint method="POST" path="/accounts/admin/albums/" description="Create an album, optionally with a tracklist (admin)" />
          <Endpoint method="PATCH" path="/accounts/admin/albums/{id}/" description="Update an album; sending songs[] replaces the tracklist (admin)" />
          <Endpoint method="DELETE" path="/accounts/admin/albums/{id}/" description="Delete an album (admin)" />
          <Endpoint method="GET" path="/news/" description="Paginated news feed. Filter: ?channel=, sort: ?ordering=" />
          <Endpoint method="GET" path="/news/{id}/" description="Single news post" />
          <Endpoint method="POST" path="/news/" description="Create a news post (is_news or admin)" />
          <Endpoint method="PATCH" path="/news/{id}/" description="Edit a news post (own post only unless admin)" />
          <Endpoint method="DELETE" path="/news/{id}/" description="Delete a news post (own post only unless admin)" />
          <Endpoint method="GET" path="/news/channels/" description="List news channels" />
          <Endpoint method="POST" path="/news/channels/" description="Create a news channel (admin)" />
          <Endpoint method="PATCH" path="/news/channels/{slug}/" description="Rename/describe a news channel (admin)" />
          <Endpoint method="DELETE" path="/news/channels/{slug}/" description="Delete a news channel, only if empty (admin)" />
          <Endpoint method="POST" path="/news/uploads/" description="Upload a post attachment (multipart, ≤25MB, is_news or admin)" />
          <Endpoint method="GET" path="/news/attachments/{id}/stream/" description="Stream/download a hosted attachment" />
          <Endpoint method="GET" path="/library/favorites/" description="List personal favorites (any logged-in user)" />
          <Endpoint method="POST" path="/library/favorites/" description="Add a favorite" />
          <Endpoint method="DELETE" path="/library/favorites/{song_id}/" description="Remove a favorite" />
          <Endpoint method="GET" path="/library/playlists/" description="List personal playlists" />
          <Endpoint method="POST" path="/library/playlists/" description="Create a personal playlist" />
          <Endpoint method="GET" path="/library/playlists/{id}/" description="Get a personal playlist with tracks" />
          <Endpoint method="PATCH" path="/library/playlists/{id}/" description="Update name, description, cover, visibility, track order" />
          <Endpoint method="DELETE" path="/library/playlists/{id}/" description="Delete a personal playlist" />
          <Endpoint method="POST" path="/library/playlists/{id}/items/" description="Add one entry or bulk catalogue songs (song_ids); returns the new item(s), not the full playlist" />
          <Endpoint method="DELETE" path="/library/playlists/{id}/items/{song_id}/" description="Remove a song from a playlist" />
          <Endpoint method="DELETE" path="/library/playlists/{id}/entries/{item_id}/" description="Remove any playlist entry by its id" />
          <Endpoint method="GET" path="/library/playlists/public/{id}/" description="Fetch a playlist marked public (no auth required)" />
        </div>
      </Section>

      <Section title="Songs Object: Full Shape">
        <Pre>{`{
  "id": 1,
  "public_id": 123,
  "name": "Song Title",
  "original_key": "Original JSON Key",
  "category": "released|unreleased|unsurfaced|recording_session",
  "path": "Compilation/folder/song.mp3",
  "era": {
    "id": 1,
    "name": "Era Name",
    "description": "Era Description",
    "time_frame": "Time Period",
    "play_count": 0
  },
  "track_titles": ["Title 1", "Title 2"],
  "credited_artists": "Artist Names",
  "producers": "Producer Names",
  "engineers": "Engineer Names",
  "recording_locations": "Studio Locations",
  "record_dates": "Recording Dates",
  "length": "3:59",
  "bitrate": "Bitrate Info",
  "bpm": 140,
  "key": "C# Minor",
  "additional_information": "Extra Info",
  "file_names": "File Name(s)",
  "instrumentals": "Instrumental beat name",
  "instrumental_names": "Instrumental track names",
  "preview_date": "Preview Date",
  "release_date": "Release Date",
  "dates": "Additional Dates",
  "session_titles": "Session Titles",
  "session_tracking": "Session Tracking",
  "notes": "Internal notes",
  "groupbuy_info": {
    "additional_info": "",
    "price": "",
    "start_date": "",
    "end_date": "",
    "blind": false,
    "finished": false,
    "surfaced_with_og": false
  },
  "lyrics": "Song Lyrics",
  "synced_lyrics": "Timestamped lyrics (karaoke-style)",
  "album": "Album Name",
  "snippets": [],
  "date_leaked": "Leak Date",
  "leak_type": "Leak Type",
  "image_url": "/assets/era-image.webp",
  "version_title": "Version label (only with ?versions=true on /songs/)",
  "versions": []
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>image_url</Code> is relative; prepend <Code>https://juicewrldapi.com</Code> before use.
        </p>
        <p className="text-xs text-text-muted">
          <Code>version_title</Code> and <Code>versions</Code> are omitted unless the request includes <Code>?versions=true</Code>. See the <Code>/songs/</Code> params below.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">
          <Code>synced_lyrics</Code>: no separate param, no opt-in flag
        </p>
        <p className="text-xs text-text-muted">
          Unlike <Code>version_title</Code>/<Code>versions</Code> above, <Code>synced_lyrics</Code> is a plain field
          on the song object like <Code>lyrics</Code>. It comes back on every request that returns a song (list,
          detail, radio, live); no query param requests it. It&apos;s <Code>null</Code> when the song
          has no synced lyrics.
        </p>
        <p className="text-xs text-text-muted">
          Format is <span className="font-semibold text-text-primary">LRC</span>: one timestamp per line,{' '}
          <Code>[mm:ss.xx]</Code> (also accepts <Code>[mm:ss:xx]</Code>), text after the bracket:
        </p>
        <Pre>{`[00:12.50]First line
[00:15.80]Second line
[00:19.10](ad-lib) Next line`}</Pre>
        <p className="text-xs text-text-muted">
          A line can carry more than one timestamp (repeats the same text at each). Parenthesized runs like{' '}
          <Code>(ad-lib)</Code> are a convention this app renders dimmer, not part of the LRC spec itself.
        </p>
      </Section>
    </div>
  )
}

function SongsTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="List & Search (GET /songs/)">
        <p className="text-sm text-text-secondary">Paginated song list with rich filtering. All params are optional.</p>
        <Table
          headers={['Param', 'Type', 'Description']}
          rows={[
            [<Code>page</Code>, 'number', 'Page number (default: 1)'],
            [<Code>page_size</Code>, 'number', 'Results per page (default: 20)'],
            [<Code>category</Code>, 'string', <><Code>released</Code>, <Code>unreleased</Code>, <Code>unsurfaced</Code>, <Code>recording_session</Code></>],
            [<Code>era</Code>, 'string', 'Era abbreviation, e.g. "GB&GR", "DRFL", "WOD", "OUT", "POST". Use the name from /eras/'],
            [<Code>search</Code>, 'string', 'Search names, artists, track titles (normalizes special chars, so "dont" matches "don\'t")'],
            [<Code>searchall</Code>, 'string', 'Search names, artists, producers, track titles'],
            [<Code>lyrics</Code>, 'string', 'Full-text search within lyrics content'],
            [<Code>all</Code>, 'string', <>&quot;true&quot; returns the <span className="font-semibold text-text-primary">entire catalogue in one response</span> as a plain array. There's no pagination envelope, and <Code>page</Code>/<Code>page_size</Code> are ignored. It's ~2,500 songs, so use it for whole-dataset work (calendars, grouping, offline seeding), not for lists a user scrolls.</>],
            [<Code>file_names_array</Code>, 'string', '"true" to return file_names as array instead of string'],
            [<Code>omit</Code>, 'string', <>Field names to drop from every row, comma- or semicolon-separated (<Code>omit=lyrics,synced_lyrics</Code>). <span className="font-semibold text-text-primary">Only honoured with <Code>all=true</Code></span>; paged and search responses ignore it. Dropping the two lyrics fields cuts the whole catalogue from ~13 MB to ~3.5 MB. Omitted fields are absent from the row, not <Code>null</Code>.</>],
            [<Code>versions</Code>, 'string', <>"true" to add <Code>version_title</Code> and a <Code>versions</Code> array to each song. Collection endpoint only; <Code>{'/songs/{id}/'}</Code> ignores it.</>],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-2">Response shape:</p>
        <Pre>{`{
  "count": 1234,
  "next": "https://juicewrldapi.com/juicewrld/songs/?page=2",
  "previous": null,
  "results": [ /* Song objects */ ]
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-2">With <Code>?all=true</Code>: bare array, no envelope:</p>
        <Pre>{`[ /* every Song object */ ]`}</Pre>
        <p className="text-xs text-text-muted">
          Note there is <span className="font-semibold text-text-primary">no ordering/sort param</span>, and{' '}
          <Code>category</Code>/<Code>era</Code> each accept only one value per request. Sorting, and any
          multi-category or multi-era view, has to be assembled client-side.
        </p>
      </Section>

      <Section title="Single Song (GET /songs/{id}/)">
        <p className="text-sm text-text-secondary">Returns a full song object by internal ID (<Code>song.id</Code>, not <Code>public_id</Code>).</p>
      </Section>

      <Section title="Batch Fetch (GET /songs/?ids=...)">
        <p className="text-sm text-text-secondary">
          Despite the param name, <Code>ids</Code> filters by <Code>public_id</Code>, not the internal{' '}
          <Code>id</Code> used everywhere else on this page - and most unreleased songs have no{' '}
          <Code>public_id</Code> at all, so it can&apos;t resolve them. The response is also the normal
          paginated JSON envelope, not CSV. Until this endpoint gets a real batch-by-internal-id mode,
          resolve many IDs with parallel <Code>{'/songs/{id}/'}</Code> calls instead.
        </p>
      </Section>

      <Section title="GET /categories/">
        <Pre>{`{
  "categories": [
    { "value": "released",          "label": "Released" },
    { "value": "unreleased",        "label": "Unreleased" },
    { "value": "unsurfaced",        "label": "Unsurfaced" },
    { "value": "recording_session", "label": "Recording Session" }
  ]
}`}</Pre>
      </Section>

      <Section title="GET /eras/">
        <p className="text-sm text-text-secondary">Paginated, same envelope as /songs/. 34 eras total. Era names use short abbreviation strings.</p>
        <Pre>{`{
  "count": 34,
  "next": "https://juicewrldapi.com/juicewrld/eras/?page=2",
  "previous": null,
  "results": [
    { "id": 101, "name": "jute",        "description": "JUICED UP THE EP era (~2014-February 2017)", "time_frame": "(January 2014-February 2017)", "play_count": 2980 },
    { "id": 103, "name": "afflictions", "description": "Affliction era (February 2017-May 2017)",    "time_frame": "(February 2017-May 2017)",   "play_count": 1398 },
    { "id": 105, "name": "jw 999",      "description": "Juice WRLD 999 era (May 2017-May 2018)",     "time_frame": "(May 2017-May 2018)",        "play_count": 1389 },
    { "id": 108, "name": "GB&GR",       "description": "Goodbye & Good Riddance era",                "time_frame": "(December 2017-May 2018)",   "play_count": 15485 },
    { "id": 109, "name": "WOD",         "description": "WRLD On Drugs era",                          "time_frame": "(August 2018-December 2018)", "play_count": 11228 },
    { "id": 110, "name": "DRFL",        "description": "Death Race For Love era",                    "time_frame": "(May 2018-March 2019)",      "play_count": 11040 },
    { "id": 111, "name": "OUT",         "description": "Outsiders era",                              "time_frame": "(March 2019-December 2019)", "play_count": 13729 },
    { "id": 112, "name": "POST",        "description": "Posthumous era",                             "time_frame": "(December 2019-Present)",    "play_count": 3660 }
    // ... 34 total
  ]
}`}</Pre>
        <p className="text-xs text-text-muted mt-1">
          Pass <Code>name</Code> as the <Code>era</Code> filter param on /songs/, e.g. <Code>era=GB%26GR</Code>.
        </p>
        <p className="text-xs text-text-muted mt-1">
          <Code>{'GET /eras/{id}/'}</Code> returns a single era object with the same fields.
        </p>
      </Section>

      <Section title="Artists">
        <p className="text-sm text-text-secondary">A separate, lighter object from <Code>credited_artists</Code> on the song shape: a proper Artist record with an id and bio.</p>
        <MethodPath method="GET" path={`/artists/`} className="mt-2" />
        <p className="text-xs text-text-muted mb-2">Returns a plain array of Artist objects, no pagination envelope.</p>
        <Pre>{`[
  { "id": 1, "name": "Juice WRLD", "bio": "..." }
]`}</Pre>
        <MethodPath method="GET" path={`/artists/{id}/`} className="mt-3" />
        <p className="text-xs text-text-muted">Single Artist object by <Code>id</Code>.</p>
      </Section>

      <Section title="Albums">
        <p className="text-sm text-text-secondary">Album metadata, distinct from the <Code>album</Code> string on the song shape. Each album links back to its Artist.</p>
        <MethodPath method="GET" path={`/albums/`} className="mt-2" />
        <p className="text-xs text-text-muted mb-2">Paginated: standard DRF <Code>{'{count, next, previous, results}'}</Code> envelope, not a bare array.</p>
        <Pre>{`{
  "count": 18,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 1,
      "title": "Goodbye & Good Riddance",
      "type": "album",
      "artist": { "id": 1, "name": "Juice WRLD", "bio": "..." },
      "release_date": "2018-05-23",
      "description": "...",
      "cover_url": "",
      "play_count": 0
    }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>artist_id</Code> can also show up on write payloads; the read shape nests the full <Code>artist</Code> object instead.
        </p>
        <p className="text-xs text-text-muted">
          <Code>cover_url</Code>: string, cover art for the album. Empty string when unset (not null).
        </p>
        <MethodPath method="GET" path={`/albums/{id}/`} className="mt-3" />
        <p className="text-xs text-text-muted">Single Album object by <Code>id</Code>.</p>
      </Section>

      <Section title="GET /stats/">
        <Pre>{`{
  "total_songs": 2452,
  "category_stats": {
    "released":          320,
    "unreleased":        1462,
    "unsurfaced":        269,
    "recording_session": 401
  },
  "era_stats": {
    "GB&GR":       574,
    "OUT":         312,
    "POST":        369,
    "WOD":         488,
    "DRFL":        326,
    "Mainstream":  63,
    "jute":        37
    // ... one key per era
  }
}`}</Pre>
        <p className="text-xs text-text-muted">Era keys in <Code>era_stats</Code> match the <Code>name</Code> field from <Code>/eras/</Code>.</p>
      </Section>

      <Section title="GET /playable_songs/">
        <p className="text-sm text-text-secondary">
          Every song that has a file attached, in one lightweight response, for clients that only need to know what can be played. Cached for 15 minutes.
        </p>
        <Pre>{`{
  "count": 9800,
  "results": [
    { "id": "ab12cd", "name": "Song Title", "path": "Compilation/1. Released Discography/.../song.mp3" }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>id</Code> is the song's <Code>public_id</Code>, or the numeric internal id for songs that have none, so it is not always usable with <Code>{'/songs/{id}/'}</Code> (which wants the internal id). Match on <Code>path</Code> or <Code>name</Code> if you need to join against other responses.
        </p>
      </Section>

      <Section title="GET /radio/random/">
        <p className="text-sm text-text-secondary">Returns a random playable song with full metadata and stream path.</p>
        <Pre>{`{
  "id": "Compilation/1. Released Discography/.../song.mp3",
  "title": "Song Title",
  "path": "Compilation/1. Released Discography/.../song.mp3",
  "size": 5195736,
  "modified": "2025-10-18T19:19:53.784271",
  "hash": "d199a85e510b32b9ef3c02a29044a41d",
  "song": { /* Full song object */ }
}`}</Pre>
      </Section>
    </div>
  )
}

function FilesTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Comp Channels">
        <p className="text-sm text-text-secondary leading-relaxed">
          The file tree can be split into multiple <span className="font-semibold text-text-primary">comp
          channels</span> (<Code>comp</Code>, <Code>comp_alrdywrld</Code>, …), each its own root on disk, with its
          own staging/archive folders and its own edit-proposal and comp-file-proposal queues. Editor/contributor/manager
          access is a <span className="font-semibold text-text-primary">per-channel membership</span>, not just the
          old global profile flags (see Roles above). These are a completely separate system from News channels
          (News tab): different slugs, different roles, different storage. <Code>?channel=</Code> means something
          different depending which endpoint it&apos;s on.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Every endpoint on this tab accepts an optional <Code>channel</Code> param (query string on GET, JSON/form
          field on POST). Omit it, or pass an unrecognized slug, and the API falls back to the primary channel.
          Paths are always relative to that one channel&apos;s root, never across trees.
        </p>
        <MethodPath method="GET" path={`/files/channels/`} className="mt-3" />
        <p className="text-xs text-text-muted mb-2">Public, no auth. Active channels only.</p>
        <Pre>{`{
  "channels": [
    { "slug": "compilation", "name": "Compilation", "description": "", "is_primary": true }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          For the full list including inactive channels (plus <Code>id</Code>, <Code>is_active</Code>,{' '}
          <Code>sort_order</Code>), see <Code>GET /accounts/admin/channels/</Code> under Admin: Channels
          (Accounts tab), admin-only.
        </p>
      </Section>

      <Section title="Directory Listing (GET /files/browse/)">
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'No', 'Directory path relative to compilation root'],
            [<Code>search</Code>, 'No', 'Filter items by name (e.g. ".mp3")'],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
      </Section>

      <Section title="Flat File List (GET /files/list-all/)" defaultOpen={false}>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'No', <>Only return what is below this folder (any depth), in one request. Item paths stay relative to the channel root; the response gains <Code>base</Code>. Handy for du/tree-style tools that would otherwise list folder by folder</>],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
      </Section>

      <Section title="Thumbnail Image (GET /files/thumbnail/)" defaultOpen={false}>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'File path relative to compilation root'],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
      </Section>

      <Section title="File Metadata (GET /files/info/)">
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'File path relative to compilation root'],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
        <p className="text-sm text-text-secondary">Approved community covers carry <Code>submitted_by</Code>, the submitter's display name, here and in <Code>/files/browse/</Code> items.</p>
      </Section>

      <Section title="Audio Tags (POST /files/tags/)" defaultOpen={false}>
        <p className="text-sm text-text-secondary">Current tags of up to 500 comp audio files (MP3, M4A, FLAC, Opus, WAV, AIFF) per request. No auth. There is no GET.</p>
        <Pre>{`POST /files/tags/
{ "paths": ["Era/A.mp3", "Era/notes.txt"], "channel": "comp" }

-> {
  "tags": {
    "Era/A.mp3": { "title": "", "artist": "Juice WRLD", "album": "", "album_artist": "", "genre": "",
                   "year": "2018", "track": "3/12", "composer": "", "comment": "", "has_cover": true }
  },
  "errors": { "Era/notes.txt": "Tags can't be read from this file type" }
}`}</Pre>
        <p className="text-xs text-text-muted">
          Every value is a string (<Code>""</Code> when missing) except <Code>has_cover</Code>. Missing, non-audio and
          unreadable paths go to <Code>errors</Code>. To change tags, submit <Code>retag</Code> comp proposals (Editor
          Workflow tab).
        </p>
      </Section>

      <Section title="Cover Art Image (GET /files/cover-art/)">
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'Audio file path relative to compilation root'],
            [<Code>small</Code>, 'No', <>&quot;true&quot; returns a degraded ~128px JPEG instead of the full-size embedded art</>],
            [<Code>size</Code>, 'No', 'Target size in px, e.g. size=400 returns a 400×400 JPEG. Overrides small when both are passed'],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
        <p className="text-xs text-text-muted">
          The original is often a 600×600 PNG around 1&nbsp;MB. <Code>small=true</Code> serves the same image
          downscaled to a few KB. Use it for anything drawn at thumbnail size, and as a fast first paint
          before the full-size one loads.
        </p>
        <p className="text-xs text-text-muted">
          <Code>size</Code> gives finer control than <Code>small</Code>: pass an exact target px (e.g.{' '}
          <Code>size=400</Code>) and the embedded art is downscaled to that square instead of the fixed ~128px{' '}
          <Code>small</Code> gives you.
        </p>
        <Pre>{`GET /files/cover-art/?path=Compilation/…/Lucid Dreams.mp3&small=true
GET /files/cover-art/?path=Compilation/…/Lucid Dreams.mp3&size=400`}</Pre>
        <p className="text-xs text-text-muted mt-1">
          <Code>{'GET /files/art/'}</Code> is an alias for this same endpoint, same params, same response.
        </p>
      </Section>

      <Section title="Resized Image Thumbnail (GET /files/image-thumbnail/)" defaultOpen={false}>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'Image file path relative to compilation root'],
            [<Code>size</Code>, 'No', 'Target size in px, 32-1024 (default 256)'],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
        <p className="text-xs text-text-muted">Returns a resized JPEG. An SVG source passes through unresized.</p>
      </Section>

      <Section title="Audio Stream (GET /files/download/)">
        <p className="text-sm text-text-secondary">
          The primary audio streaming endpoint. Supports HTTP Range requests; the browser{' '}
          <Code>{'<audio>'}</Code> element handles seeking automatically when you set <Code>src</Code>.
        </p>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'File path relative to compilation root'],
            [<Code>small</Code>, 'No', <>&quot;true&quot; for an image path returns a degraded/downscaled version instead of the original</>],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
        <p className="text-xs text-text-muted">
          <Code>small=true</Code> only makes sense when <Code>path</Code> points at an image (e.g. a cover art
          file). Pass it to shrink a large cover for a thumbnail without fetching the full-size original.
          For audio, it has no effect.
        </p>
        <Pre>{`GET /files/download/?path=Compilation/cover.jpg&small=true`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Simple playback:</p>
        <Pre>{`<audio
  controls
  src={\`https://juicewrldapi.com/juicewrld/files/download/?path=\${encodeURIComponent(song.path)}\`}
/>`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Manual Range request (for custom seeking):</p>
        <Pre>{`fetch(
  \`https://juicewrldapi.com/juicewrld/files/download/?path=\${encodeURIComponent(path)}\`,
  { headers: { Range: 'bytes=0-1048575' } }
)
// Returns 206 Partial Content with Content-Range header`}</Pre>
        <p className="text-xs text-text-muted mt-2">Responses: <Code>200 OK</Code> full file · <Code>206 Partial Content</Code> range</p>
      </Section>

      <Section title="Compressed Audio (GET /files/download-compressed/)" defaultOpen={false}>
        <p className="text-sm text-text-secondary">On-the-fly transcode to a lower bitrate MP3, for bandwidth-constrained playback. A video file (<Code>.mp4</Code>, <Code>.mov</Code>, <Code>.webm</Code>, <Code>.mkv</Code>, <Code>.m4v</Code>) gives its sound track alone, which is how the player lines a music video up with its song. Anything else is a 400.</p>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>path</Code>, 'Yes', 'File path relative to compilation root'],
            [<Code>bitrate</Code>, 'No', <>One of <Code>64k</Code>, <Code>96k</Code>, <Code>128k</Code>, <Code>160k</Code> (default), <Code>192k</Code>, <Code>256k</Code>, <Code>320k</Code>. Anything else is a 400</>],
            [<Code>channel</Code>, 'No', 'Comp channel slug. Defaults to the primary channel'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Response is always served as an attachment, not inline. Only a couple of transcodes run at once (
          <Code>COMPRESS_MAX_CONCURRENT</Code>, default 2); beyond that the endpoint returns 429 and the client should retry or fall back to{' '}
          <Code>/files/download/</Code>.
        </p>
      </Section>

      <Section title="ZIP downloads">
        <p className="text-xs text-text-muted">
          The server no longer builds ZIP archives. Fetch each file from <Code>/files/download/</Code> and zip them on
          the client; a busy server answers 429 or 503 with <Code>Retry-After</Code>, so wait that long before the next try.
        </p>
      </Section>
    </div>
  )
}

function PlaylistsTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Shared Playlists (no auth required)">
        <p className="text-sm text-text-secondary">
          Public, anonymous-link playlists. Anyone with the share ID can read them.
        </p>
        <div className="space-y-3">
          <div>
            <MethodPath method="POST" path={`/playlists/share/`} />
            <Pre>{`// Request
{
  "name": "Late night drive",          // optional, max 200 chars (default "Untitled Playlist")
  "description": "optional text",
  "songs": [101, 205, 4120],           // required: 1 to 1000 song IDs, all must exist
  "current_song_id": 205,              // optional
  "mode": "shuffle",                   // normal (default) | shuffle | radio | repeat-one | repeat-all
  "expires_at": "2026-12-31T00:00:00Z" // optional, null = never expires
}

// Response (201)
{
  "success": true,
  "share_id": "abc123XYZ789",
  "playlist": { "share_id": "...", "name": "...", "songs": [101, 205, 4120], "mode": "shuffle", "created_at": "...", "expires_at": null, "view_count": 0, "song_count": 3, "is_expired": false },
  "share_url": "https://juicewrldapi.com/player/shared/abc123XYZ789"
}`}</Pre>
            <p className="text-xs text-text-muted">
              Validation failures return <Code>{'400 { "success": false, "errors": { field: [...] } }'}</Code>, for example an empty <Code>songs</Code> list, more than 1000 songs, or IDs that don't exist.
            </p>
          </div>
          <div>
            <MethodPath method="GET" path="/playlists/shared/{share_id}/" />
            <p className="text-xs text-text-muted">Full shared playlist with all track metadata. Each call increments <Code>view_count</Code>.</p>
            <Pre>{`{
  "success": true,
  "playlist": { /* same shape as above */ },
  "songs": [ /* full song objects, in playlist order */ ],
  "missing_songs": [4120]   // ids that no longer exist
}`}</Pre>
            <p className="text-xs text-text-muted">
              Errors are <Code>{'{ "success": false, "error": "..." }'}</Code>: <Code>404</Code> for an unknown <Code>share_id</Code>, <Code>410</Code> once <Code>expires_at</Code> has passed.
            </p>
          </div>
          <div>
            <MethodPath method="GET" path="/playlists/shared/{share_id}/info/" />
            <p className="text-xs text-text-muted">Lightweight preview, no song fetch and no <Code>view_count</Code> increment. Same <Code>404</Code> / <Code>410</Code> errors as above.</p>
            <Pre>{`{ "success": true, "name": "Late night drive", "description": "", "song_count": 3, "mode": "shuffle", "created_at": "...", "view_count": 12 }`}</Pre>
          </div>
        </div>
      </Section>

      <Section title="Personal Library Playlists (auth required)">
        <p className="text-sm text-text-secondary">
          Private, account-synced playlists. Any logged-in user, including standard accounts, can use these; no editor role required.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/library/playlists/', 'List all playlists for logged-in user (supports ?omit_cover_image=true, ?include_items=true)'],
            ['POST', '/library/playlists/', 'Create a playlist'],
            ['GET', '/library/playlists/{id}/', 'Get playlist with full track list'],
            ['PATCH', '/library/playlists/{id}/', 'Update name, description, cover, visibility, or reorder tracks'],
            ['DELETE', '/library/playlists/{id}/', 'Delete a playlist'],
            ['POST', '/library/playlists/{id}/items/', <>Add an entry. Body <Code>{'{ "song_id": 123 }'}</Code> for one song, <Code>{'{ "song_ids": [1, 2, 3] }'}</Code> to add many catalogue songs in one request, or a file entry (see Entry sources). Returns 201 with <Code>{'{ "item": {…}, "updated_at": "…" }'}</Code> (or <Code>items</Code> for bulk), or 200 with <Code>{'{ "detail": "Track already in playlist." }'}</Code> if that entry is already there</>],
            ['DELETE', '/library/playlists/{id}/items/{song_id}/', 'Remove a song entry by song id'],
            ['DELETE', '/library/playlists/{id}/entries/{item_id}/', <>Remove any entry by its own <Code>id</Code> (the only way to remove a file entry)</>],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Entry sources:</p>
        <Table
          headers={['source', 'Body', 'Notes']}
          rows={[
            ['song', <Code key="b">{'{ "song_id": 123 }'}</Code>, <>A catalogue song, by internal id. <Code>source</Code> can be left out</>],
            ['comp', <Code key="b">{'{ "source": "comp", "channel": "legacy", "path": "Era/Track.mp3" }'}</Code>, <>A file in any comp channel. <Code>channel</Code> defaults to the primary one. 404 if the file doesn&apos;t exist, 400 for a path outside the channel</>],
            ['donor', <Code key="b">{'{ "source": "donor", "file_id": "<uuid>" }'}</Code>, 'One of your own donor uploads (anyone else\'s is 404)'],
            ['local', <Code key="b">{'{ "source": "local", "local_id": "<device id>" }'}</Code>, 'A file on the device that added it. Only the id is stored (max 255 characters), and only that device can play it'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          Every source takes an optional <Code>title</Code>; the server fills it from the file name. Donor and local files are
          private: a playlist holding either can&apos;t be made public, they can&apos;t be added to a public playlist (both 400),
          and the public endpoint never returns them. List and detail responses carry <Code>can_be_public</Code>. Deleting a
          donor file removes it from every playlist.
        </p>
        <p className="text-xs text-text-muted mt-2">
          <Code>?omit_cover_image=true</Code> drops the (large, base64) <Code>cover_image</Code> field from the response. Use it for
          list views that only need <Code>cover_image_url</Code>.
        </p>
        <p className="text-xs text-text-muted mt-2">
          <Code>?include_items=true</Code> (also <Code>1</Code> or <Code>yes</Code>) returns each playlist in the detail shape, with its
          full track list, plus a <Code>track_count</Code> field. One request then carries both the summary list and every
          playlist&apos;s detail.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Create:</p>
        <Pre>{`POST /library/playlists/
Authorization: Token <token>

{
  "name": "My Playlist",
  "description": "optional",
  "cover_image": undefined,  // optional base64 string
  "is_public": false,        // optional, default false
  "song_ids": [123, 456]     // optional, songs to add in this order
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>song_ids</Code> must be a list, otherwise 400. Entries that aren&apos;t integers are skipped, duplicates are dropped,
          and ids that match no song are ignored. The response is the playlist detail (below) with 201.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Update (all fields optional, including track reorder):</p>
        <Pre>{`PATCH /library/playlists/{id}/

{
  "name": "New name",
  "description": "New description",
  "cover_image": "",         // base64, or "" to clear
  "is_public": true,         // toggle public sharing (see below); 400 while can_be_public is false
  "order": [123, 456, 789],  // song IDs in desired order (song entries only)
  "item_order": [501, 503]   // entry IDs in desired order, any source
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>item_order</Code> places every source; entries it leaves out keep their order after the listed ones.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">List response, each item:</p>
        <Pre>{`{
  "id": 1,
  "name": "My Playlist",
  "description": "optional",
  "cover_image": "...",
  "cover_image_url": "...",  // fallback to the first song entry's image_url
  "track_count": 12,
  "is_public": false,
  "can_be_public": true,     // false while the playlist holds donor or local files
  "created_at": "...",
  "updated_at": "..."
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Detail response, same fields plus <Code>items[]</Code>:</p>
        <Pre>{`{
  "id": 1,
  "name": "My Playlist",
  "is_public": false,
  "items": [
    {
      "id": 501,
      "source": "song",
      "position": 0,
      "added_at": "...",
      "song": {
        "id": 123, "public_id": 163, "name": "Maze",
        "path": "Compilation/.../Maze.mp3",
        "length": "2:24", "credited_artists": "Juice WRLD",
        "category": "released", "album": "...",
        "image_url": "/assets/drfl.png",
        "era": { /* era object */ },
        "lyrics": "...", "synced_lyrics": "..."
      },
      "channel": null, "filepath": "", "donor_file": null, "local_id": "", "title": ""
    },
    {
      "id": 502,
      "source": "comp",
      "song": null,
      "channel": "legacy",
      "filepath": "Era/Track.mp3",
      "donor_file": null, "local_id": "",
      "title": "Track",
      "position": 1, "added_at": "..."
    }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted mt-2">
          Every entry has all the fields; only the ones for its <Code>source</Code> are filled, and <Code>song</Code> is null for
          file entries. A donor entry carries <Code>donor_file</Code> (<Code>file_id</Code>, <Code>filename</Code>,{' '}
          <Code>mime_type</Code>, <Code>size</Code>). The song object in playlist items is a trimmed shape, with no{' '}
          <Code>producers</Code>, <Code>engineers</Code>, or <Code>bitrate</Code>.
        </p>
      </Section>

      <Section title="Public Library Playlists (no auth required)">
        <p className="text-sm text-text-secondary">
          A personal library playlist with <Code>is_public: true</Code> can be fetched anonymously by its numeric{' '}
          <Code>id</Code>, distinct from the ephemeral, no-account "Shared Playlists" above. Toggle visibility via{' '}
          <Code>{'PATCH /library/playlists/{id}/'}</Code> with <Code>{'{ "is_public": true }'}</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/library/playlists/public/{id}/', <>Full playlist detail (same shape as the authed detail response) plus <Code>owner_display_name</Code>: the owner&apos;s profile display name, falling back to their username</>],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">Making a playlist public does not change its owner or contents; it only exposes this read-only endpoint.</p>
      </Section>

      <Section title="Favorites (auth required)">
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/library/favorites/', 'List favorite tracks'],
            ['POST', '/library/favorites/', 'Add a favorite, body: { song_id }'],
            ['DELETE', '/library/favorites/{song_id}/', 'Remove a favorite'],
          ]}
        />
      </Section>
    </div>
  )
}

function AccountsTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Roles">
        <p className="text-xs text-text-muted">
          <strong>Anyone signed in proposes; trusted accounts review.</strong> Every signed-in account can propose song
          data and comp file changes (<Code>can_propose</Code>), and only <strong>trusted</strong> accounts approve them
          (<Code>is_trusted</Code>). Trusted is the <Code>manager</Code> role, globally or per comp channel, plus
          administrators. There are no editor or contributor applications: people ask on the Discord server and an
          administrator grants it.
        </p>
        <Table
          headers={['Field', 'Meaning']}
          rows={[
            [<Code>can_propose</Code>, 'Signed in and not blocked from proposing. Gate every propose action on it'],
            [<Code>is_trusted</Code>, 'Manager on any channel, or administrator. Gate review actions on it'],
            [<Code>proposals_blocked</Code>, 'Set by an administrator, with proposals_blocked_reason shown to the user'],
            [<Code>is_manager</Code>, 'The trusted role itself (manager_enabled on /admin/users/)'],
            [<><Code>is_editor</Code>, <Code>is_contributor</Code></>, 'Retired. Your own payloads report both true whenever can_propose is, for older clients; public profiles keep the real flags'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          Limits on untrusted proposers: at most 50 proposals waiting for review (400, <Code>code: "pending_limit"</Code>;
          a batch counts every item), 30 submissions an hour (429), 200 comp uploads or 5 GB a day (429,{' '}
          <Code>code: "upload_quota"</Code>), and accounts younger than 24 hours can&apos;t propose comp files (403).
          Trusted accounts, administrators, auto-approve accounts and former editors/contributors skip the limits.
          A blocked account&apos;s 403 says why; it can still read and withdraw its own proposals.
        </p>
        <p className="text-xs text-text-muted mt-2">
          <Code>is_news</Code> is a fourth, similarly independent flag: it grants News write access (create posts,
          edit/delete your own) without needing <Code>is_editor</Code>. Admins get News write access regardless of{' '}
          <Code>is_news</Code>. See the News tab.
        </p>
        <p className="text-xs text-text-muted mt-2">
          On a deployment with multiple comp channels (see Comp Channels, Files &amp; Stream tab), these role
          booleans are the <span className="font-semibold text-text-primary">global</span> grant. A user can
          additionally hold editor/contributor/manager <span className="font-semibold text-text-primary">per
          comp channel</span> via <Code>account.memberships</Code>, an array of{' '}
          <Code>{'{ channel_slug, channel_name, is_primary, is_editor, is_contributor, is_manager, auto_approve_proposals, auto_approve_comp_proposals }'}</Code>{' '}
          rows, one per channel the user has any flag set on. Admins implicitly get every active channel with every
          flag on. Treat a missing global flag as "check memberships for this channel" rather than "denied." This
          is a completely separate system from News channels below: different slugs, different roles, different
          storage.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Attach token to every authenticated request:</p>
        <Pre>{`Authorization: Token YOUR_TOKEN_HERE`}</Pre>
      </Section>


      <Section title="Permission Matrix">
        <Table
          headers={['Access Level', 'Endpoints']}
          rows={[
            ['No login', 'Songs, eras, categories, files, radio, stats, shared playlists, play tracking, feedback submission, report submission, /auth/register/, /auth/login/, public user profiles'],
            ['Any logged-in user', '/account/me/ (incl. PATCH), /application/, /library/*, GET /feedback/'],
            ['Editor or admin', '/me/, /editor/proposals/, /editor/leaderboard/, /badges/, /reports/ (read + review)'],
            ['Contributor', '/contributor/proposals/ (comp-file proposals, read/write your own)'],
            ['Manager or admin', '/admin/proposals/, /admin/comp-proposals/ (review queues only, not /admin/users/ or /admin/applications/)'],
            ['Admin only', '/admin/users/, /admin/applications/, /admin/comp-files/, /admin/channels/'],
            ['is_news or admin, gated on author for edit/delete', '/news/ (is_news or admin can create; is_news holders can only edit/delete their own posts, admins any)'],
            ['Beta code (X-Beta-Code)', '/beta/versions, /beta/download (independent of the token/role system)'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          A 403 response means insufficient role; message text is typically{' '}
          <Code>"Editor access required."</Code> or <Code>"Administrator access required."</Code>.
        </p>
      </Section>


      <Section title="Discord Login (recommended)">
        <ol className="space-y-3 text-sm text-text-secondary list-decimal list-inside">
          <li><code className="text-accent font-mono text-xs">GET /accounts/auth/discord/url/</code> → returns <Code>authorize_url</Code> and <Code>state</Code></li>
          <li>Redirect the user through Discord OAuth using <Code>authorize_url</Code></li>
          <li>Exchange the code Discord returns:</li>
        </ol>
        <Pre>{`POST /accounts/auth/discord/exchange/

{
  "code": "discord_auth_code",
  "state": "state_from_step_1",
  "redirect_uri": "https://your-app.com/callback"
}

// Response includes token + user object`}</Pre>
        <p className="text-xs text-text-muted">Store the token and attach it as <Code>Authorization: Token &lt;token&gt;</Code> on subsequent requests.</p>
        <p className="text-xs text-text-muted mt-2">
          <Code>GET /accounts/discord/login/</Code> and <Code>POST /accounts/discord/callback/</Code> are an
          older, fixed-redirect variant of the same flow, no <Code>redirect_uri</Code> param on the URL step,
          same response shapes otherwise. Prefer the two-step flow above for a new integration.
        </p>
      </Section>

      <Section title="Username + Password Auth (Public Signup)">
        <p className="text-sm text-text-secondary">
          A second login path for public app users, parallel to Discord OAuth above — not the same as{' '}
          <Code>/accounts/login/</Code> below, which is staff-only with OTP. Returns the same{' '}
          <Code>{'{ token, user }'}</Code> shape as Discord login, so the two are interchangeable once you have a
          token. Throttled under the <Code>auth</Code> scope.
        </p>
        <div className="space-y-4 mt-3">
          <div>
            <MethodPath method="POST" path={`/accounts/auth/register/`} />
            <p className="text-xs text-text-muted mb-2">No auth required.</p>
            <Pre>{`{
  "username": "myuser",
  "password": "secure-password",
  "display_name": "Optional Display Name"
}`}</Pre>
            <Table
              headers={['Field', 'Required', 'Rules']}
              rows={[
                [<Code>username</Code>, 'yes', '3–30 chars, case-insensitive unique, cannot start with "discord_"'],
                [<Code>password</Code>, 'yes', 'Django password validators'],
                [<Code>display_name</Code>, 'no', 'Max 120 chars; defaults to username if omitted'],
              ]}
            />
            <p className="text-xs text-text-muted font-semibold mt-2">201:</p>
            <Pre>{`{ "token": "abc123...", "user": { /* same shape as GET /accounts/account/me/ */ } }`}</Pre>
            <p className="text-xs text-text-muted font-semibold mt-2">400 (field-level):</p>
            <Pre>{`{
  "username": ["That username is already taken."],
  "password": ["This password is too common."]
}`}</Pre>
          </div>
          <div>
            <MethodPath method="POST" path={`/accounts/auth/login/`} />
            <p className="text-xs text-text-muted mb-2">No auth required.</p>
            <Pre>{`{ "username": "myuser", "password": "secure-password" }`}</Pre>
            <p className="text-xs text-text-muted font-semibold mt-2">200:</p>
            <Pre>{`{ "token": "abc123...", "user": { /* same shape as GET /accounts/account/me/ */ } }`}</Pre>
            <p className="text-xs text-text-muted font-semibold mt-2">400:</p>
            <Pre>{`{ "non_field_errors": ["Invalid username or password."] }`}</Pre>
            <p className="text-xs text-text-muted">Disabled accounts return <Code>"Account is disabled."</Code> instead.</p>
            <p className="text-xs text-text-muted mt-2">
              Accounts with two-factor authentication enabled (<Code>otp_enabled</Code>, i.e. staff who finished{' '}
              <Code>/accounts/otp/setup/</Code>) must also send <Code>{'"otp_token": "123456"'}</Code>. With no code at all the response is{' '}
              <Code>{'400 { "requires_otp": true, "detail": "OTP code required." }'}</Code> (password was correct; not counted as a failed
              attempt, so prompt for the code and resend the same request with <Code>otp_token</Code>). A wrong code is{' '}
              <Code>{'400 { "non_field_errors": ["Invalid or missing OTP code."] }'}</Code>. This applies since this returns the same token as the staff login.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Access Code Login">
        <p className="text-sm text-text-secondary">
          A simple shared-password gate, unrelated to Discord OAuth or the token/role system. Used to lock an
          otherwise-public deployment behind one access code.
        </p>
        <Pre>{`POST /juicewrld/auth/login/

{ "password": "required" }`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-2">200:</p>
        <Pre>{`{ "success": true, "message": "Authentication successful" }`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-2">401:</p>
        <Pre>{`{ "success": false, "message": "Invalid access code" }`}</Pre>
      </Section>

      <Section title="Admin Login">
        <p className="text-sm text-text-secondary">Username/password, administrators only. Not needed for a public music player.</p>
        <Pre>{`POST /accounts/login/

{
  "token": "abc123...",
  "profile": { "role": "administrator", "is_editor": true, "is_administrator": true },
  "requires_otp_setup": false
}`}</Pre>
      </Section>


      <Section title="Logout">
        <Pre>{`POST /accounts/logout/
Authorization: Token <token>`}</Pre>
        <p className="text-xs text-text-muted">
          Signs out this device only: its token stops working and other devices stay signed in. Clear the locally
          stored token whether or not the call succeeds. <Code>POST /accounts/logout/all/</Code> signs out every
          device on the account, the caller included.
        </p>
      </Section>

      <Section title="Signed-in Devices" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Every sign-in (password, Discord, passkey, login approval, sign-up) gets its own token. A token unused for
          90 days stops working (401), so treat a 401 as signed out. Using a token keeps it alive.
        </p>
        <Table
          headers={['Method', 'Path', 'Notes']}
          rows={[
            ['GET', <Code>{'/accounts/account/sessions/'}</Code>, <><Code>{'{ "sessions": [{ id, user_agent, ip, created_at, last_used_at, current }] }'}</Code>, most recently used first. <Code>current</Code> is the calling device; <Code>last_used_at</Code> updates at most hourly</>],
            ['DELETE', <Code>{'/accounts/account/sessions/{id}/'}</Code>, 'Sign that device out. 404 if it is not yours'],
            ['POST', <Code>{'/accounts/logout/all/'}</Code>, 'Sign every device out'],
          ]}
        />
        <p className="text-xs text-text-muted">Signing a device out also closes the chat, notification and log sockets it opened.</p>
      </Section>

      <Section title="Username and Password on Any Account" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Discord sign-ups start with a placeholder username (<Code>{'discord_<id>'}</Code>) and no password. They
          can pick a username and add a password, then sign in either way. Both endpoints take a session token only
          (API keys get 401) and share a limit of 20 requests an hour.
        </p>
        <Table
          headers={['Field on /account/me/', 'Meaning']}
          rows={[
            [<Code>username</Code>, <>The sign-in name. <Code>{'discord_<id>'}</Code> until one is picked; never show it as a handle then</>],
            [<Code>username_chosen</Code>, <><Code>false</Code> while it is still the placeholder</>],
            [<Code>has_password</Code>, 'Whether the account can sign in with a password'],
            [<Code>username_changed_at</Code>, <>Last rename, or <Code>null</Code></>],
            [<Code>username_next_change_at</Code>, <>When the next rename is allowed, or <Code>null</Code> if now</>],
          ]}
        />
        <Pre>{`POST /accounts/account/username/
{ "username": "new_name" }

POST /accounts/account/password/
{ "current_password": "old-password", "new_password": "new-password" }`}</Pre>
        <p className="text-xs text-text-muted">
          A username can change once every 14 days (the first pick counts). The username call returns the user; errors
          are 400 with a <Code>username</Code> list, plus <Code>next_change_at</Code> during the wait. The old name stops
          working at once. <Code>current_password</Code> is needed only when <Code>has_password</Code> is true, and an
          account must pick a username before adding a password. The password call returns{' '}
          <Code>{'{ user, signed_out }'}</Code>: changing an existing password signs every other device out, adding a
          first one signs nobody out.
        </p>
      </Section>


      <Section title="Who Am I: Two Endpoints">
        <div className="space-y-4">
          <div>
            <MethodPath method="GET" path={`/accounts/account/me/`} />
            <p className="text-xs text-text-muted mb-2">Public-facing. No <Code>role</Code> string, booleans only. Use this for music player UI gating.</p>
            <Pre>{`{
  "id": 42,
  "display_name": "someuser",
  "discord_id": "123456789",
  "discord_username": "someuser",
  "discord_avatar": "https://cdn.discordapp.com/avatars/...",
  "avatar": "data:image/jpeg;base64,...",   // custom upload, falls back to discord_avatar, else ""
  "bio": "I love Juice WRLD",               // max 500 chars
  "public_play_history": false,             // opt-in, default false
  "public_playlists": false,                // opt-in, default false
  "is_editor": false,
  "is_administrator": false,
  "is_contributor": false,
  "is_manager": false,
  "is_news": false,
  "otp_enabled": false,
  "user_preferences": [
    { "song": 94086, "name": "My title", "cover_url": "/assets/wod.jpg", "default_version": "v1", "playcount": 12 }
  ],
  "playlist_folders": [
    { "id": "f1", "name": "Favorites", "playlist_ids": [12, 34] }
  ],
  "listening_plays": [
    { "song": 94086, "played_at": "2026-08-03T20:14:00Z" }
  ],
  "news_subscriptions": ["announcements"],   // news-channel slugs the user follows, max 50
  "notch_pins": [
    { "id": 7, "name": "Album name", "section": 2, "cover_url": "...", "song_count": 14 }
  ],                                         // albums the user pinned, ordered by section then position; read-only here
  "memberships": [
    { "channel_slug": "alrdywrld", "channel_name": "alrdywrld", "is_primary": false, "is_editor": true, "is_contributor": true, "is_manager": false, "auto_approve_proposals": false, "auto_approve_comp_proposals": false }
  ]
}`}</Pre>
            <p className="text-xs text-text-muted mt-2">
              Also mounted at <Code>/juicewrld/accounts/account/me/</Code> (same handler, different prefix).
            </p>
            <p className="text-xs text-text-muted mt-2">
              <Code>listening_plays</Code>, <Code>is_manager</Code>, <Code>is_news</Code>, <Code>news_subscriptions</Code>,
              and <Code>memberships</Code> aren&apos;t guaranteed present on every account payload yet. Read them
              defensively (optional/undefined, not required). <Code>memberships</Code> only lists channels the
              user has at least one flag set on; see Roles above for how per-channel access composes with the
              global booleans. <Code>news_subscriptions</Code> is capped at 50 entries.
            </p>
            <p className="text-xs text-text-muted mt-2">
              <Code>avatar</Code>, <Code>bio</Code>, <Code>public_play_history</Code>, and{' '}
              <Code>public_playlists</Code> are newer fields, same defensive-read rule. Use <Code>avatar</Code> for
              display everywhere on this payload — it&apos;s already resolved (custom upload preferred,{' '}
              <Code>discord_avatar</Code> as fallback, empty string otherwise). See Custom Avatar and Public User
              Profile below.
            </p>
          </div>
          <div>
            <MethodPath method="PATCH" path={`/accounts/account/me/`} />
            <p className="text-xs text-text-muted mb-2">
              Updates the logged-in user&apos;s own <Code>display_name</Code>, <Code>user_preferences</Code>,{' '}
              <Code>playlist_folders</Code>, <Code>listening_plays</Code>, <Code>avatar</Code>, <Code>bio</Code>,{' '}
              <Code>public_play_history</Code>, and/or <Code>public_playlists</Code>. Partial update — send only
              the fields you&apos;re changing. See the sections below for what goes in each of the blob fields.
            </p>
            <Pre>{`PATCH /accounts/account/me/

{ "display_name": "New Name" }`}</Pre>
            <p className="text-xs text-text-muted">
              Self-service rename, independent of the Discord-derived <Code>discord_username</Code>. Send just{' '}
              <Code>display_name</Code> on its own; it doesn&apos;t require the blob fields to be present.
            </p>
          </div>
          <div>
            <MethodPath method="GET" path={`/accounts/me/`} />
            <p className="text-xs text-text-muted mb-2">Editor/admin dashboards. Includes raw <Code>role</Code> string and extra stats.</p>
            <Pre>{`{
  "username": "discord_123456789",
  "role": "applicant",
  "is_editor": false,
  "is_administrator": false,
  "is_contributor": false,
  "is_superuser": false,
  "otp_enabled": false,
  "discord_id": "123456789",
  "discord_username": "someuser",
  "discord_avatar": "https://cdn.discordapp.com/avatars/...",
  "approved_count": 0,
  "badges": []
}`}</Pre>
            <p className="text-xs text-text-muted mt-2">
              <Code>role</Code> is <Code>&quot;applicant&quot; | &quot;editor&quot; | &quot;contributor&quot; | &quot;administrator&quot;</Code>,
              widened from three values to four with the contributor track. Don&apos;t treat it as a strict
              editor-vs-admin ladder; check the specific boolean (<Code>is_editor</Code>/<Code>is_contributor</Code>/<Code>is_administrator</Code>)
              for the access you actually need.
            </p>
          </div>
        </div>
      </Section>


      <Section title="Custom Avatar">
        <p className="text-sm text-text-secondary">
          Custom avatars are stored on the user profile and returned resolved on the <Code>avatar</Code> field
          (custom upload preferred, Discord avatar as fallback).
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Upload / update:</p>
        <Pre>{`PATCH /accounts/account/me/

{ "avatar": "data:image/jpeg;base64,/9j/4AAQ..." }`}</Pre>
        <Table
          headers={['Rule', 'Value']}
          rows={[
            ['Format', <>Must be a <Code>data:image/...</Code> data URI</>],
            ['Max size', '500 KB (UTF-8 encoded string length)'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Remove custom avatar:</p>
        <Pre>{`PATCH /accounts/account/me/

{ "avatar": "" }`}</Pre>
        <p className="text-xs text-text-muted">
          Clears the custom avatar. The response <Code>avatar</Code> field then falls back to{' '}
          <Code>discord_avatar</Code> for Discord-linked accounts, or empty string otherwise.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Compress/resize before upload (e.g. 256px, ~200KB target). Use the response <Code>avatar</Code> field
          everywhere for display — don&apos;t read <Code>discord_avatar</Code> directly unless you specifically
          need the raw Discord URL (still returned separately for Discord-linked accounts).
        </p>
        <p className="text-xs text-text-muted mt-2">
          The resolved custom avatar also surfaces through the <Code>discord_avatar</Code> field name (unchanged)
          on other endpoints that predate this feature: the Editor leaderboard, Heardle leaderboards/match
          results, and the admin user list/detail. Treat <Code>discord_avatar</Code> on those payloads as the
          resolved display avatar, not necessarily a Discord CDN URL.
        </p>
      </Section>

      <Section title="Public User Profile">
        <p className="text-sm text-text-secondary">
          A limited public view of any active user, including non-editors, for profile pages / sharing.
        </p>
        <MethodPath method="GET" path={`/accounts/profile/{user_id}/`} />
        <p className="text-xs text-text-muted mb-2">No auth required.</p>
        <Pre>{`{
  "id": 42,
  "display_name": "someuser",
  "avatar": "data:image/jpeg;base64,...",
  "bio": "I love Juice WRLD",
  "is_editor": false,
  "is_contributor": false,
  "is_donor": false,
  "donor_since": null,
  "public_play_history": true,
  "public_playlists": true
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Conditionally included (key omitted entirely when disabled, not null):</p>
        <Table
          headers={['Field', 'When included', 'Shape']}
          rows={[
            [<Code>play_history</Code>, <Code>public_play_history === true</Code>, <>Same shape as private <Code>listening_plays</Code>: <Code>{'[{ song, played_at }, ...]'}</Code></>],
            [<Code>playlists</Code>, <Code>public_playlists === true</Code>, "The user's playlists where is_public === true"],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Playlist entry shape (cover art omitted):</p>
        <Pre>{`{
  "id": 7,
  "name": "Bangers",
  "description": "",
  "is_public": true,
  "track_count": 24,
  "cover_image_url": "https://...",
  "created_at": "2026-01-01T00:00:00Z",
  "updated_at": "2026-03-01T00:00:00Z"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Base64 <Code>cover_image</Code> is omitted here. Use <Code>cover_image_url</Code>, or fetch the full
          playlist via <Code>{'GET /library/playlists/public/{id}/'}</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">404:</p>
        <Pre>{`{ "detail": "Profile not found." }`}</Pre>
        <p className="text-xs text-text-muted">Invalid user id or inactive account.</p>
        <p className="text-xs text-text-muted mt-2">
          <Code>public_play_history</Code> and <Code>public_playlists</Code> default to <Code>false</Code> for
          all users (existing and new) — public profiles won&apos;t include <Code>play_history</Code> or{' '}
          <Code>playlists</Code> until the user opts in via <Code>PATCH /accounts/account/me/</Code>. A playlist
          also needs its own <Code>is_public: true</Code> to appear, even with <Code>public_playlists</Code> on.
        </p>
        <p className="text-xs text-text-muted mt-2">
          <Code>is_donor</Code> / <Code>donor_since</Code> are included here too, same shape as on{' '}
          <Code>GET /accounts/account/me/</Code> — donor status is public on any user's profile, not just your own.
        </p>
      </Section>

      <Section title="Now Playing">
        <p className="text-sm text-text-secondary">
          Opt-in public broadcast of what a user is currently listening to. The client pushes playback state
          while a track is playing; anyone can read it from a dedicated public endpoint, no auth required.
        </p>
        <div className="space-y-4 mt-3">
          <div>
            <MethodPath method="PATCH" path={`/accounts/account/me/`} />
            <p className="text-xs text-text-muted mb-2">
              Toggle visibility and/or push playback state, same pattern as <Code>public_play_history</Code> and{' '}
              <Code>public_playlists</Code>. Partial update — send only the fields you&apos;re changing.
            </p>
            <Pre>{`{ "public_now_playing": true }`}</Pre>
            <Pre>{`{
  "now_playing": {
    "song": 94080,
    "path": "Compilation/2. Unreleased Discography/1. JUICED UP THE EP (Sessions)/Lucid Dreams.mp3",
    "position": 12.5
  }
}`}</Pre>
            <Table
              headers={['Field', 'Required', 'Rules']}
              rows={[
                [<Code>song</Code>, 'yes', 'Positive integer (internal song id, same as tracker / listening_plays.song)'],
                [<Code>path</Code>, 'no', <>String, max 1024 chars; empty string if unknown</>],
                [<Code>position</Code>, 'no', <>Float &gt;= 0; defaults to <Code>0</Code></>],
              ]}
            />
            <p className="text-xs text-text-muted mt-2">
              Clear it by sending <Code>{'{ "now_playing": {} }'}</Code> or <Code>{'{ "now_playing": null }'}</Code> —
              do this on pause/stop/logout or when the user disables the feature.
            </p>
            <p className="text-xs text-text-muted font-semibold mt-2">400:</p>
            <Pre>{`{ "now_playing": ["A valid song id is required."] }`}</Pre>
            <p className="text-xs text-text-muted mt-2">
              Every PATCH that changes <Code>now_playing</Code> or <Code>public_now_playing</Code> also pushes a{' '}
              <Code>now_playing.updated</Code> event to chat sockets (see the Staff Chat tab), so staff chat can show it live without polling.
              When the publicly visible song actually changes (new track, stop, or the visibility toggle), it also pushes a public{' '}
              <Code>now_playing.updated</Code> event to the notifications socket (see the Realtime Sockets tab); keepalive PATCHes
              repeating the same song are not pushed.
            </p>
            <p className="text-xs text-text-muted mt-2">
              The server stamps <Code>updated_at</Code> on every successful PATCH — don&apos;t send it yourself.
              While a track is actively playing, re-PATCH every 15–30s (on seek/track-change too) so the
              5-minute staleness window below stays fresh.
            </p>
          </div>
          <div>
            <MethodPath method="GET" path={`/accounts/profile/{user_id}/np/`} />
            <p className="text-xs text-text-muted mb-2">No auth required.</p>
            <Pre>{`{
  "now_playing": {
    "song": 94080,
    "path": "Compilation/2. Unreleased Discography/1. JUICED UP THE EP (Sessions)/Lucid Dreams.mp3",
    "position": 12.5,
    "updated_at": "2026-09-17T19:00:00.123456+00:00"
  }
}`}</Pre>
            <p className="text-xs text-text-muted font-semibold mt-2">Hidden / stale / empty (always 200, never 404):</p>
            <Pre>{`{ "now_playing": null }`}</Pre>
            <p className="text-xs text-text-muted font-semibold mt-2">Returned null when:</p>
            <ul className="text-xs text-text-muted list-disc pl-4 space-y-0.5">
              <li>User id doesn't exist or account is inactive</li>
              <li><Code>public_now_playing</Code> is false</li>
              <li>No <Code>now_playing</Code> data stored</li>
              <li>Last update was more than 5 minutes ago</li>
            </ul>
          </div>
        </div>
        <p className="text-xs text-text-muted mt-3">
          <Code>public_now_playing</Code> also appears on <Code>{'GET /accounts/profile/{user_id}/'}</Code> (see
          Public User Profile above) so you can show a &quot;listening&quot; indicator without fetching playback
          data on every profile load — the live <Code>now_playing</Code> payload itself is only on the{' '}
          <Code>/np/</Code> endpoint. Defaults to <Code>false</Code> for all users; disabling it makes{' '}
          <Code>/np/</Code> always return <Code>null</Code> even if stale data remains stored.
        </p>
      </Section>

      <Section title="Per-Song Preferences: Custom Titles, Covers, Playcounts">
        <p className="text-sm text-text-secondary leading-relaxed">
          <Code>user_preferences</Code> is a per-user, per-song override list carried on the profile: a personal
          display <span className="font-semibold text-text-primary">name</span>, a personal{' '}
          <span className="font-semibold text-text-primary">cover</span>, a preferred{' '}
          <span className="font-semibold text-text-primary">version</span> to play within the song&apos;s version
          group, and a <span className="font-semibold text-text-primary">playcount</span>. These are personal only:
          they never change the song for anyone else, and editors proposing upstream edits see the API&apos;s own
          untouched values.
        </p>
        <Pre>{`{
  "song": 94086,              // API song id (song.id, not public_id)
  "name": "My title",         // null = use the song's own title
  "cover_url": "Compilation/.../cover.jpg",
  "default_version": "v1",    // null = no preference
  "playcount": 12
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>song</Code>, 'number', 'Which song this row overrides. The only required field.'],
            [<Code>name</Code>, 'string | null', 'Custom display title. Null falls back to the song\'s own title.'],
            [<Code>cover_url</Code>, 'string | null', 'Custom cover art. Null falls back to the song\'s image_url.'],
            [<Code>default_version</Code>, 'string | null', <>Preferred version <span className="font-semibold text-text-primary">label</span> (e.g. <Code>v1</Code>, <Code>OG</Code>, <Code>TV Mix</Code>), matched against the <Code>version</Code> field in the <Code>/versions/</Code> table rather than a song id, so it survives songs being relinked or groups merging. A default set on any group member governs the whole group.</>],
            [<Code>playcount</Code>, 'number', 'How many times this user played the song. Client-owned; there is no server-side increment endpoint.'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Resolving <Code>cover_url</Code>:</p>
        <Table
          headers={['Form', 'Example', 'Resolves to']}
          rows={[
            ['Absolute URL', 'https://… / data: / blob:', 'Used as-is'],
            ['Leading slash', '/assets/wod.jpg', <>Site-relative asset. Prepend <Code>https://juicewrldapi.com</Code> (same shape as a song&apos;s <Code>image_url</Code>)</>],
            ['Anything else', 'Compilation/…/cover.jpg', <>A path into file storage. Fetch via <Code>/files/cover-art/?path=</Code></>],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Write semantics, read this before implementing:</p>
        <ul className="space-y-2 text-sm text-text-secondary">
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> It&apos;s <span className="font-semibold text-text-primary">one JSON blob, not per-song rows</span>: there is no per-song save and no delete. The client owns the whole array and PATCHes it in full; sending a shorter array is how a row gets removed.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Debounce the pushes. A burst of edits (or plays) should collapse into one PATCH rather than one per change.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> On login, merge the server&apos;s copy into the local one taking <Code>max()</Code> of each <Code>playcount</Code>; otherwise plays made while signed out or on another device get overwritten.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> The validator caps the array at <span className="font-semibold text-text-primary">500 rows</span>. Past that, drop playcount-only rows first. Rows carrying a real override (name/cover/version) are the ones worth keeping, since every song played creates a playcount row.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Normalize cleared text fields to <Code>null</Code>, not <Code>""</Code>: an empty string reads as a real override downstream.</li>
        </ul>
      </Section>


      <Section title="User Settings">
        <p className="text-sm text-text-secondary leading-relaxed">
          <Code>user_settings</Code> is a free-form JSON object carried on the profile for account-level settings
          that should follow the user across devices - appearance, navigation layout, playback/EQ preferences,
          hotkeys, and chat mutes. Unlike <Code>user_preferences</Code>, this isn&apos;t per-song, and unlike{' '}
          <Code>playlist_folders</Code> it&apos;s not an array - it&apos;s a single object, PATCHed whole (same rule:
          sending a partial object overwrites the rest of the blob, so merge client-side first, same as{' '}
          <Code>muted_user_ids</Code> below).
        </p>
        <Pre>{`{
  "muted_user_ids": [412, 88],
  "theme": "dark",

  "custom_skins": [ /* Skin objects - see the in-app skin editor */ ],
  "accent_color": "#1db954",
  "app_text_scale": 1,
  "app_font": "system",
  "lyrics_font": "system",
  "lyrics_scale": 1,
  "lyrics_align": "left",
  "lyrics_blur": true,
  "lyrics_blur_amount": 1,
  "lyrics_color_active": null,
  "lyrics_color_inactive": null,
  "lyrics_override": false,
  "full_era_names": false,
  "gradients_enabled": true,
  "surface_gradients_enabled": false,
  "wrld_theme_background": false,
  "playlist_hero_enabled_dark": true,
  "playlist_hero_enabled_light": false,
  "sidebar_position": "left",

  "nav_order": ["home", "wrld", "..."],
  "nav_visibility": { "wrld": true },
  "nav_control_order": ["profile", "..."],
  "nav_control_visibility": { "profile": true },
  "home_section_visibility": { "recent": true },

  "playback_speed": 1,
  "crossfade_enabled": false,
  "crossfade_duration": 5,
  "pause_fade_enabled": false,
  "prefer_og_version": false,
  "rotate_suggested_covers": false,
  "media_overlay_enabled": true,
  "lastfm_enabled": true,
  "auto_report_errors": true,
  "eq_enabled": false,
  "eq_gains": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "eq_preset": "flat",
  "eq_balance": 0,
  "eq_mono": false,
  "eq_boost": 1,
  "audio_fx": { "preamp": 0, "width": 1, "drive": 0, "echo": false, "echoTime": 0.35, "autoPan": false, "compressor": false, "filter": false, "...": "..." },
  "eq_user_presets": [{ "id": "user:m4x9k2", "name": "Late night", "gains": [3, 2, 1, 0, 0, 0, 0, -1, -2, -3] }],
  "skip_silence": false,
  "reverb_enabled": false,
  "reverb_mix": 0.4,
  "reverb_decay": 3,
  "pitch_shift": false,

  "hotkey_bindings": { "playPause": "Space" },
  "hotkey_seek_seconds": 10,
  "global_hotkeys_enabled": false,

  "muted_servers": [3],
  "muted_conversations": [17]
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>muted_user_ids</Code>, 'number[]', 'Account ids whose channel/server messages this user has hidden. Doesn\'t affect DMs.'],
            [<Code>theme</Code>, 'string', 'Active skin/theme id.'],
            [<Code>custom_skins</Code>, 'object[]', 'User-created skins from the in-app skin editor.'],
            [<><Code>muted_servers</Code> / <Code>muted_conversations</Code></>, 'number[]', 'Chat server/conversation ids with notifications muted - distinct from muted_user_ids, which hides message content.'],
            [<Code>audio_fx</Code>, 'object', 'Equalizer panel effects beyond the bands: preamp, stereo width, saturation, compressor, cut filter, echo and 8D. Missing keys fall back to defaults and out-of-range numbers are clamped.'],
            [<Code>eq_user_presets</Code>, 'object[]', 'Band curves saved by name: { id ("user:…"), name, gains (one dB value per band) }.'],
            ['everything else', 'varies', 'Appearance, navigation layout, playback/EQ, and hotkey preferences - one field per Settings page toggle, named to match.'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          Every field is optional. On login, the client merges the server&apos;s copy into local state (muted lists
          union, everything else adopts the server&apos;s value if present) and pushes the merged whole object back.
        </p>
      </Section>

      <Section title="Playlist Folders">
        <p className="text-sm text-text-secondary">
          <Code>playlist_folders</Code> groups the user&apos;s playlists into folders. Same blob mechanics as{' '}
          <Code>user_preferences</Code> above: whole-array PATCH on <Code>/accounts/account/me/</Code>, no per-folder route.
        </p>
        <Pre>{`{
  "id": "f1",
  "name": "Favorites",
  "playlist_ids": [12, 34]
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>id</Code>, 'string', 'Client-generated folder id, round-trips unchanged'],
            [<Code>name</Code>, 'string', 'Folder display name'],
            [<Code>playlist_ids</Code>, 'number[]', 'Library playlist IDs in this folder'],
          ]}
        />
        <p className="text-xs text-text-muted">Limits: max 200 folders, max 500 playlist ids per folder.</p>
      </Section>


      <Section title="Listening History">
        <p className="text-sm text-text-secondary">
          <Code>listening_plays</Code> is a raw per-play log, one entry per listen, distinct from{' '}
          <Code>user_preferences[].playcount</Code> which is just a running total per song. Same blob mechanics:
          whole-array PATCH on <Code>/accounts/account/me/</Code>, or append a single play with{' '}
          <Code>POST /accounts/account/me/listening-plays/</Code>.
        </p>
        <Pre>{`{
  "song": 94086,
  "played_at": "2026-08-03T20:14:00Z"
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>song</Code>, 'number', 'API song id that was played'],
            [<Code>played_at</Code>, 'string', 'ISO 8601 timestamp of the play'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Capped at <span className="font-semibold text-text-primary">10,000 events</span>. Prefer the append
          route for live plays; the whole-array PATCH (debounced like <Code>user_preferences</Code>) is for
          bulk sync, e.g. merging an offline backlog.
        </p>
        <p className="text-sm text-text-secondary mt-2">
          <Code>POST /accounts/account/me/listening-plays/</Code> body:{' '}
          <Code>{'{ "song": 94086, "played_at": "2026-08-03T20:14:00Z" }'}</Code> (<Code>played_at</Code> optional,
          defaults to now). Returns <Code>201</Code> with <Code>{'{ "listening_plays": [...] }'}</Code> (newest
          first, capped like the PATCH path). Invalid <Code>song</Code> returns <Code>400</Code>.
        </p>
      </Section>


      <Section title="Donor File Storage" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Donors get <span className="font-semibold text-text-primary">1 GB</span> of private cloud storage for
          audio and image files, optionally shareable by link. All donor routes require{' '}
          <Code>Authorization: Token ...</Code> and <Code>is_donor = true</Code> (read it from{' '}
          <Code>GET /accounts/account/me/</Code>); non-donors get 403 <Code>&quot;Donor status is required.&quot;</Code>{' '}
          Paths below are relative to <Code>/accounts/</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Description']}
          rows={[
            ['GET', '/donor/files/', 'Donor', 'List files (newest first) + quota'],
            ['GET', '/donor/files/quota/', 'Donor', 'Quota only'],
            ['POST', '/donor/files/upload/', 'Donor', 'Upload a file (multipart, field "file")'],
            ['GET', '/donor/files/{file_id}/', 'Donor', 'File metadata'],
            ['PATCH', '/donor/files/{file_id}/', 'Donor', 'Rename and/or toggle sharing'],
            ['DELETE', '/donor/files/{file_id}/', 'Donor', 'Delete file and reclaim space'],
            ['GET', '/donor/files/{file_id}/download/', 'Donor', 'Stream own file (Range supported)'],
            ['GET', '/donor/shared/{share_token}/', 'None', 'Download a shared file'],
          ]}
        />

        <p className="text-xs text-text-muted font-semibold mt-3">Limits</p>
        <Table
          headers={['Limit', 'Value']}
          rows={[
            ['Total storage per donor', '1 GB (1073741824 bytes)'],
            ['Max single file', '100 MB'],
            ['Upload rate', '60 uploads per hour'],
            ['Audio types', '.mp3 .flac .wav .m4a .aac .ogg .opus .aiff .wma'],
            ['Image types', '.jpg .jpeg .png .gif .webp'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Quota is enforced on upload; deleting a file reclaims its size immediately. Other extensions are rejected with 400.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">File object</p>
        <Pre>{`{
  "file_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "filename": "custom-track.mp3",
  "mime_type": "audio/mpeg",
  "size": 8432100,
  "is_shared": false,
  "share_token": "f0e1d2c3b4a5968778695a4b3c2d1e0f",
  "share_url": "",
  "created_at": "2026-09-21T17:00:00.000000+00:00",
  "updated_at": "2026-09-21T17:00:00.000000+00:00"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>share_url</Code> is empty unless <Code>is_shared</Code> is true. <Code>share_token</Code> is
          generated at upload and never rotates.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Quota object</p>
        <Pre>{`{ "used": 52428800, "quota": 1073741824, "remaining": 1021313024 }`}</Pre>
        <p className="text-xs text-text-muted">
          Returned as <Code>quota</Code> on list, upload and delete responses, and bare from{' '}
          <Code>/donor/files/quota/</Code>. List returns <Code>{'{ "files": [...], "quota": {...} }'}</Code>;
          upload returns <Code>{'{ "file": {...}, "quota": {...} }'}</Code> (201); delete returns{' '}
          <Code>{'{ "detail": "Deleted.", "quota": {...} }'}</Code>.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Upload errors</p>
        <Table
          headers={['Status', 'Reason']}
          rows={[
            ['400', 'No file, invalid filename, extension not allowed, over 100 MB, or would exceed 1 GB (body includes current quota)'],
            ['403', 'Not a donor'],
            ['429', 'Upload rate limit exceeded'],
          ]}
        />

        <p className="text-xs text-text-muted font-semibold mt-3">Update (PATCH)</p>
        <p className="text-xs text-text-muted mb-2">
          Both fields optional. <Code>filename</Code> keeps the basename only (path segments stripped). Returns the
          updated file object with <Code>share_url</Code> populated when sharing is on. Turning sharing off disables the link
          without rotating the token.
        </p>
        <Pre>{`{ "filename": "renamed-track.mp3", "is_shared": true }`}</Pre>

        <p className="text-xs text-text-muted font-semibold mt-3">Download</p>
        <p className="text-xs text-text-muted">
          Both download routes stream with Range support (206), so they work as an <Code>&lt;audio&gt;</Code> src.
          Supports GET and HEAD. Add <Code>?download=1</Code> to force an attachment instead of inline playback. The
          shared route needs no auth and only works while <Code>is_shared</Code> is true. 404 means not found, not
          owned, deleted, or sharing disabled.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Sharing flow</p>
        <Pre>{`1. POST  /donor/files/upload/            -> file
2. PATCH /donor/files/<file_id>/         { "is_shared": true }
3. Copy share_url from the PATCH response
4. Anyone: GET <share_url>               (links never expire)
5. PATCH { "is_shared": false }, or DELETE, to revoke`}</Pre>
      </Section>


      <Section title="Two-Factor (OTP)" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/otp/setup/', 'Generate a new OTP secret + QR code for enrolling'],
            ['POST', '/accounts/otp/setup/', 'Confirm enrollment with a code from the authenticator app'],
          ]}
        />
        <Pre>{`// GET response
{
  "otp_enabled": false,
  "account_label": "someuser",
  "otp_secret": "JBSWY3DPEHPK3PXP",
  "provisioning_uri": "otpauth://totp/...",
  "qr_code": "data:image/png;base64,..."
}

// POST request
{ "otp_token": "123456" }
// Response: { "otp_enabled": true }`}</Pre>
      </Section>

      <Section title="Login Approval (sign in from another device)" defaultOpen={false}>
        <p className="text-xs text-text-muted">
          An alternative to typing an authenticator code. After a correct password the new device asks the account&apos;s
          already signed-in devices for a yes. Only for accounts with two-factor enabled (<Code>otp_enabled</Code>); others get{' '}
          <Code>{'400 { "detail": "Two-factor is not enabled for this account." }'}</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Description']}
          rows={[
            ['POST', '/accounts/auth/login/approval/', 'none', 'New device: send the password, get a pending request'],
            ['POST', '/accounts/auth/login/approval/{id}/poll/', 'none (secret)', 'New device: poll until approved or denied'],
            ['GET', '/accounts/account/login-approvals/', 'token', 'Signed-in device: requests waiting for a decision'],
            ['POST', '/accounts/account/login-approvals/{id}/{decision}/', 'token', <>Signed-in device: <Code>decision</Code> is <Code>approve</Code> or <Code>deny</Code></>],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">1. Request (new device)</p>
        <Pre>{`// POST /accounts/auth/login/approval/
{ "username": "myuser", "password": "secure-password" }

// 201
{ "id": "6f1c…", "secret": "kT3…", "code": "47", "expires_in": 120 }`}</Pre>
        <p className="text-xs text-text-muted">
          Show <Code>code</Code> on the new device&apos;s screen. Keep <Code>secret</Code> private: it is the only thing that can
          collect the result, and the server stores just its hash. A wrong password or disabled account returns{' '}
          <Code>{'400 { "detail": "Invalid username or password." }'}</Code> and counts toward the failed-login throttle. More
          than 5 live requests for the account returns <Code>429</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">2. Decide (signed-in device)</p>
        <p className="text-xs text-text-muted">
          <Code>GET /accounts/account/login-approvals/</Code> returns the live requests, newest first:
        </p>
        <Pre>{`[ { "id": "6f1c…", "code": "47", "ip": "203.0.113.7", "user_agent": "Mozilla/5.0 …", "created_at": "2026-10-04T12:00:00Z" } ]`}</Pre>
        <p className="text-xs text-text-muted">
          Show the <Code>code</Code>, <Code>ip</Code> and <Code>user_agent</Code>, and let the user compare the code with the one
          on the new device before approving. <Code>{'POST …/{id}/approve/'}</Code> or <Code>{'…/{id}/deny/'}</Code> returns{' '}
          <Code>{'{ "status": "approved" }'}</Code> or <Code>{'{ "status": "denied" }'}</Code>. A request that is unknown, not
          yours, already decided or older than 2 minutes returns <Code>{'404 { "detail": "This request has expired." }'}</Code>;
          any other <Code>decision</Code> returns <Code>400</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">3. Poll (new device)</p>
        <p className="text-xs text-text-muted">
          <Code>POST</Code> <Code>{'{ "secret": "kT3…" }'}</Code> every second or two. Responses:
        </p>
        <Table
          headers={['Body', 'Meaning']}
          rows={[
            [<Code>{'{ "status": "pending" }'}</Code>, 'Keep polling'],
            [<Code>{'{ "status": "denied" }'}</Code>, 'The user said no. Stop'],
            [<Code>{'{ "status": "approved", "token": "abc123…", "user": { … } }'}</Code>, <>Signed in. <Code>user</Code> has the same shape as <Code>GET /accounts/account/me/</Code></>],
            [<Code>{'{ "status": "expired" }'}</Code>, 'Timed out, or the token was already collected. Start over'],
            [<Code>{'404 { "status": "expired" }'}</Code>, 'Unknown id or wrong secret'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          New requests also push a <Code>login_approval.created</Code> event to the account&apos;s authenticated notifications
          sockets so signed-in devices can show the prompt immediately instead of waiting for a poll (see the Realtime Sockets
          tab). The event carries only the request <Code>id</Code>.
        </p>
        <p className="text-xs text-text-muted mt-2">
          The token is released exactly once: the request flips to consumed on the first approved poll, so a replay gets{' '}
          <Code>expired</Code>. Requests live for 2 minutes from creation.
        </p>
      </Section>

      <Section title="App Login (sign the desktop app in from the website)" defaultOpen={false}>
        <p className="text-xs text-text-muted">
          The website is already signed in, so it vouches for the desktop app, which gets a session of its own.
          The app opens the website with a challenge: the SHA-256 of a random <Code>verifier</Code>, in base64url
          without padding. Once the user agrees, the website gets a one-time code for it and sends that to the
          app&apos;s loopback server. A code works once, lasts 2 minutes and is no use without the verifier.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Description']}
          rows={[
            ['POST', '/accounts/account/app-login/', 'token', <><Code>{'{ challenge }'}</Code> to <Code>{'{ code, expires_in }'}</Code></>],
            ['POST', '/accounts/auth/app-login/', 'none', <><Code>{'{ code, verifier }'}</Code> to <Code>{'{ token, user }'}</Code></>],
          ]}
        />
      </Section>

      <Section title="Passkeys" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Sign in with a passkey (WebAuthn). A passkey is added from a signed-in account, then works on its own and
          returns the same <Code>{'{ token, user }'}</Code> as the other logins. It counts as two-factor, so an account
          with <Code>otp_enabled</Code> is not asked for a code.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Description']}
          rows={[
            ['POST', <Code>{'/accounts/auth/passkey/options/'}</Code>, 'none', 'Start a sign-in: get a challenge'],
            ['POST', <Code>{'/accounts/auth/passkey/login/'}</Code>, 'none', 'Finish a sign-in, get a token'],
            ['GET', <Code>{'/accounts/account/passkeys/'}</Code>, 'token', <><Code>{'{ "passkeys": [...] }'}</Code>, newest first</>],
            ['POST', <Code>{'/accounts/account/passkeys/register/options/'}</Code>, 'token', 'Start adding a passkey'],
            ['POST', <Code>{'/accounts/account/passkeys/register/'}</Code>, 'token', 'Finish adding a passkey'],
            ['PATCH', <Code>{'/accounts/account/passkeys/{id}/'}</Code>, 'token', <>Rename: <Code>{'{ "name": "Work laptop" }'}</Code></>],
            ['DELETE', <Code>{'/accounts/account/passkeys/{id}/'}</Code>, 'token', 'Remove'],
          ]}
        />
        <Pre>{`// Adding (signed in)
const { challenge_id, options } = await post('/accounts/account/passkeys/register/options/')
const cred = await navigator.credentials.create({
  publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
})
await post('/accounts/account/passkeys/register/', { challenge_id, credential: cred.toJSON(), name: 'Laptop' })

// Signing in (no username needed)
const start = await post('/accounts/auth/passkey/options/')
const got = await navigator.credentials.get({
  publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(start.options),
})
const { token, user } = await post('/accounts/auth/passkey/login/', { challenge_id: start.challenge_id, credential: got.toJSON() })`}</Pre>
        <p className="text-xs text-text-muted">
          A passkey is <Code>{'{ id, name, transports, backed_up, last_used_at, created_at }'}</Code>. Challenges work
          once and expire after 5 minutes. Up to 20 passkeys per account. The <Code>/account/passkeys/</Code> routes
          take a session token only, so an API key can&apos;t add a way to sign in. Closing the browser prompt never
          reaches the server: treat <Code>NotAllowedError</Code> as a cancel.
        </p>
        <p className="text-xs text-text-muted">
          Passkeys belong to <Code>juicewrldapi.com</Code>, so browsers only offer them there and on subdomains such as
          player.juicewrldapi.com. The Windows desktop app runs the prompt in a helper window; macOS and Linux desktop,
          Android, iOS and the CLI can list, rename and remove passkeys but not create or use them.
        </p>
      </Section>

      <Section title="API Keys" defaultOpen={false}>
        <p className="text-xs text-text-muted">
          Named keys for scripts and integrations. A key acts as its owner, limited by its scopes, and never raises the account's
          role. Send it as <Code>X-API-Key: jwapi_…</Code> or <Code>Authorization: ApiKey jwapi_…</Code> (<Code>X-API-Key</Code> is
          checked first). An unknown, revoked or inactive key returns <Code>401 "Invalid API key."</Code>
        </p>
        <Table
          headers={['Scope', 'GET / HEAD / OPTIONS', 'POST / PATCH / PUT / DELETE', 'Admin routes']}
          rows={[
            ['read', 'Yes', '403', '403'],
            ['write', 'Yes', 'Yes', '403'],
            ['admin', 'Yes', 'Yes', "Yes, if the user's role already allows it"],
          ]}
        />
        <p className="text-xs text-text-muted">
          Managing keys needs a session <Code>Authorization: Token</Code> and rejects API keys, so a leaked key can't mint more. Up to 25
          keys per user. The secret is returned once, on create; after that only <Code>key_prefix</Code> identifies the key.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/account/api-keys/', 'List keys (never includes the secret)'],
            ['POST', '/accounts/account/api-keys/', 'Create: name (1-100 chars) + non-empty scopes (read / write / admin)'],
            ['PATCH', '/accounts/account/api-keys/{id}/', 'Any of name, scopes, is_active - is_active: false revokes but keeps the row'],
            ['DELETE', '/accounts/account/api-keys/{id}/', 'Remove the key'],
          ]}
        />
        <Pre>{`// GET response
{
  "keys": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "name": "Discord bot",
      "key_prefix": "jwapi_a1b2c3d4",
      "scopes": ["read", "write"],
      "is_active": true,
      "last_used_at": "2026-10-10T18:30:00+00:00",
      "created_at": "2026-10-01T12:00:00+00:00"
    }
  ]
}

// POST 201 - the list-item fields plus, this one time only:
{
  "key": "jwapi_<full-secret-string>",
  "message": "Store this API key now. It will not be shown again."
}

// DELETE -> { "detail": "API key deleted." }
// Wrong id / another user's key -> 404 { "detail": "API key not found." }
// Bad name/scopes or a 26th key -> 400 ("Maximum of 25 API keys per user.")`}</Pre>
      </Section>
    </div>
  )
}

function EditorWorkflowTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Edit Proposals (Editor+)">
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/editor/proposals/', "List the logged-in editor's own proposals: paginated summaries, see Listing your proposals below"],
            ['POST', '/accounts/editor/proposals/', 'Submit a new proposal'],
            ['GET', '/accounts/editor/proposals/{id}/', 'Fetch a single proposal by id, any status - not just pending'],
            ['PATCH', '/accounts/editor/proposals/{id}/', 'Edit a still-pending proposal'],
            ['DELETE', '/accounts/editor/proposals/{id}/', 'Withdraw a proposal'],
          ]}
        />
        <p className="text-xs text-text-muted">
          <Code>change_type</Code> is <Code>"create"</Code>, <Code>"update"</Code>, or <Code>"delete"</Code>. <Code>"update"</Code> is by far the most common in practice.
        </p>
        <p className="text-xs text-text-muted">
          <Code>GET</Code> and <Code>POST</Code> both accept an optional <Code>channel</Code> param/field (slug);
          omit for the primary channel's proposal queue. Any signed-in account that isn't blocked can propose to
          any active channel, within the limits under Roles above.
        </p>
        <Pre>{`POST /accounts/editor/proposals/
Authorization: Token <token>
Content-Type: application/json

{
  "change_type": "update",
  "song": 94086,
  "title": "Song Title",
  "editor_notes": "",
  "proposed_data": {
    "lyrics": "..."
  }
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Description']}
          rows={[
            [<Code>change_type</Code>, 'string', '"create" | "update" | "delete"'],
            [<Code>song</Code>, 'number | null', 'Internal song ID (song.id, not public_id); null for a "create" proposal'],
            [<Code>title</Code>, 'string', 'Song title for display purposes'],
            [<Code>editor_notes</Code>, 'string', 'Optional notes from the editor'],
            [<Code>proposed_data</Code>, 'object', 'Only the fields being changed'],
          ]}
        />
        <p className="text-xs text-text-muted">
          To re-submit a stale/stuck pending proposal, <Code>DELETE</Code> it then <Code>POST</Code> the same data again as a fresh proposal (there's no separate "resubmit" endpoint).
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Proposal object shape:</p>
        <Pre>{`{
  "id": 167,
  "editor_username": "freakypallet",
  "editor_id": 12,
  "channel_slug": "compilation",
  "song": 94086,
  "song_public_id": 163,
  "change_type": "update",
  "title": "Song Title",
  "proposed_data": { "lyrics": "..." },
  "original_proposed_data": { "lyrics": "..." },
  "applied_data": {},
  "revised_by_admin": false,
  "original_snapshot": { /* Full song fields at time of proposal */ },
  "editor_notes": "",
  "status": "pending",
  "reviewer_username": null,
  "review_notes": "",
  "edit_count": 0,
  "last_edited_at": null,
  "created_at": "2026-06-16T22:07:24.970047Z",
  "reviewed_at": null
}`}</Pre>
        <p className="text-xs text-text-muted"><Code>status</Code> is one of <Code>pending</Code>, <Code>approved</Code>, <Code>rejected</Code>, <Code>reversed</Code>.</p>

        <p className="text-xs text-text-muted font-semibold mt-4">Listing your proposals</p>
        <p className="text-xs text-text-muted">
          <Code>GET /accounts/editor/proposals/</Code> returns a page of summaries, newest first. It used to return a bare
          array of full proposals; read <Code>results</Code> now.
        </p>
        <Table
          headers={['Param', 'Type', 'Description']}
          rows={[
            [<Code>channel</Code>, 'string', 'Optional channel slug, as above'],
            [<Code>limit</Code>, 'number', 'Page size, default 50, clamped to 1–200. Non-numeric falls back to the default'],
            [<Code>offset</Code>, 'number', 'Rows to skip, default 0'],
            [<Code>batch</Code>, 'string', <>Only the proposals of one batch (see Batch submission below)</>],
          ]}
        />
        <Pre>{`GET /accounts/editor/proposals/?channel=comp&limit=50&offset=0
Authorization: Token <token>`}</Pre>
        <Pre>{`{
  "count": 312,
  "limit": 50,
  "offset": 0,
  "results": [
    {
      "id": 167,
      "editor_username": "freakypallet",
      "editor_id": 12,
      "channel_slug": "comp",
      "song": 94086,
      "song_public_id": 163,
      "change_type": "update",
      "title": "Song Title",
      "revised_by_admin": false,
      "editor_notes": "",
      "status": "pending",
      "reviewer_username": null,
      "review_notes": "",
      "edit_count": 0,
      "last_edited_at": null,
      "created_at": "2026-06-16T22:07:24.970047Z",
      "reviewed_at": null,
      "changed_fields": ["lyrics"]
    }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          A summary is the proposal object above without <Code>proposed_data</Code>, <Code>original_proposed_data</Code>,{' '}
          <Code>applied_data</Code> and <Code>original_snapshot</Code>, which carry song data such as full lyrics. In their
          place, <Code>changed_fields</Code> lists the keys of <Code>proposed_data</Code>, sorted, so a row can say what the
          proposal touches. When a proposal is expanded, fetch <Code>{'GET /accounts/editor/proposals/{id}/'}</Code> for the
          full object, including the diff fields.
        </p>
        <p className="text-xs text-text-muted">
          There are more pages while <Code>offset + results.length &lt; count</Code>. The admin queue
          (<Code>/accounts/admin/proposals/</Code>, Admin tab) is unchanged: unpaginated, with <Code>proposed_data</Code> and
          the trimmed <Code>original_snapshot</Code> inline.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Batch submission</p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['POST', '/accounts/editor/proposals/batch/', 'Submit many proposals in one request (JSON)'],
            ['POST', '/accounts/editor/proposals/batch/withdraw/', 'Withdraw a whole batch, or a list of your pending proposals'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Proposals sent together share a <Code>batch_id</Code>, so a reviewer can approve or reject them in one call (Admin
          tab, Batch Review). Each item takes the same fields as a single <Code>POST /accounts/editor/proposals/</Code>. A
          batch holds up to 5000 items.
        </p>
        <Pre>{`POST /accounts/editor/proposals/batch/
Authorization: Token <token>
Content-Type: application/json

{
  "channel": "optional, channel slug",
  "items": [
    { "change_type": "update", "song": 94086, "title": "Song A", "proposed_data": { "bpm": 140 } },
    { "change_type": "update", "song": 94087, "title": "Song B", "proposed_data": { "key": "C minor" }, "editor_notes": "per the stems" }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          Every item is validated before anything is saved. If any item is invalid, the response is a <Code>400</Code> and no
          proposal is created:
        </p>
        <Pre>{`{
  "detail": "1 of 2 items are invalid; nothing was submitted.",
  "errors": [
    { "index": 1, "errors": { "non_field_errors": ["A song is required for update or delete proposals."] } }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">On success (<Code>201</Code>):</p>
        <Pre>{`{
  "batch_id": "3f0c9d52-6a1e-4f7b-9d0e-1c2b3a4d5e6f",
  "count": 2,
  "auto_approved": 0,
  "pending": 2,
  "proposals": [ /* proposal objects, in item order */ ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          For a trusted editor (<Code>auto_approve_proposals</Code>) the items are applied in order straight away. If one
          fails, it and every item after it stay <Code>pending</Code> for a reviewer, and the response adds{' '}
          <Code>{'"auto_approve_error": { "id": 171, "detail": "..." }'}</Code>. Discord gets one summary post for the batch,
          not one per proposal.
        </p>
        <p className="text-xs text-text-muted">
          Every proposal object carries <Code>batch_id</Code> (<Code>null</Code> for proposals submitted on their own).{' '}
          <Code>{'GET /accounts/editor/proposals/?batch=<batch_id>'}</Code> lists one batch.
        </p>
        <p className="text-xs text-text-muted">
          To withdraw, send <Code>{'{ "batch_id": "..." }'}</Code> or <Code>{'{ "ids": [171, 172] }'}</Code> to{' '}
          <Code>/batch/withdraw/</Code>. Only your own pending proposals are withdrawn; the others come back as{' '}
          <Code>skipped</Code>. Ids that aren&apos;t yours return a <Code>404</Code> with <Code>missing_ids</Code>, and nothing is
          withdrawn. The response has the batch-result shape described under Batch Review on the Admin tab.
        </p>
      </Section>


      <Section title="Applications (artist only)">
        <p className="text-sm text-text-secondary">
          Only artist cover-folder applications remain. Editor and contributor applications are closed: anyone
          signed in proposes, and trusted reviewers are picked by the team on the Discord server.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/application/?type=artist', 'Your latest artist application (null if none)'],
            ['POST', '/accounts/application/', 'Submit an artist application'],
          ]}
        />
        <Pre>{`POST /accounts/application/

{
  "application_type": "artist",
  "motivation": "required, why you want a folder",
  "contact": "optional",
  "portfolio": "optional: links to your work",
  "artist_folder": "optional: the folder you'd like under Cover Arts/"
}`}</Pre>
        <p className="text-xs text-text-muted">
          A <Code>GET</Code> without <Code>type=artist</Code>, or a <Code>POST</Code> for <Code>editor</Code> or{' '}
          <Code>contributor</Code>, answers <Code>410</Code> with <Code>{'{detail, code: "applications_closed", discord_url}'}</Code>.
          A taken or reserved <Code>artist_folder</Code> is a 400, and so is applying while already an artist or with one
          still pending.
        </p>
      </Section>


      <Section title="Editor Leaderboard">
        <MethodPath method="GET" path={`/accounts/editor/leaderboard/`} />
        <p className="text-xs text-text-muted mb-2">Ranked by approved proposal count. No auth required to view.</p>
        <Pre>{`[
  {
    "rank": 1,
    "user_id": 12,
    "username": "freakypallet",
    "discord_username": "freakypallet",
    "discord_avatar": "https://cdn.discordapp.com/avatars/...",
    "approved_count": 214,
    "badges": [
      {
        "slug": "hundred-club",
        "name": "100 Club",
        "description": "100 approved edits",
        "icon": "🏅",
        "category": "milestone",
        "note": "",
        "awarded_at": "...",
        "awarded_by_username": null
      }
    ]
  }
]`}</Pre>
      </Section>


      <Section title={"Badge Catalog"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">GET</strong> <Code>{"/accounts/badges/"}</Code> (editor or admin) lists every badge that exists, not just the ones a user holds.</p>
          <Pre>{`[
  {
    "slug": "hundred-club",
    "name": "100 Club",
    "description": "100 approved edits",
    "icon": "🏅",
    "category": "milestone",
    "threshold": 100,       // approved-edit count that earns it, null for badges without one
    "is_manual": false      // true = only awarded by an admin, never automatically
  }
]`}</Pre>
        </div>
      </Section>

      <Section title="Comp File Proposals: Overview" defaultOpen={false}>
        <p className="text-sm text-text-secondary leading-relaxed">
          A second, separate proposal pipeline from song-data Edit Proposals above. This one is for changes to the{' '}
          <span className="font-semibold text-text-primary">compilation&apos;s files themselves</span> (uploading a
          new file, replacing one, moving/renaming a file or a whole folder, or deleting a file or folder), submitted
          by contributors and reviewed by admins or managers. Everything under <Code>/accounts/contributor/</Code>{' '}
          requires <Code>is_contributor</Code> (globally or via a comp-channel membership); everything under{' '}
          <Code>/accounts/admin/comp-proposals/</Code> requires admin or manager (again, globally or per-channel);{' '}
          <Code>/accounts/admin/comp-files/</Code> requires <Code>is_administrator</Code>.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Comp-channel scoped: list, create, review, and history calls only see that channel&apos;s proposals and
          files. Pass <Code>?channel=</Code>/a <Code>channel</Code> field on every endpoint below, same as the
          Files &amp; Stream tab. Staging storage lives under <Code>comp_staging/&lt;slug&gt;/proposals/</Code> per
          channel (the primary channel keeps the older unprefixed <Code>comp_staging/proposals/</Code> path).
        </p>
        <p className="text-xs text-text-muted mt-2">
          <span className="font-semibold text-text-primary">Song path sync (server-side, automatic):</span> when a
          comp file&apos;s path changes, the API updates matching <Code>Song.path</Code> values without a separate
          call. A single-file <Code>move</Code> (renames count) updates that one <Code>Song.path</Code>;{' '}
          <Code>rename_folder</Code>/<Code>move_folder</Code> updates every affected file&apos;s <Code>Song.path</Code>{' '}
          by swapping the folder prefix. <Code>delete</Code>/<Code>delete_folder</Code> leave <Code>Song.path</Code>{' '}
          untouched since the files are archived, not destroyed &mdash; refetch song data after a folder move/rename
          is approved to pick up the already-updated paths.
        </p>
      </Section>


      <Section title="Contributor: Comp File Proposals" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/contributor/proposals/', "List the logged-in contributor's own comp-file proposals"],
            ['POST', '/accounts/contributor/proposals/', 'Submit a new comp-file proposal (multipart)'],
            ['PATCH', '/accounts/contributor/proposals/{id}/', 'Edit a still-pending proposal (multipart)'],
            ['DELETE', '/accounts/contributor/proposals/{id}/', 'Withdraw a proposal'],
          ]}
        />
        <p className="text-xs text-text-muted">
          The two write endpoints send <Code>multipart/form-data</Code>, not JSON. The request carries the actual
          file being uploaded/replaced alongside the metadata fields. Send{' '}
          <Code>Authorization: Token &lt;token&gt;</Code> and deliberately{' '}
          <span className="font-semibold text-text-primary">omit</span> <Code>Content-Type</Code> so the browser
          sets the multipart boundary itself. Setting it manually breaks the boundary, and the server can&apos;t
          parse the body.
        </p>
        <Pre>{`POST /accounts/contributor/proposals/
Authorization: Token <token>
Content-Type: multipart/form-data; boundary=... (set automatically, do not set this header yourself)

FormData:
  change_type       "upload" | "replace" | "move" | "delete" | "create_folder"
                    | "rename_folder" | "move_folder" | "delete_folder"
  file_path         "Compilation/Unreleased/Song.mp3"     // target path; a folder path for the folder change types
  destination_path  "Compilation/Unreleased/New Name.mp3" // "move", "rename_folder", "move_folder" only
  contributor_notes "optional"
  is_new_leak       "true" | "false"                      // optional, "upload"/"replace" only; defaults to false
  file              <binary>                              // only for "upload"/"replace"
  channel           "optional, channel slug, defaults to the primary channel"`}</Pre>
        <p className="text-xs text-text-muted mt-2">
          <Code>create_folder</Code> takes only <Code>file_path</Code> (the new folder&apos;s path, with no
          extension), with no <Code>file</Code> and no <Code>destination_path</Code>. On approval the empty folder is
          created under <Code>comp/</Code>, ready to be filled with upload proposals.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Chunked upload (files &ge; 16&nbsp;MB):</p>
        <p className="text-xs text-text-muted">
          For an <Code>upload</Code>/<Code>replace</Code> whose file is 16&nbsp;MB or larger, send it in pieces
          instead of one multipart body &mdash; the single-request path above is prone to timing out or getting
          dropped mid-transfer at that size. The three calls below replace a single{' '}
          <Code>POST /accounts/contributor/proposals/</Code> for that file only; every other <Code>change_type</Code>
          (including small uploads) still uses the plain multipart endpoint.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['POST', '/accounts/contributor/proposals/upload/init/', 'Start a chunked upload, get an upload_id and chunk size'],
            ['POST', '/accounts/contributor/proposals/upload/chunk/', 'Upload one chunk (multipart, repeat per chunk_index)'],
            ['POST', '/accounts/contributor/proposals/upload/complete/', 'Finish the upload and create the proposal from the assembled file'],
          ]}
        />
        <Pre>{`POST /accounts/contributor/proposals/upload/init/
Authorization: Token <token>
Content-Type: application/json

{ "filename": "Song.wav", "total_size": 41943040, "channel": "optional, defaults to the primary channel" }

→ { "upload_id": "...", "chunk_size": 8388608, "total_chunks": 5 }

POST /accounts/contributor/proposals/upload/chunk/          (multipart, repeat for every chunk_index)
Authorization: Token <token>

FormData:
  upload_id     "..."                    // from init
  chunk_index   "0"                      // 0-based, in order
  chunk         <binary>                 // file.slice(start, end) for this chunk_size
  channel       "optional, same as init"

POST /accounts/contributor/proposals/upload/complete/        (once every chunk has been uploaded)
Authorization: Token <token>
Content-Type: application/json

{
  "upload_id": "...",
  "change_type": "upload" | "replace",
  "file_path": "Compilation/Unreleased/Song.wav",
  "destination_path": "optional, \\"replace\\" only",
  "contributor_notes": "optional",
  "is_new_leak": false,                 // optional, defaults to false
  "channel": "optional, same as init"
}

→ the same comp file proposal object shape as the plain multipart endpoint`}</Pre>
        <p className="text-xs text-text-muted">
          Chunks must be uploaded in order and each must match <Code>chunk_size</Code> from <Code>init</Code> (the
          last chunk may be shorter, up to the remainder of <Code>total_size</Code>). <Code>complete</Code> fails if
          any chunk is missing.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Folder change types</p>
        <p className="text-xs text-text-muted">
          No file is attached for any of the three &mdash; sending <Code>file</Code> on a folder proposal is
          rejected with a <Code>file</Code> field error. <Code>file_path</Code>/<Code>destination_path</Code> are
          comp-root-relative folder paths, forward slashes, no leading slash.
        </p>
        <Table
          headers={['change_type', 'Use when', 'destination_path']}
          rows={[
            [<Code>rename_folder</Code>, 'Only the final folder segment changes; parent stays the same', 'Required &mdash; must share the same parent as file_path'],
            [<Code>move_folder</Code>, 'The folder moves under a different parent directory', 'Required &mdash; must have a different parent than file_path'],
            [<Code>delete_folder</Code>, 'Archive and remove every active file in the folder, then remove it', 'Omit &mdash; not accepted'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Both rename and move require the source folder to exist and contain at least one active indexed file, and
          the destination to not already exist. Using the wrong one of the two for a same-vs-different-parent change
          is a 400: <Code>destination_path</Code>: &quot;Rename must keep the folder in the same parent
          directory.&quot; or &quot;Move must place the folder under a different parent directory.&quot;
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">
          Auto-approve (trusted contributors, i.e. <Code>auto_approve_comp_proposals</Code>):
        </p>
        <p className="text-xs text-text-muted">
          <Code>rename_folder</Code> and <Code>move_folder</Code> get instant approval like <Code>upload</Code>/
          <Code>replace</Code>/<Code>move</Code>/<Code>create_folder</Code>. <Code>delete</Code> and{' '}
          <Code>delete_folder</Code> are <span className="font-semibold text-text-primary">never</span> auto-approved
          &mdash; both always go to manual review regardless of trust status. See Admin: Comp File Proposal Review
          below for the extra approval gates on <Code>delete_folder</Code> specifically.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Folder proposal object shape (rename_folder):</p>
        <Pre>{`{
  "id": 42,
  "contributor_username": "someone",
  "contributor_id": 7,
  "channel_slug": "comp",
  "file_path": "Era Name/Old Folder",
  "destination_path": "Era Name/New Folder",
  "change_type": "rename_folder",
  "staging_filename": "",
  "original_snapshot": {
    "folder": "Era Name/Old Folder",
    "files": [
      "Era Name/Old Folder/song1.mp3",
      "Era Name/Old Folder/song2.mp3"
    ]
  },
  "contributor_notes": "Fixing typo in folder name",
  "is_new_leak": false,
  "status": "pending",
  "reviewer_username": null,
  "review_notes": "",
  "applied_commit_id": "",
  "edit_count": 0,
  "last_edited_at": null,
  "created_at": "...",
  "reviewed_at": null
}`}</Pre>
        <p className="text-xs text-text-muted">
          For all three folder change types, <Code>staging_filename</Code> is always empty (no upload involved), and{' '}
          <Code>original_snapshot</Code> on <Code>move_folder</Code>/<Code>delete_folder</Code> lists every active
          file the change will affect as <Code>{'{ folder, files: [...] }'}</Code>, useful for showing an
          &quot;affected files&quot; list on a pending proposal.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Comp file proposal object shape:</p>
        <Pre>{`{
  "id": 55,
  "contributor_username": "someuser",
  "contributor_id": 12,
  "channel_slug": "compilation",
  "file_path": "Compilation/Unreleased/Song.mp3",
  "destination_path": null,
  "change_type": "replace",
  "staging_filename": "staged-a1b2c3.mp3",
  "original_snapshot": { /* file metadata before this change */ },
  "contributor_notes": "Higher quality rip",
  "is_new_leak": false,
  "status": "pending",
  "reviewer_username": null,
  "review_notes": "",
  "applied_commit_id": null,
  "edit_count": 0,
  "created_at": "...",
  "reviewed_at": null
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>status</Code> is <Code>pending</Code>, <Code>approved</Code>, <Code>rejected</Code>, or{' '}
          <Code>reversed</Code>. <Code>staging_filename</Code> points at the uploaded file sitting in staging until
          an admin approves it; <Code>applied_commit_id</Code> is set once approval actually lands the change.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Batch submission (many files at once)</p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['POST', '/accounts/contributor/proposals/upload/stage/', <>Stage many small files in one multipart request; returns an <Code>upload_id</Code> per file</>],
            ['POST', '/accounts/contributor/proposals/batch/', 'Submit many comp-file proposals as one ordered batch (JSON)'],
            ['POST', '/accounts/contributor/proposals/batch/withdraw/', 'Withdraw a whole batch, or a list of your pending proposals'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Use a batch for changes that touch many files: re-uploading a whole comp, clearing a folder and filling it again,
          mass moves. A batch is ordered. Each item is validated against the comp as the items before it leave it, so one
          batch can delete a folder and then upload new files to the same paths. Approval applies the items in the same order.
        </p>
        <p className="text-xs text-text-muted">
          <span className="font-semibold text-text-primary">1. Get the files onto the server.</span> Each upload in a batch is
          referenced by an <Code>upload_id</Code>:
        </p>
        <ul className="text-xs text-text-muted list-disc pl-5 space-y-1">
          <li>
            Small files: <Code>POST /accounts/contributor/proposals/upload/stage/</Code>, multipart, with one{' '}
            <Code>files</Code> field per file. Up to 100 files per request, each at most 100 MB. Keep each request&apos;s total
            size reasonable and send more requests for the rest.
          </li>
          <li>
            Large files (16 MB and up): <Code>upload/init/</Code> and <Code>upload/chunk/</Code> as described above, but
            don&apos;t call <Code>upload/complete/</Code>. Put the <Code>upload_id</Code> in the batch instead.
          </li>
        </ul>
        <Pre>{`POST /accounts/contributor/proposals/upload/stage/
Authorization: Token <token>
FormData:
  files     <binary>   // repeat per file; the filename needs an allowed comp extension
  files     <binary>
  channel   "optional, channel slug"

→ { "uploads": [ { "upload_id": "...", "filename": "Song.mp3", "size": 5123456 } ] }   // same order as sent`}</Pre>
        <p className="text-xs text-text-muted">
          If any file is rejected, none of the request&apos;s files are kept. Staged uploads that no batch uses expire after 24
          hours.
        </p>
        <p className="text-xs text-text-muted">
          <span className="font-semibold text-text-primary">2. Submit the batch.</span>
        </p>
        <Pre>{`POST /accounts/contributor/proposals/batch/
Authorization: Token <token>
Content-Type: application/json

{
  "channel": "optional, channel slug",
  "contributor_notes": "optional, default for every item",
  "is_new_leak": false,
  "items": [
    { "change_type": "delete_folder", "file_path": "Era Name" },
    { "change_type": "upload", "file_path": "Era Name/Song.mp3", "upload_id": "..." },
    { "change_type": "upload", "file_path": "Era Name/Song (Alt).wav", "upload_id": "...", "contributor_notes": "per-item notes win", "is_new_leak": true },
    { "change_type": "move", "file_path": "Misc/Old.mp3", "destination_path": "Era Name/Old.mp3" }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          Items take the same fields as a single proposal, except that the file is given as <Code>upload_id</Code>: required
          for <Code>upload</Code> and <Code>replace</Code>, rejected on every other change type, and usable once per batch.
          The <Code>upload_id</Code> must belong to you, be fully received, and be in the same channel. A batch holds up to
          5000 items.
        </p>
        <p className="text-xs text-text-muted">
          Every item is validated before anything is created. If any item is invalid, the response is a <Code>400</Code> and
          nothing is submitted. Your staged uploads are kept, so you can fix the batch and send it again:
        </p>
        <Pre>{`{
  "detail": "1 of 4 items are invalid; nothing was submitted.",
  "errors": [
    { "index": 3, "errors": { "destination_path": ["An active file already exists at the destination."] } }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          On success (<Code>201</Code>) the response has the same shape as an editor batch: <Code>batch_id</Code>,{' '}
          <Code>count</Code>, <Code>auto_approved</Code>, <Code>pending</Code> and <Code>proposals</Code> (comp proposal
          objects, in item order). The staged uploads become the proposals&apos; staged files, and their{' '}
          <Code>upload_id</Code>s can&apos;t be used again.
        </p>
        <p className="text-xs text-text-muted">
          Auto-approve: a trusted contributor&apos;s batch is applied straight away, in order, only when it contains no{' '}
          <Code>delete</Code> or <Code>delete_folder</Code> item. Otherwise the whole batch waits for review, because uploads
          that rely on a pending delete would fail if applied ahead of it. If an auto-applied item fails, it and every item
          after it stay <Code>pending</Code>, and the response adds <Code>auto_approve_error</Code>.
        </p>
        <p className="text-xs text-text-muted">
          To clear out a comp before re-uploading it, note that <Code>delete_folder</Code> items need a second administrator
          to approve (Admin tab), while per-file <Code>delete</Code> items can be approved by the channel&apos;s manager.
        </p>
        <p className="text-xs text-text-muted">
          Every comp proposal object carries <Code>batch_id</Code>;{' '}
          <Code>{'GET /accounts/contributor/proposals/?batch=<batch_id>'}</Code> lists one batch. <Code>/batch/withdraw/</Code>{' '}
          works like the editor one and also deletes the withdrawn proposals&apos; staged files.
        </p>
      </Section>

    </div>
  )
}

function AdminTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Admin: User Lookup" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/users/', 'List all users. Filter: ?role=editor|contributor|manager|news|administrator|applicant'],
            ['GET', '/accounts/admin/users/{user_id}/', 'Single user detail: role, is_active, Discord info, proposal counts, badges'],
            ['PATCH', '/accounts/admin/users/{user_id}/', 'Update role, is_active, auto_approve_proposals, or contributor/manager/news flags'],
          ]}
        />
        <Pre>{`PATCH /accounts/admin/users/{user_id}/

{
  "role": "contributor",            // "editor" | "contributor" | "manager" | "news" | "applicant"
  "is_active": true,
  "auto_approve_proposals": false,
  "contributor_enabled": true,
  "manager_enabled": false,
  "news_enabled": true,
  "auto_approve_comp_proposals": false
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>contributor_enabled</Code>, 'boolean', 'Whether this user has comp-file proposal access, independent of role string'],
            [<Code>manager_enabled</Code>, 'boolean', 'Whether this user can review proposals/comp-proposals without full admin access, independent of role string'],
            [<Code>news_enabled</Code>, 'boolean', <>Whether this user can post/edit/delete news and upload news attachments (see the News tab). <Code>false</Code> revokes it; <Code>{'role: "news"'}</Code> only ever grants. Filter the list with <Code>?role=news</Code></>],
            [<Code>auto_approve_comp_proposals</Code>, 'boolean', "Skip manual review and apply this user's comp-file proposals automatically"],
            [<><Code>date_joined</Code>, <Code>last_login</Code></>, 'ISO8601 / null', 'Read-only: account creation and last login'],
            [<><Code>proposal_count</Code>, <Code>approved_count</Code></>, 'number', "Read-only: this user's song-edit proposal submissions and how many were approved"],
            [<Code>comp_proposal_count</Code>, 'number', "Read-only: this user's total comp-file proposal submissions"],
            [<Code>comp_approved_count</Code>, 'number', 'Read-only: how many of those were approved'],
          ]}
        />
        <p className="text-xs text-text-muted">
          These fields grant access <span className="font-semibold text-text-primary">globally</span>. For a
          per-channel grant instead, use Admin: Channels below.
        </p>
        <p className="text-xs text-text-muted">Requires admin token (<Code>is_administrator: true</Code>).</p>

        <p className="text-sm font-medium text-text-primary mt-4 mb-1">Award a badge</p>
        <Pre>{`POST /accounts/admin/users/{user_id}/badges/`}</Pre>
        <p className="text-xs text-text-muted mb-2">
          Grants a manual badge to a user. Admin only. Only badges with <Code>is_manual: true</Code> in the Badge Catalog
          (Editor Workflow tab) can be granted here; the rest are awarded automatically from approved-edit counts.
        </p>
        <Pre>{`// Request
{ "slug": "community-pillar", "note": "optional text", "proposal_id": 123 }

// Response (201)
{ "slug": "community-pillar", "name": "...", "description": "...", "icon": "...", "category": "...", "note": "optional text", "awarded_at": "...", "awarded_by_username": "admin" }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>note</Code> and <Code>proposal_id</Code> (a song-edit proposal to attach as the reason) are optional; an unknown{' '}
          <Code>proposal_id</Code> is ignored. Errors: <Code>{'404 { "detail": "User not found." }'}</Code>, and{' '}
          <Code>{'400 { "detail": ... }'}</Code> for an unknown badge, an automatic badge (<Code>This badge is awarded automatically and
          cannot be granted manually.</Code>) or a badge the user already holds (<Code>This editor already has that badge.</Code>).
        </p>
      </Section>


      <Section title="Admin: Channels" defaultOpen={false}>
        <p className="text-sm text-text-secondary leading-relaxed">
          Manages the <span className="font-semibold text-text-primary">comp</span> channels referenced throughout
          this doc (Files &amp; Stream&apos;s <Code>?channel=</Code>, proposal/comp-proposal scoping, per-channel{' '}
          <Code>memberships</Code>), not News channels, a separate system. Exactly one channel has{' '}
          <Code>is_primary: true</Code>; it can never be deactivated and its <Code>is_active</Code> can&apos;t be
          changed.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/channels/', 'List all channels, including inactive ones (adds id/is_active/sort_order over the public /files/channels/ list)'],
            ['POST', '/accounts/admin/channels/', 'Create a channel and its disk folders'],
            ['PATCH', '/accounts/admin/channels/{id}/', 'Update name, description, sort_order, is_active'],
            ['DELETE', '/accounts/admin/channels/{id}/', "Deactivate (not a hard delete; files aren't touched). Primary can't be deleted"],
            ['GET', '/accounts/admin/channels/{id}/members/', "List the channel's per-user role memberships"],
            ['POST', '/accounts/admin/channels/{id}/members/', "Create or update one user's editor/contributor/manager flags for this channel"],
          ]}
        />
        <Pre>{`POST /accounts/admin/channels/

{
  "name": "alrdywrld",
  "description": "optional",
  "slug": "optional",
  "root_dirname": "optional",
  "sort_order": 0
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>slug</Code> and the <Code>comp_&lt;slug&gt;</Code> disk root are generated from{' '}
          <Code>name</Code> when omitted. A new channel is never primary.
        </p>
        <Pre>{`PATCH /accounts/admin/channels/{id}/

{
  "name": "optional",
  "description": "optional",
  "sort_order": "optional",
  "is_active": true             // reactivate a previously-deactivated channel; no-op/rejected on the primary channel
}`}</Pre>
        <Table
          headers={['Field', 'Type', 'Meaning']}
          rows={[
            [<Code>id</Code>, 'number', 'Numeric id, used in the URL, not the slug'],
            [<Code>slug</Code>, 'string', 'Stable identifier used as the ?channel= query value elsewhere'],
            [<Code>is_primary</Code>, 'boolean', 'True on exactly one channel, the default when ?channel= is omitted'],
            [<Code>is_active</Code>, 'boolean', "False after DELETE; deactivated channels are hidden, not erased"],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Set a member&apos;s flags:</p>
        <Pre>{`POST /accounts/admin/channels/{id}/members/

{
  "user_id": 42,
  "editor_enabled": true,
  "contributor_enabled": true,
  "manager_enabled": false,
  "auto_approve_proposals": false,
  "auto_approve_comp_proposals": false
}`}</Pre>
        <p className="text-xs text-text-muted">
          Adding a member with every flag omitted/false still creates the membership row (visible in the channel&apos;s
          member list) with no access yet; flags are toggled afterward. On the{' '}
          <span className="font-semibold text-text-primary">primary</span> channel specifically, setting these
          flags also mirrors the old global profile flags (<Code>is_editor</Code>, etc).
        </p>
        <p className="text-xs text-text-muted">
          Admins implicitly get every active channel with every role flag on in{' '}
          <Code>memberships</Code> (see Roles above); everyone else only sees channels they were explicitly added
          to.
        </p>
        <p className="text-xs text-text-muted">Requires admin token (<Code>is_administrator: true</Code>).</p>
      </Section>


      <Section title="Admin: Eras &amp; Albums" defaultOpen={false}>
        <p className="text-sm text-text-secondary leading-relaxed">
          CRUD for the <Code>Era</Code> and <Code>Album</Code> catalog objects surfaced read-only on the public{' '}
          <Code>/eras/</Code> and <Code>/albums/</Code> endpoints (Songs tab). Requires admin token (
          <Code>is_administrator: true</Code>) plus OTP enabled.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-2">Eras</p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/eras/', 'All eras, ordered by name'],
            ['POST', '/accounts/admin/eras/', 'Create an era'],
            ['PATCH', '/accounts/admin/eras/{id}/', 'Update an era; only include fields you want to change'],
            ['DELETE', '/accounts/admin/eras/{id}/', 'Delete an era'],
          ]}
        />
        <Pre>{`POST /accounts/admin/eras/

{
  "name": "Late 2019",       // required
  "description": "",         // optional
  "time_frame": "",          // optional
  "play_count": 0             // optional, defaults to 0
}`}</Pre>
        <p className="text-xs text-text-muted">Same body shape for <Code>PATCH</Code>, any subset of fields. Both return the era object; <Code>DELETE</Code> returns <Code>{'{ "detail": "Era deleted." }'}</Code>.</p>

        <p className="text-xs text-text-muted font-semibold mt-4">Albums</p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/albums/', 'All albums, ordered by title, each with a nested artist object'],
            ['POST', '/accounts/admin/albums/', 'Create an album'],
            ['PATCH', '/accounts/admin/albums/{id}/', 'Update an album; only include fields you want to change'],
            ['DELETE', '/accounts/admin/albums/{id}/', 'Delete an album'],
          ]}
        />
        <Pre>{`POST /accounts/admin/albums/

{
  "title": "Death Race for Love",   // required
  "artist_id": 1,                    // required, FK to an existing Artist
  "release_date": "2019-03-08",      // required, YYYY-MM-DD
  "type": "Album",                   // optional, e.g. "Album" | "EP" | "Single"
  "description": "",                 // optional
  "cover_url": "",                    // optional, cover art URL
  "play_count": 0,                    // optional, defaults to 0
  "songs": [                          // optional, ordered tracklist
    { "order": 1, "path": "Released/DRFL/Empty.flac" },
    { "order": 2, "path": "Released/DRFL/Maze.flac" }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          Each <Code>songs</Code> entry is <Code>{'{ order, path }'}</Code>; the backend re-sorts the array by{' '}
          <Code>order</Code> on save, so send it unsorted if convenient.
        </p>
        <p className="text-xs text-text-muted">
          <Code>PATCH</Code> takes the same fields as <Code>POST</Code>. Sending <Code>songs</Code> replaces the
          entire tracklist, same whole-array semantics as the blob fields on{' '}
          <Code>/accounts/account/me/</Code> above &mdash; there is no per-track add/remove route.
        </p>
        <p className="text-xs text-text-muted">Both return the album object with nested <Code>artist</Code>; <Code>DELETE</Code> returns <Code>{'{ "detail": "Album deleted." }'}</Code>.</p>

        <p className="text-xs text-text-muted font-semibold mt-4">Errors</p>
        <Pre>{`{ "detail": "Error message here." }`}</Pre>
        <Table
          headers={['Status', 'Meaning']}
          rows={[
            ['400', 'Validation error: missing required field, bad type, invalid songs format'],
            ['401', 'Not authenticated'],
            ['403', 'Not an administrator, or OTP not enabled'],
            ['404', 'Era or album not found'],
          ]}
        />
      </Section>


      <Section title="Admin: Proposal Review" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/proposals/', 'List all proposals. Filter: ?status=pending|approved|rejected|reversed&channel='],
            ['GET', '/accounts/admin/proposals/?counts=1', 'Grouped status counts only (total/pending/approved/rejected/reversed), no proposal rows'],
            ['POST', '/accounts/admin/proposals/{id}/review/', 'Approve, reject, or revise-and-approve a proposal'],
            ['POST', '/accounts/admin/proposals/{id}/reverse/', 'Reverse a previously approved proposal'],
          ]}
        />
        <Pre>{`POST /accounts/admin/proposals/{id}/review/

{
  "action": "approve",          // "approve" | "reject" | "revise"
  "review_notes": "optional",
  "revised_data": { },          // only for action: "revise"; overrides proposed_data
  "channel": "optional, the proposal's channel slug"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Requires admin or manager token, and, on a channel-scoped deployment, the per-channel{' '}
          <Code>is_manager</Code>/<Code>is_editor</Code> membership flag for the proposal&apos;s own channel.
        </p>
        <p className="text-xs text-text-muted">
          <Code>?counts=1</Code> short-circuits the normal list response and instead returns{' '}
          <Code>{'{ total, pending, approved, rejected, reversed }'}</Code>, grouped via{' '}
          <Code>.values('status').annotate(Count('id'))</Code> before any row is serialized. Still respects{' '}
          <Code>&amp;channel=</Code>.
        </p>
      </Section>


      <Section title="Admin: Applications" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/applications/', 'List artist applications (editor and contributor ones are closed). Filter: ?status=pending|approved|rejected'],
            ['POST', '/accounts/admin/applications/{id}/review/', 'Approve or reject an application'],
          ]}
        />
        <Pre>{`POST /accounts/admin/applications/{id}/review/

{
  "action": "approve",          // "approve" | "reject"
  "review_notes": "optional"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Approving gives the applicant an artist folder. Approving an old <Code>editor</Code> or{' '}
          <Code>contributor</Code> application answers 410; rejecting still works.
        </p>
      </Section>


      <Section title="Admin: Comp File Proposal Review" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/comp-proposals/', 'List all comp-file proposals. Filter: ?status=pending|approved|rejected|reversed&channel='],
            ['GET', '/accounts/admin/comp-proposals/?counts=1', 'Grouped status counts only (total/pending/approved/rejected/reversed), no proposal rows'],
            ['POST', '/accounts/admin/comp-proposals/{id}/review/', 'Approve or reject a proposal'],
            ['POST', '/accounts/admin/comp-proposals/{id}/reverse/', 'Reverse a previously approved proposal'],
            ['GET', '/accounts/admin/comp-proposals/{id}/staging/', 'Download the staged file to inspect before approving'],
          ]}
        />
        <Pre>{`POST /accounts/admin/comp-proposals/{id}/review/

{
  "action": "approve",          // "approve" | "reject"
  "review_notes": "optional",
  "channel": "optional, the proposal's channel slug"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>/reverse/</Code> and <Code>/staging/</Code> also accept <Code>?channel=</Code>.
        </p>
        <p className="text-xs text-text-muted">
          Unlike song-data proposals, there is no <Code>&quot;revise&quot;</Code> action here. A comp-file change
          is either accepted as staged or rejected, since there&apos;s no meaningful way to hand-edit a binary file
          upload.
        </p>
        <p className="text-xs text-text-muted">
          <Code>/staging/</Code> streams the actual staged file (not JSON). Treat it as a download/preview link,
          the same way <Code>/files/download/</Code> is used for library audio.
        </p>
        <p className="text-xs text-text-muted">
          <Code>?counts=1</Code> works the same way as on <Code>/accounts/admin/proposals/</Code> above: a single
          grouped aggregate (<Code>{'{ total, pending, approved, rejected, reversed }'}</Code>) instead of the
          proposal list, still filterable by <Code>&amp;channel=</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">
          <Code>delete_folder</Code> &mdash; stricter approval rules:
        </p>
        <p className="text-xs text-text-muted">
          On top of the normal review endpoint above, a <Code>delete_folder</Code> proposal is (1) never
          auto-approved, always sitting <Code>pending</Code> until a human reviews it, (2) only approvable by a full{' '}
          <Code>is_administrator</Code> (or superuser) &mdash; a channel manager alone gets a 403, and (3) not
          self-approvable &mdash; the approver must be a different administrator than whoever proposed the deletion,
          even if the proposer is also an admin.
        </p>
        <Table
          headers={['Status', 'detail']}
          rows={[
            ['403', 'Folder deletions require administrator approval.'],
            ['403', 'Folder deletions must be approved by a different administrator.'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Frontend should hide/disable the approve button for non-administrators on <Code>delete_folder</Code>{' '}
          proposals, show a notice that it needs a second administrator, and if the current user is the proposer,
          make clear they can&apos;t self-approve even as an admin.
        </p>
        <p className="text-xs text-text-muted">
          Reversal works the same way as other comp proposals (<Code>/reverse/</Code>): <Code>rename_folder</Code>/
          <Code>move_folder</Code> move the folder back and restore all file paths and <Code>Song.path</Code> values;{' '}
          <Code>delete_folder</Code> restores the archived files to their original paths, recreates the folder, and
          reactivates their <Code>CompFile</Code> rows.
        </p>
      </Section>


      <Section title="Admin: Batch Review" defaultOpen={false}>
        <p className="text-xs text-text-muted">
          Review or reverse many proposals in one request: a whole batch (see Batch submission on the Editor Workflow tab) or
          any list of proposal ids.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['POST', '/accounts/admin/proposals/batch/review/', 'Approve or reject edit proposals'],
            ['POST', '/accounts/admin/proposals/batch/reverse/', 'Reverse approved edit proposals'],
            ['POST', '/accounts/admin/comp-proposals/batch/review/', 'Approve or reject comp-file proposals, in order'],
            ['POST', '/accounts/admin/comp-proposals/batch/reverse/', 'Reverse approved comp-file proposals, newest first'],
          ]}
        />
        <Pre>{`POST /accounts/admin/comp-proposals/batch/review/
Authorization: Token <token>
Content-Type: application/json

{
  "batch_id": "3f0c9d52-6a1e-4f7b-9d0e-1c2b3a4d5e6f",   // or "ids": [101, 102, 103]; send exactly one of the two
  "action": "approve",                                  // review endpoints only: "approve" | "reject"
  "review_notes": "optional, stored on every proposal",
  "stop_on_error": true,                                // optional, default true
  "channel": "the proposals' channel slug"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Permissions are the same as the single-proposal endpoints: admin or manager of the proposals&apos; own channel, with{' '}
          <Code>channel</Code> sent the same way. If any id doesn&apos;t exist or is in a channel you can&apos;t manage, the
          response is a <Code>404</Code> with <Code>missing_ids</Code> and nothing is done. There is no{' '}
          <Code>"revise"</Code> action in a batch; revise edit proposals one at a time.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-2">How a run works:</p>
        <ul className="text-xs text-text-muted list-disc pl-5 space-y-1">
          <li>Proposals are processed oldest first. Reverse goes newest first, so items that built on earlier ones are undone before them.</li>
          <li>Each proposal is applied in its own transaction. A comp change moves files on disk, so once a proposal is applied it stays applied even if a later one fails.</li>
          <li>With <Code>stop_on_error</Code> (the default), the first failure stops the run. The remaining proposals are reported as <Code>not_run</Code> and are left as they were.</li>
          <li>A proposal that&apos;s no longer in the right status (already reviewed, withdrawn) is <Code>skipped</Code>. Sending the same request again after fixing a failure therefore continues where the last run stopped.</li>
          <li>On comp approvals, the <Code>delete_folder</Code> rules apply to every pending item. If you can&apos;t approve one of them, the response is a <Code>403</Code> listing them in <Code>{'blocked: [{ id, detail }]'}</Code>, and nothing is applied.</li>
          <li>Discord gets one summary post per batch action, not one per proposal.</li>
        </ul>
        <p className="text-xs text-text-muted mt-2">
          The response is a <Code>200</Code> even when some proposals fail; check <Code>summary.failed</Code>.
        </p>
        <Pre>{`{
  "batch_id": "3f0c9d52-6a1e-4f7b-9d0e-1c2b3a4d5e6f",
  "action": "approve",
  "summary": { "approved": 118, "skipped": 0, "failed": 1, "not_run": 381 },
  "results": [
    { "id": 101, "result": "approved", "proposal": { /* proposal object */ } },
    { "id": 219, "result": "failed", "detail": "An active file already exists at this path.", "status_code": 409, "proposal": { } },
    { "id": 220, "result": "not_run", "proposal": { } }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>batch_id</Code> is <Code>null</Code> when <Code>ids</Code> were sent. <Code>result</Code> is{' '}
          <Code>approved</Code>, <Code>rejected</Code>, <Code>withdrawn</Code> or <Code>reversed</Code> for proposals the
          action went through on; <Code>skipped</Code> and <Code>failed</Code> come with a <Code>detail</Code>, and{' '}
          <Code>failed</Code> also carries the status code the single-proposal endpoint would have returned. Edit proposals in{' '}
          <Code>results</Code> use the trimmed admin-list shape.
        </p>
        <p className="text-xs text-text-muted">
          A whole-comp approval runs inside the request and can take minutes. If the connection drops, the server finishes the
          run. To see progress, use <Code>{'GET /accounts/admin/comp-proposals/?batch=<batch_id>&counts=1'}</Code>; to continue
          after a failure, send the request again. Both admin lists accept <Code>{'?batch=<batch_id>'}</Code>, alone or with{' '}
          <Code>?status=</Code> and <Code>?counts=1</Code>.
        </p>
      </Section>


      <Section title="Admin: Comp File History" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/accounts/admin/comp-files/{filepath}/history/', 'Every revision applied to a given compilation file path'],
          ]}
        />
        <Pre>{`{
  "filepath": "Compilation/Unreleased/Song.mp3",
  "revisions": [
    {
      "id": 9,
      "filepath": "Compilation/Unreleased/Song.mp3",
      "hash": "d199a85e510b32b9ef3c02a29044a41d",
      "size": 7381244,
      "archive_path": "archive/Compilation/Unreleased/Song.mp3.v9",
      "proposal_id": 55,
      "commit_id": "c_9f2a",
      "is_current": true,
      "created_at": "..."
    }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          Exactly one revision per file has <Code>is_current: true</Code>. Older revisions stay addressable via{' '}
          <Code>archive_path</Code> for rollback/audit, even after a newer one supersedes them.
        </p>
      </Section>

      <Section title="Admin: Cover Art and Community Edit Review" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Cover art and remixes users send in have their own queues, <Code>/accounts/admin/cover-art/</Code> and{' '}
          <Code>/accounts/admin/community-edits/</Code>, reviewed by primary-channel managers and administrators. See
          the Community Uploads tab.
        </p>
      </Section>

      <Section title="Admin: Replace a Whole Comp" defaultOpen={false}>
        <MethodPath method="POST" path={`/accounts/admin/comp-replace/`} />
        <p className="text-sm text-text-secondary">
          For a manager or admin of the channel. Builds the complete new comp beside the live one while the old one
          keeps serving, then swaps the two folders in one rename, so listeners never see a half-filled Files tab.
        </p>
        <ol className="list-decimal pl-5 space-y-1 text-sm text-text-secondary">
          <li>Stage the new files with <Code>upload/stage/</Code> or <Code>upload/init/</Code> + <Code>upload/chunk/</Code>, as for a contributor batch. Managers don&apos;t need the contributor role. Don&apos;t call <Code>upload/complete/</Code>.</li>
          <li>Send the full layout. Every file is listed once, with the <Code>upload_id</Code> of new bytes or the <Code>from_path</Code> of a file already in the comp. Anything not listed is removed.</li>
        </ol>
        <Pre>{`POST /accounts/admin/comp-replace/
{
  "channel": "redemptionz",
  "notes": "optional, stored on the commit",
  "dry_run": false,
  "files": [
    { "file_path": "Era/Song.mp3", "upload_id": "..." },
    { "file_path": "Era/Kept.mp3", "from_path": "Era/Kept.mp3" },
    { "file_path": "Era/Moved.mp3", "from_path": "Misc/Moved.mp3" }
  ],
  "folders": ["Era/Empty Folder"]
}

dry_run -> { "dry_run": true, "files": 1240, "folders": 3, "added": [...], "removed": [...], "kept": 1239 }
real run -> { "commit_id": "a1b2c3d4e5f6", "files": 1240, "folders": 3, "added": 1, "changed": 12, "removed": 1, "unchanged": 1227 }`}</Pre>
        <p className="text-xs text-text-muted">
          Any invalid entry is a 400 listing <Code>errors</Code> (<Code>field</Code>, <Code>index</Code>,{' '}
          <Code>detail</Code>) and nothing changes. Replaced and removed files are archived with revisions under the{' '}
          <Code>commit_id</Code>; unchanged files keep their history; a reused <Code>from_path</Code> updates matching{' '}
          <Code>Song.path</Code> values. One replacement per channel at a time (409), and comp proposals in that channel
          can&apos;t be approved meanwhile. Follow it in the admin logs: <Code>comp.replace_started</Code>,{' '}
          <Code>comp.replace_progress</Code> (<Code>step</Code>, <Code>percent</Code>), then <Code>comp.replaced</Code>{' '}
          or <Code>comp.replace_failed</Code>.
        </p>
      </Section>

      <Section title="Admin: Thank you page" defaultOpen={false}>
        <Table
          headers={['Method', 'Path', 'Auth', 'Purpose']}
          rows={[
            ['GET', <Code>{'/accounts/thanks/'}</Code>, 'none', 'The page, for the players'],
            ['GET', <Code>{'/accounts/admin/thanks/'}</Code>, 'admin + 2FA', <>Plus <Code>updated_by</Code> and <Code>available_icons</Code></>],
            ['PUT', <Code>{'/accounts/admin/thanks/'}</Code>, 'admin + 2FA', 'Replace the whole page'],
            ['DELETE', <Code>{'/accounts/admin/thanks/'}</Code>, 'admin + 2FA', 'Remove it; players go back to their built-in page'],
          ]}
        />
        <Pre>{`{ "configured": true, "title": "Thank you", "intro": "...", "footnote": "...",
  "sections": [
    { "title": "With thanks to", "icon": "heart", "names": ["Anonymous"] },
    { "title": "Built by", "icon": "code", "names": ["saint"] }
  ],
  "updated_at": "2026-11-12T12:00:00Z" }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>configured: false</Code> means players show the page they ship with. PUT limits: <Code>title</Code> 80,{' '}
          <Code>intro</Code> 2000, <Code>footnote</Code> 500, up to 20 <Code>sections</Code> with an <Code>icon</Code>{' '}
          of <Code>""</Code>, <Code>heart</Code>, <Code>code</Code>, <Code>star</Code>, <Code>users</Code> or{' '}
          <Code>skull</Code> and up to 500 <Code>names</Code> of 120 characters. Changes show on the next page load.
        </p>
      </Section>

      <Section title="Admin: Music video defaults" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          WRLD shows a released song&apos;s official video in place of the visualizer, picking one itself. An
          administrator can set the video every player uses for a song, or turn it off. A listener&apos;s own pick
          on their device still wins.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Purpose']}
          rows={[
            ['GET', <Code>{'/accounts/music-videos/'}</Code>, 'none', <>Every default (<Code>max-age=300</Code>)</>],
            ['GET', <Code>{'/accounts/admin/music-videos/'}</Code>, 'admin + 2FA', <>Plus <Code>song_name</Code> and <Code>updated_by</Code></>],
            ['PUT', <Code>{'/accounts/admin/music-videos/'}</Code>, 'admin + 2FA', <><Code>{'{ "song_id": 94117, "video_path": "Footage/Youtube/...mp4" }'}</Code></>],
            ['DELETE', <Code>{'/accounts/admin/music-videos/{song_id}/'}</Code>, 'admin + 2FA', 'Back to the players\' own pick'],
          ]}
        />
        <Pre>{`{ "defaults": [
  { "song_id": 94117, "public_id": 2190,
    "song_path": "Compilation/1. Released Discography/12. Legends Never Die/Wishing Well.mp3",
    "video_path": "Footage/Youtube/2020/2020-07-13/Juice WRLD - Wishing Well (Official Music Video).mp4",
    "updated_at": "2026-11-15T12:00:00Z" }
] }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>song_id</Code> is internal. <Code>video_path</Code> is a primary-channel <Code>.mp4</Code>,{' '}
          <Code>.webm</Code>, <Code>.mov</Code> or <Code>.m4v</Code>; a missing file is a 400 and <Code>""</Code> means
          no video for that song. Players match by <Code>song_path</Code>, so a comp file of the same song gets it too.
        </p>
      </Section>

      <Section title="Admin: Logs" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          The server&apos;s logs over the API, for administrators with two-factor (API keys need <Code>admin</Code>).
          Every process writes to the same place, so this covers the API, media, websocket and Celery workers.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', <Code>{'/accounts/admin/logs/'}</Code>, <>Log files with sizes and last write, plus the valid <Code>levels</Code> and <Code>categories</Code></>],
            ['GET', <Code>{'/accounts/admin/logs/events/'}</Code>, 'Search the structured event log, newest first'],
            ['GET', <Code>{'/accounts/admin/logs/stats/'}</Code>, <>Totals for <Code>?hours=</Code> (default 24, max 720) or <Code>?since=</Code>: levels, categories, status classes and top-10 lists</>],
            ['POST', <Code>{'/accounts/admin/logs/ws-ticket/'}</Code>, 'Ticket for the live log socket (Realtime Sockets tab)'],
            ['GET', <Code>{'/accounts/admin/logs/files/{name}/'}</Code>, <>Last lines of <Code>api.log</Code>, <Code>audit.log</Code>, <Code>auth.log</Code>, <Code>security.log</Code>, <Code>errors.log</Code>, <Code>performance.log</Code>, <Code>file_access.log</Code> or <Code>django.log</Code> (<Code>lines</Code>, <Code>level</Code>, <Code>q</Code>)</>],
          ]}
        />
        <Table
          headers={['events/ param', 'Meaning']}
          rows={[
            [<Code>level</Code>, 'Minimum level'],
            [<Code>category</Code>, <><Code>request</Code>, <Code>audit</Code>, <Code>security</Code>, <Code>performance</Code>, <Code>tasks</Code>, <Code>comp</Code>, <Code>lyrics</Code>, <Code>files</Code>, <Code>auth</Code>, <Code>chat</Code>, <Code>cdn</Code>, <Code>app</Code></>],
            [<Code>event</Code>, <>Exact name; end with a dot (<Code>auth.</Code>) for a family</>],
            [<><Code>user</Code>, <Code>ip</Code>, <Code>method</Code>, <Code>logger</Code>, <Code>status</Code></>, <>Exact match; <Code>status</Code> also takes a class like <Code>5xx</Code></>],
            [<><Code>path</Code>, <Code>q</Code></>, 'Substring of the path; text search over message and traceback'],
            [<Code>channel</Code>, 'Entries about that comp'],
            [<><Code>since</Code>, <Code>until</Code></>, <>ISO time or a window: <Code>15m</Code>, <Code>2h</Code>, <Code>7d</Code></>],
            [<><Code>before</Code>, <Code>limit</Code>, <Code>scan_mb</Code></>, <>Paging with <Code>next_before</Code>; default 100 (max 1000); scan size, default 64 MB</>],
          ]}
        />
        <Pre>{`GET /accounts/admin/logs/events/?event=auth.login_failed&since=24h
-> { "count": 2, "results": [ { "ts": "...", "level": "WARNING", "category": "security",
     "event": "auth.login_failed", "ip": "1.2.3.4", "path": "/accounts/auth/login/", ... } ],
     "scanned_lines": 5310, "scan_truncated": false, "next_before": "2026-10-23T11:58:02.004Z" }`}</Pre>
        <p className="text-xs text-text-muted">
          Comma-separated values mean any of. <Code>scan_truncated: true</Code> means the scan stopped at{' '}
          <Code>scan_mb</Code>: narrow <Code>since</Code> or raise it. Passwords, tokens and keys are never logged.
        </p>
      </Section>

    </div>
  )
}

function FeedbackTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Play Tracking">
        <p className="text-sm text-text-secondary">Record a listen event, no auth required. Call when a track starts (or after e.g. 30 s).</p>
        <MethodPath method="POST" path={`/juicewrld/plays/`} className="mt-2" />
        <Table
          headers={['Field', 'Required', 'Notes']}
          rows={[
            [<Code>song_id</Code>, 'No', ''],
            [<Code>public_id</Code>, 'No', ''],
            [<Code>title</Code>, 'Conditional', 'Required if the song can\'t be resolved from song_id/public_id'],
            [<Code>era_name</Code>, 'No', ''],
            [<Code>category</Code>, 'No', ''],
            [<Code>album_name</Code>, 'No', ''],
            [<Code>file_path</Code>, 'No', ''],
            [<Code>source</Code>, 'No', ''],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">201 response is just <Code>{'{ "id": 0 }'}</Code>.</p>
        <MethodPath method="GET" path={`/juicewrld/plays/stats/`} className="mt-3" />
        <p className="text-xs text-text-muted mb-2">Site-wide play stats, cached 5 minutes: totals, category breakdown, top songs/albums/eras, and a recent-plays log.</p>
        <Pre>{`{
  "total_plays": 0,
  "total_songs_with_plays": 0,
  "total_albums_with_plays": 0,
  "total_eras_with_plays": 0,
  "category_breakdown": [{ "category": "", "count": 0 }],
  "top_songs": [{
    "id": 0, "public_id": 0, "name": "", "era_name": "",
    "category": "", "play_count": 0
  }],
  "top_albums": [{ "id": 0, "title": "", "artist_name": "", "play_count": 0 }],
  "top_eras": [{ "id": 0, "name": "", "play_count": 0 }],
  "recent_plays": [{
    "id": 0, "song_id": 0, "public_id": 0, "title": "", "era_name": "",
    "category": "", "album_name": "", "source": "", "played_at": "ISO8601"
  }]
}`}</Pre>
      </Section>


      <Section title="Feedback">
        <MethodPath method="POST" path={`/juicewrld/feedback/`} />
        <p className="text-xs text-text-muted mb-2">General API/app feedback. No auth required. Forwards to a webhook + the mod server.</p>
        <Pre>{`{
  "message": "required",
  "contact": "optional",
  "automated": "optional, true for a crash report the client sent on its own"
}`}</Pre>
        <p className="text-xs text-text-muted mb-3">Throttled at <Code>10/min</Code>.</p>
        <MethodPath method="GET" path={`/juicewrld/feedback/`} />
        <p className="text-xs text-text-muted">List submitted feedback. Requires auth.</p>
      </Section>


      <Section title="Song Reports">
        <p className="text-sm text-text-secondary">
          Public-facing way to flag wrong/missing info on a specific song. Submissions go to the DB and are forwarded
          to the mod server via webhook; editors triage them from the queue.
        </p>
        <Table
          headers={['Method', 'Path', 'Access', 'Description']}
          rows={[
            ['POST', '/juicewrld/reports/', 'No auth', 'Submit a report'],
            ['GET', '/juicewrld/reports/', 'Editor+', 'List reports, filter: ?status=pending|resolved'],
            ['PATCH', '/juicewrld/reports/{id}/', 'Editor+', 'Set status/review_notes (records reviewer + time)'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Create:</p>
        <Pre>{`POST /juicewrld/reports/

{
  "song_id": 94086,     // or "public_id": 163, one of the two, not both
  "message": "required, what's wrong",
  "contact": "optional"
}`}</Pre>
        <p className="text-xs text-text-muted">Throttled at <Code>10/min</Code>.</p>
        <p className="text-xs text-text-muted font-semibold mt-3">Report row (from the editor list):</p>
        <Pre>{`{
  "id": 31,
  "song": 94086,
  "song_name": "Maze",
  "message": "Issues: Wrong era\\n\\nSong: Maze\\n\\n(Unreleased v1.18.0)",
  "reporter_contact": "someuser",   // the "contact" sent on submit
  "status": "pending",
  "review_notes": "",
  "reviewer_username": null,
  "created_at": "...",
  "reviewed_at": null
}`}</Pre>
        <p className="text-xs text-text-muted">
          Read the list defensively: it may come back as a bare array <span className="font-semibold text-text-primary">or</span> a
          DRF <Code>{'{ results: [...] }'}</Code> envelope, and the song id has been seen under{' '}
          <Code>song</Code>, <Code>song_id</Code>, and <Code>public_id</Code> depending on the serializer. Only{' '}
          <Code>status</Code>, <Code>review_notes</Code>, and the reviewer/timestamp fields are guaranteed.
        </p>
        <p className="text-xs text-text-muted">
          There&apos;s no structured category/issue field on submit. Clients fold those into the{' '}
          <Code>message</Code> text, which is why the messages above look pre-formatted.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Review:</p>
        <Pre>{`PATCH /juicewrld/reports/{id}/
Authorization: Token <token>

{
  "status": "resolved",     // "pending" | "resolved"
  "review_notes": "optional"
}`}</Pre>
        <p className="text-xs text-text-muted">
          The server records the reviewer and review time itself; don&apos;t send those. Note there is no
          idempotency key on submit, so a client retrying a queued report can double-post.
        </p>
      </Section>


      <Section title="Beta App (installer gating)" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Gates access to in-development desktop builds behind a beta code, separate from the public token/role
          system above. Auth here is the <Code>X-Beta-Code</Code> header, not <Code>Authorization: Token</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Description']}
          rows={[
            ['GET', '/beta/unlock?code=X', 'None', <>Check a code, returns <Code>{'{ "valid": true|false }'}</Code>. Throttled at <Code>20/min</Code> per client, so don&apos;t poll it or try codes in a loop (429)</>],
            ['GET', '/beta/versions', <Code>X-Beta-Code</Code>, <>Active builds, newest first: <Code>version</Code>, <Code>notes</Code>, <Code>published_at</Code>, <Code>created_at</Code></>],
            ['GET', '/beta/download?version=X', <Code>X-Beta-Code</Code>, <>Stream the build file. <Code>X</Code> is the exact version string, no <Code>v</Code> prefix (400 missing, 404 unknown version or missing file)</>],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          A missing, inactive or expired code gets <Code>403</Code> with{' '}
          <Code>{'{ "detail": "A valid beta code is required." }'}</Code>. Codes and versions can also be managed in
          Django Admin (<Code>/admin/beta/betacode/</Code>, <Code>/admin/beta/betaversion/</Code>). There is no
          update-feed endpoint.
        </p>
        <p className="text-sm text-text-secondary mt-3">
          Admin API (administrator + 2FA, <Code>Authorization: Token</Code>): <Code>GET/POST /beta/admin/codes/</Code>,{' '}
          <Code>PATCH/DELETE /beta/admin/codes/&lt;id&gt;/</Code>, <Code>GET/POST /beta/admin/versions/</Code>,{' '}
          <Code>PATCH/DELETE /beta/admin/versions/&lt;id&gt;/</Code>. A version is created with a multipart upload of the build (<Code>file</Code>, plus <Code>version</Code>, optional <Code>notes</Code>). The server stores it in its beta
          builds folder and sets <Code>file_path</Code> itself; a PATCH with a <Code>file</Code> replaces the binary.
        </p>
        <Pre>{`GET /beta/versions
X-Beta-Code: YOUR_CODE`}</Pre>
      </Section>

    </div>
  )
}

function NewsTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Overview">
        <p className="text-sm text-text-secondary leading-relaxed">
          Announcement feed. Posts belong to a <span className="font-semibold text-text-primary">news
          channel</span> (freeform editorial feeds like Announcements/Releases/Leaks, a completely different
          system from the Comp Channels on the Files &amp; Stream tab; <Code>?channel=</Code> here is a news slug,
          not a file-tree slug), can be featured, and can carry image and audio/file attachments. Posting requires{' '}
          <Code>is_news</Code> or admin; editing/deleting a post is restricted to its author unless the caller is
          an admin.
        </p>
      </Section>

      <Section title="Feed">
        <Table
          headers={['Method', 'Path', 'Access', 'Description']}
          rows={[
            ['GET', '/news/', 'No auth', 'Paginated feed. Filter: ?channel=, sort: ?ordering=-published_at|published_at, ?page=, ?page_size='],
            ['GET', '/news/{id}/', 'No auth', 'Single post'],
            ['POST', '/news/', 'is_news or admin', 'Create a post'],
            ['PATCH', '/news/{id}/', 'is_news or admin', "Edit a post, own post only unless admin"],
            ['DELETE', '/news/{id}/', 'is_news or admin', "Delete a post, own post only unless admin"],
          ]}
        />
        <Pre>{`GET /news/?channel=announcements&ordering=-published_at

{
  "results": [ /* NewsItem[], see shape below */ ],
  "count": 42,
  "next": "https://juicewrldapi.com/juicewrld/news/?channel=announcements&page=2"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Omit <Code>channel</Code> (or pass the client&apos;s pseudo-value <Code>&quot;all&quot;</Code>, which is
          never sent to the server) for the unfiltered feed across every channel.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Create payload (title + channel required, rest optional):</p>
        <Pre>{`POST /news/
Authorization: Token <token>

{
  "title": "required",
  "channel": "announcements",   // a news-channel slug, required
  "summary": "optional, short plain-text teaser shown in the feed",
  "body": "optional, full article, Markdown",
  "category": "optional, freeform label, e.g. \\"Release\\"",
  "featured": false,
  "image_url": "optional, https URL, or a base64 data: image ≤2MB",
  "attachments": [ /* { name, url } from POST /news/uploads/, the full desired set */ ]
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Post object shape:</p>
        <Pre>{`{
  "id": 12,
  "title": "New leak dropped",
  "summary": "Short teaser text",
  "body": "Full **markdown** article body",
  "image_url": "https://juicewrldapi.com/media/news/cover.jpg",
  "channel": "leaks",
  "category": "Leak",
  "featured": true,
  "author": "someuser",
  "author_id": 12,
  "attachments": [
    { "id": 5, "name": "snippet.mp3", "url": "...", "mime": "audio/mpeg", "size": 1048576 }
  ],
  "published_at": "2026-08-19T16:00:00Z"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>author_id</Code> is what the client compares against the logged-in user&apos;s own id to decide
          whether Edit/Delete show up. This field being absent or wrong on the server response breaks that gating,
          so make sure it&apos;s always populated.
        </p>
        <p className="text-xs text-text-muted">
          Body is rendered client-side as Markdown with raw HTML stripped; links/images are restricted to
          http/https/mailto. There is no server-side sanitization requirement beyond that (the client never
          executes raw HTML from <Code>body</Code>).
        </p>
      </Section>

      <Section title="Live blocks in the body" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          A line holding only a Markdown link to a <Code>jwa:</Code> target becomes a live card when a reader opens the
          post. Older clients show the link text, so it should read well alone.
        </p>
        <Pre>{`[Lucid Dreams](jwa:song/94316)
[Poll: Best era?](jwa:poll/k3f9a)`}</Pre>
        <Table
          headers={['Target', 'Card', 'Data from']}
          rows={[
            [<Code>{'jwa:song/<id>'}</Code>, 'Song with play button and plays', <Code>{'/songs/{id}/'}</Code>],
            [<Code>{'jwa:album/<id>'}</Code>, 'Album with cover and tracks', <Code>{'/albums/{id}/'}</Code>],
            [<Code>{'jwa:era/<id>'}</Code>, 'Era with time frame and counts', <><Code>{'/eras/{id}/'}</Code>, <Code>/stats/</Code></>],
            [<Code>jwa:radio</Code>, '999 FM now playing', <Code>/radio/live/</Code>],
            [<Code>{'jwa:stat/<name>'}</Code>, <>One number: <Code>total</Code>, <Code>released</Code>, <Code>unreleased</Code>, <Code>unsurfaced</Code>, <Code>sessions</Code>, <Code>plays</Code>, <Code>surfaced-30d</Code></>, <><Code>/stats/</Code>, <Code>/plays/stats/</Code></>],
            [<Code>{'jwa:countdown/<ISO datetime>'}</Code>, 'Countdown; the link text is the label', 'none'],
            [<Code>{'jwa:poll/<key>'}</Code>, 'A poll from the post', <Code>{'/news/{id}/polls/'}</Code>],
          ]}
        />
      </Section>

      <Section title="Polls" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          Up to 5 polls per post, written with the post: <Code>polls</Code> on create or PATCH is the whole set (omit it
          to leave polls alone, <Code>[]</Code> removes them). Polls no body line places show at the end.
        </p>
        <Pre>{`// write
{ "key": "k3f9a", "question": "Best era?", "multiple": false,
  "closes_at": "2026-12-01T00:00:00Z",
  "options": [ { "id": 41, "label": "jute" }, { "label": "WRLD on Drugs" } ] }

// read
{ "key": "k3f9a", "question": "Best era?", "multiple": false,
  "closes_at": "2026-12-01T00:00:00Z", "closed": false,
  "options": [ { "id": 41, "label": "jute", "votes": 12 } ],
  "total_votes": 30, "voters": 30, "my_votes": [41] }`}</Pre>
        <Table
          headers={['Method', 'Path', 'Access', 'Description']}
          rows={[
            ['GET', <Code>{'/news/{id}/polls/'}</Code>, 'none', <><Code>{'{ results }'}</Code>, current totals</>],
            ['POST', <Code>{'/news/{id}/polls/{key}/vote/'}</Code>, 'signed in', <><Code>{'{ "options": [41] }'}</Code> replaces your vote; <Code>[]</Code> clears it</>],
            ['DELETE', <Code>{'/news/{id}/polls/{key}/vote/'}</Code>, 'signed in', 'Clear your vote'],
          ]}
        />
        <p className="text-xs text-text-muted">
          <Code>key</Code> is 1 to 16 lowercase letters or digits, chosen by the client. Keep an option&apos;s votes by
          passing its <Code>id</Code>; an option left out is deleted with its votes. 2 to 10 options, question up to 200
          characters. <Code>my_votes</Code> is <Code>null</Code> without a token, so send it on feed reads. A closed poll
          answers 400. Votes are throttled to 240 an hour.
        </p>
      </Section>

      <Section title="Channels">
        <Table
          headers={['Method', 'Path', 'Access', 'Description']}
          rows={[
            ['GET', '/news/channels/', 'No auth', 'List news channels'],
            ['POST', '/news/channels/', 'Admin', 'Create a channel, slug generated from label'],
            ['PATCH', '/news/channels/{slug}/', 'Admin', 'Rename/re-describe a channel'],
            ['DELETE', '/news/channels/{slug}/', 'Admin', 'Delete a channel, only if it has no posts'],
          ]}
        />
        <Pre>{`{ "results": [
  { "id": "announcements", "label": "Announcements", "description": "optional one-liner" }
] }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>id</Code> on the returned object <span className="font-semibold text-text-primary">is</span> the
          slug, used both in the URL for PATCH/DELETE and as the <Code>?channel=</Code> value on the Feed
          endpoints above.
        </p>
      </Section>

      <Section title="Attachments">
        <p className="text-sm text-text-secondary leading-relaxed">
          Cover images ride inline as an https URL or a base64 <Code>data:</Code> image (≤2MB) in the post payload.
          Everything else, including audio clips, uploads separately through a dedicated endpoint first, and the
          post payload then references the returned hosted <Code>{'{ name, url }'}</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Access', 'Description']}
          rows={[
            ['POST', '/news/uploads/', 'is_news or admin', 'Upload one file (multipart, ≤25MB). Returns a hosted attachment record'],
            ['GET', '/news/attachments/{id}/stream/', 'No auth', 'Stream/download a hosted attachment. An optional /{name} suffix and ?download=1 (forces a download instead of inline playback) are both supported'],
          ]}
        />
        <Pre>{`POST /news/uploads/
Authorization: Token <token>
Content-Type: multipart/form-data; boundary=... (set automatically)

FormData:
  file  <binary>`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Attachment object shape:</p>
        <Pre>{`{
  "id": 5,
  "name": "snippet.mp3",
  "url": "https://juicewrldapi.com/media/news/attachments/snippet.mp3",
  "mime": "audio/mpeg",
  "size": 1048576
}`}</Pre>
        <p className="text-xs text-text-muted">
          The client classifies an attachment as image/audio/generic-file first by <Code>mime</Code>, falling back
          to a guess from <Code>name</Code>&apos;s extension when <Code>mime</Code> is missing or generic (e.g.{' '}
          <Code>application/octet-stream</Code>). Send an accurate <Code>mime</Code> where possible so that guess
          is never needed.
        </p>
        <p className="text-xs text-text-muted">
          The client builds attachment stream/download URLs from <Code>id</Code> via{' '}
          <Code>{'/news/attachments/{id}/stream/{name}'}</Code> when <Code>id</Code> is present, and falls back
          to the raw <Code>url</Code> field only for older/id-less rows. A new upload should always come back with
          an <Code>id</Code>.
        </p>
      </Section>

      <Section title={"Live notifications (WebSocket)"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Creating a post pushes a <Code>{"type: \"news\""}</Code> event (<Code>{"action"}</Code>: <Code>{"created"}</Code>; edits and deletes are not pushed) to the public notifications socket at <Code>{"/juicewrld/ws/notifications/"}</Code>. Payload shape and details: the Realtime Sockets tab.</p>
        </div>
      </Section>
    </div>
  )
}

function VersionsTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="What is the Versions API?">
        <p className="text-sm text-text-secondary leading-relaxed">
          Groups multiple song rows together as versions of the same underlying track: e.g. a released mix and a
          leaked earlier take, or several titled variants like &quot;v1&quot;, &quot;v2&quot;, &quot;TV Mix&quot;.
          Each row links one <Code>song_id</Code> to a shared <Code>group_id</Code>; every song in a group shares
          the same <Code>title</Code> (the display name for the group, e.g. &quot;She&apos;s The One&quot;), while
          each song keeps its own <Code>version</Code> label (e.g. &quot;v1&quot;) distinguishing it from its
          groupmates.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          Reads require no auth. Writes (<Code>POST</Code>/<Code>PATCH</Code>) require an editor or admin token.
        </p>
      </Section>

      <Section title="Version Row Shape">
        <Pre>{`{
  "id": 501,
  "song_id": 94086,
  "group_id": 94086,
  "version": "v1",
  "title": "She's The One",
  "created_at": "2026-03-04T12:00:00Z",
  "created_by": "freakypallet"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>group_id</Code> is just the <Code>song_id</Code> of whichever song originally anchored the group; it
          has no meaning beyond being a shared key. <Code>title</Code> is <Code>null</Code> until an editor names the
          group; <Code>version</Code> is <Code>null</Code> until an editor labels that specific song.
        </p>
      </Section>

      <Section title="This Song's Row (GET /versions/{song_id}/)">
        <p className="text-sm text-text-secondary">
          The one filtered read the API supports server-side. Returns the paginated envelope with 0 or 1 result:
          empty means the song isn&apos;t linked into any group.
        </p>
        <Pre>{`{
  "count": 1,
  "next": null,
  "previous": null,
  "results": [ { "id": 501, "song_id": 94086, "group_id": 94086, "version": "v1", "title": "She's The One", ... } ]
}`}</Pre>
        <p className="text-xs text-text-muted mt-2">
          <Code>{'GET /versions/{song_id}/{id}/'}</Code> fetches a single version row directly by its own <Code>id</Code>, unpaginated, instead of the song-filtered list above.
        </p>
      </Section>

      <Section title="All Rows (GET /versions/)">
        <p className="text-sm text-text-secondary">
          The list endpoint does <span className="font-semibold text-text-primary">not</span> apply query params
          (<Code>group_id</Code>, <Code>search</Code>, <Code>title</Code>) server-side. Any filtering by group or
          title has to happen client-side. Pass <Code>?all=true</Code> to get every row in one response instead of
          paging through it (same bulk-mode convention <Code>/songs/</Code> supports).
        </p>
        <Pre>{`GET /versions/?all=true

// Response: a plain array (not the paginated envelope)
[
  { "id": 501, "song_id": 94086, "group_id": 94086, "version": "v1",   "title": "She's The One", ... },
  { "id": 502, "song_id": 94112, "group_id": 94086, "version": "v2",   "title": "She's The One", ... },
  { "id": 503, "song_id": 95230, "group_id": 95230, "version": null,   "title": null, ... }
]`}</Pre>
      </Section>

      <Section title="Create a Row (POST /versions/{song_id}/, trusted)">
        <Pre>{`POST /versions/94112/
Authorization: Token <token>
Content-Type: application/json

{
  "group_id": 94086,
  "version": "v2",
  "title": "She's The One"
}`}</Pre>
        <p className="text-xs text-text-muted">
          Used both to link a previously-ungrouped song into an existing group and to seed a brand-new group
          (pass a <Code>group_id</Code> no other row uses yet; the app conventionally uses one of the two
          songs&apos; own <Code>song_id</Code>).
        </p>
      </Section>

      <Section title="Update a Row (PATCH /versions/{song_id}/{id}/, trusted)">
        <Pre>{`PATCH /versions/{song_id}/{id}/
Authorization: Token <token>
Content-Type: application/json

{ "group_id": 94086, "title": "She's The One" }`}</Pre>
        <p className="text-xs text-text-muted">
          Any subset of <Code>group_id</Code>, <Code>version</Code>, <Code>title</Code> may be sent. There is no
          bulk-write endpoint. Merging two groups or renaming a group&apos;s title means sending one
          <Code> PATCH</Code> per affected song.
        </p>
      </Section>

      <Section title="Common Operations (client-side recipes)">
        <ul className="space-y-3 text-sm text-text-secondary">
          <li>
            <span className="font-semibold text-text-primary">Link two ungrouped songs:</span> create two rows
            sharing a new <Code>group_id</Code> (e.g. the lower of the two song IDs).
          </li>
          <li>
            <span className="font-semibold text-text-primary">Add an ungrouped song to an existing group:</span>{' '}
            <Code>POST</Code> one row with that group&apos;s <Code>group_id</Code> and <Code>title</Code>.
          </li>
          <li>
            <span className="font-semibold text-text-primary">Merge two existing groups:</span> fetch every row in
            both groups (via <Code>?all=true</Code>), then <Code>PATCH</Code> every row in the losing group to the
            surviving <Code>group_id</Code>. If only one side had a <Code>title</Code> set, <Code>PATCH</Code>{' '}
            that title onto every row in the merged group so all members agree.
          </li>
          <li>
            <span className="font-semibold text-text-primary">Rename a group&apos;s title:</span> <Code>PATCH</Code>{' '}
            <Code>{'{ title }'}</Code> onto every row whose <Code>group_id</Code> matches.
          </li>
        </ul>
      </Section>
    </div>
  )
}

function FetchPatternTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Fetch Utility">
        <p className="text-sm text-text-secondary">Always use a utility function. Never fetch inline in components.</p>
        <Pre>{`// lib/juicewrld.ts
const BASE = 'https://juicewrldapi.com/juicewrld'

export async function apiFetch(
  path: string,
  params: Record<string, string | number | undefined> = {},
  opts: { method?: string; token?: string; body?: unknown } = {}
) {
  const url = new URL(BASE + path)
  Object.entries(params).forEach(([k, v]) => {
    if (v != null) url.searchParams.set(k, String(v))
  })
  const headers: Record<string, string> = {}
  if (opts.token) headers['Authorization'] = \`Token \${opts.token}\`
  if (opts.body)  headers['Content-Type'] = 'application/json'
  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (!res.ok) throw new Error(\`API error \${res.status}\`)
  return res.json()
}`}</Pre>
      </Section>

      <Section title="React Hook Pattern">
        <Pre>{`// hooks/useSongs.ts
import { useState, useEffect } from 'react'
import { apiFetch } from '../lib/juicewrld'

export function useSongs({
  category, era, search, searchall, lyrics,
  page = 1, page_size = 20
} = {}) {
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)

  useEffect(() => {
    setLoading(true)
    apiFetch('/songs/', { category, era, search, searchall, lyrics, page, page_size })
      .then(setData)
      .catch(setError)
      .finally(() => setLoading(false))
  }, [category, era, search, searchall, lyrics, page, page_size])

  return { songs: data?.results ?? [], count: data?.count ?? 0, loading, error }
}`}</Pre>
      </Section>

      <Section title="Audio Streaming">
        <Pre>{`// Simple: browser handles range/seeking automatically
<audio
  controls
  src={\`https://juicewrldapi.com/juicewrld/files/download/?path=\${encodeURIComponent(song.path)}\`}
/>

// Tier check before rendering play button
{song.path && (
  <button onClick={() => playSong(song)}>▶</button>
)}`}</Pre>
      </Section>

      <Section title="Tips">
        <ul className="space-y-2 text-sm text-text-secondary">
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Use <Code>song.path</Code> directly as the stream path. It's already in the right format.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> The browser <Code>{'<audio>'}</Code> element handles Range requests automatically. Just set <Code>src</Code>.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Debounce search inputs 300–500 ms to avoid hammering the API.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> <Code>track_titles</Code> is an array; a song may have multiple alternative titles. Show the first or let users pick.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Not all songs have a <Code>path</Code> (some are metadata-only). Check before rendering a play button.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> <Code>image_url</Code> is relative; prepend <Code>https://juicewrldapi.com</Code>.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Use <Code>/radio/random/</Code> for a shuffle/discover feature; it already returns a playable file.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Check <Code>/account/me/</Code> first to know the role; don't probe restricted endpoints and handle 403s.</li>
        </ul>
      </Section>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────


// ─── 999 FM Tab ───────────────────────────────────────────────────────────────

function RadioTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="What is 999 FM?">
        <p className="text-sm text-text-secondary leading-relaxed">
          999 FM is the Juice WRLD API radio: a single endpoint that returns a random, fully playable song
          on every request. Named after Juice WRLD&apos;s 999 brand, it&apos;s designed for discover or continuous
          playback features: call it, stream the song, call it again for the next one.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          No authentication required. Returns a full song object plus the direct stream path.
        </p>
      </Section>

      <Section title="GET /radio/random/">
        <p className="text-sm text-text-secondary">Pick a random song from the full catalogue and return its stream path and metadata.</p>
        <Pre>{`GET https://juicewrldapi.com/juicewrld/radio/random/`}</Pre>
        <p className="text-xs text-text-muted mt-2">No parameters required. Every call returns a different song.</p>
        <div className="mt-4">
          <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">Response</p>
          <Pre>{`{
  "id":       "Compilation/2. Unreleased Discography/8. WOD (Sessions)/Maze.mp3",
  "title":    "Maze",
  "path":     "Compilation/2. Unreleased Discography/8. WOD (Sessions)/Maze.mp3",
  "size":     7381244,
  "modified": "2025-10-18T19:19:53.784271",
  "hash":     "d199a85e510b32b9ef3c02a29044a41d",
  "song": {
    "id": 95001,
    "public_id": 2232,
    "name": "Maze",
    "category": "unreleased",
    "era": { "id": 109, "name": "WOD", "description": "WRLD On Drugs era" },
    "path": "Compilation/2. Unreleased Discography/8. WOD (Sessions)/Maze.mp3",
    "credited_artists": "Juice WRLD",
    "length": "2:24",
    "lyrics": "...",
    "synced_lyrics": "...",
    "image_url": "/assets/wod.jpg"
    // ... all standard song fields
  }
}`}</Pre>
        </div>
        <Table
          headers={['Field', 'Type', 'Description']}
          rows={[
            [<Code>id</Code>, 'string', 'Internal file path (same as path)'],
            [<Code>title</Code>, 'string', 'Song title'],
            [<Code>path</Code>, 'string', 'Stream path, pass to /files/download/?path='],
            [<Code>size</Code>, 'number', 'File size in bytes'],
            [<Code>modified</Code>, 'string', 'ISO 8601 last-modified timestamp'],
            [<Code>hash</Code>, 'string', 'MD5 file hash (use for deduplication or cache-busting)'],
            [<Code>song</Code>, 'object', 'Full song object, same shape as GET /songs/{id}/'],
          ]}
        />
      </Section>

      <Section title="Streaming the result">
        <p className="text-sm text-text-secondary">
          The <Code>path</Code> field maps directly to the <Code>/files/download/</Code> endpoint. Pass it as the
          stream URL for your audio element.
        </p>
        <Pre>{`const BASE = 'https://juicewrldapi.com/juicewrld';

async function getRadioSong() {
  const res = await fetch(\`\${BASE}/radio/random/\`);
  const data = await res.json();
  return {
    title:        data.title,
    streamUrl:    \`\${BASE}/files/download/?path=\${encodeURIComponent(data.path)}\`,
    coverUrl:     \`https://juicewrldapi.com\${data.song.image_url}\`,
    artist:       data.song.credited_artists,
    era:          data.song.era?.name,
    lyrics:       data.song.lyrics || null,
    syncedLyrics: data.song.synced_lyrics || null,
  };
}

// Basic usage
const track = await getRadioSong();
audioElement.src = track.streamUrl;
audioElement.play();`}</Pre>
      </Section>

      <Section title="React hook: useRadio">
        <Pre>{`import { useState, useCallback } from 'react';

const BASE = 'https://juicewrldapi.com/juicewrld';

export function useRadio() {
  const [track, setTrack] = useState(null);
  const [loading, setLoading] = useState(false);

  const next = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(\`\${BASE}/radio/random/\`);
      const data = await res.json();
      setTrack({
        title:        data.title,
        streamUrl:    \`\${BASE}/files/download/?path=\${encodeURIComponent(data.path)}\`,
        coverUrl:     \`https://juicewrldapi.com\${data.song.image_url}\`,
        artist:       data.song.credited_artists,
        era:          data.song.era?.name,
        length:       data.song.length,
        lyrics:       data.song.lyrics || null,
        syncedLyrics: data.song.synced_lyrics || null,
        song:         data.song,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  return { track, loading, next };
}

// In your component:
function RadioPlayer() {
  const { track, loading, next } = useRadio();

  return (
    <div>
      {track ? (
        <>
          <img src={track.coverUrl} alt={track.title} />
          <p>{track.title} by {track.artist}</p>
          <audio
            src={track.streamUrl}
            autoPlay
            onEnded={next}
          />
        </>
      ) : (
        <button onClick={next} disabled={loading}>
          {loading ? 'Loading...' : 'Start 999 FM'}
        </button>
      )}
      <button onClick={next} disabled={loading}>Next</button>
    </div>
  );
}`}</Pre>
      </Section>

      <Section title="Live Radio: one shared broadcast">
        <p className="text-sm text-text-secondary leading-relaxed">
          Separate from <Code>/radio/random/</Code> above. That endpoint hands each client its own random song;
          this is a single <span className="font-semibold text-text-primary">shared station</span>: every listener
          hears the same audio at the same time, with listener counts and community skip/queue votes. No auth required.
        </p>
        <Table
          headers={['Transport', 'Endpoint', 'Purpose']}
          rows={[
            ['REST', 'GET /radio/live/', 'One-shot snapshot of station state: now playing, up next, vote, listener counts'],
            ['WebSocket', '/ws/radio/', 'Live metadata pushes, vote participation, and (optionally) the audio itself'],
            ['HTTP', 'GET /radio/stream.mp3', 'Plain MP3 stream, the fallback when MediaSource is unavailable'],
          ]}
        />
        <p className="text-xs text-text-muted">
          The websocket URL is the API base with its scheme swapped to <Code>ws</Code>/<Code>wss</Code> and{' '}
          <Code>/ws/radio/</Code> appended, e.g. <Code>wss://juicewrldapi.com/juicewrld/ws/radio/</Code>.
        </p>
      </Section>

      <Section title="Station State (GET /radio/live/)">
        <Pre>{`{
  "is_live": true,
  "station": "999 FM",
  "state": "playing",
  "stream_url": "https://juicewrldapi.com/juicewrld/radio/stream.mp3",
  "now_playing": {
    "title": "Maze",
    "artist": "Juice WRLD",
    "album": "...",
    "display": "Juice WRLD - Maze",
    "elapsed_ms": 41000,
    "duration_ms": 144000,
    "image_url": "/assets/wod.jpg",
    "song_id": 95001
  },
  "up_next": { /* same shape, or null */ },
  "queue_preview": ["Song A", "Song B"],
  "dj_enabled": true,
  "dj_line": "Coming up next…",
  "vote": {
    "active": true,
    "kind": "skip",           // "skip" | "queue"
    "yes": 3,
    "no": 1,
    "votes_needed": 5,
    "total_listeners": 12,
    "seconds_left": 20,
    "track": "Maze"
  },
  "web_listeners": 8,
  "discord_listeners": 4,
  "total_listeners": 12,
  "stale_seconds": null
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>song_id</Code> on a track is the numeric API song id, so a live track can be looked up via{' '}
          <Code>{'/songs/{id}/'}</Code> for full metadata, lyrics, or cover art. <Code>image_url</Code> is
          relative; prepend <Code>https://juicewrldapi.com</Code>. <Code>vote.active: false</Code> means no vote
          is running and the other vote fields may be absent.
        </p>
      </Section>

      <Section title="Track Library (GET /radio/library/)" defaultOpen={false}>
        <p className="text-sm text-text-secondary">The pool of tracks 999 FM draws from, grouped by era. Useful for building a "what's in rotation" view without polling <Code>/radio/live/</Code>.</p>
        <Pre>{`{
  "eras": [
    {
      "name": "WOD",
      "tracks": [
        { "id": "94086", "title": "Maze", "artist": "Juice WRLD" }
      ]
    }
  ]
}`}</Pre>
      </Section>

      <Section title="WebSocket /ws/radio/">
        <p className="text-sm text-text-secondary">
          The socket carries <span className="font-semibold text-text-primary">both</span> metadata and audio:
          text frames are JSON station-state objects (same shape as <Code>/radio/live/</Code>), binary frames are
          MP3 chunks. Set <Code>binaryType = &apos;arraybuffer&apos;</Code> and branch on the frame type.
        </p>
        <Pre>{`const ws = new WebSocket('wss://juicewrldapi.com/juicewrld/ws/radio/')
ws.binaryType = 'arraybuffer'

ws.onmessage = (e) => {
  if (typeof e.data === 'string') {
    const state = JSON.parse(e.data)   // RadioLiveState, update the UI
  } else {
    // MP3 chunk, feed to a MediaSource SourceBuffer('audio/mpeg')
  }
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Client → server messages:</p>
        <Table
          headers={['Message', 'Purpose']}
          rows={[
            [<Code>{'{ type: "listening", value, audio }'}</Code>, <>Join/leave the listener count. <Code>audio</Code> is <Code>&quot;ws&quot;</Code> or <Code>&quot;http&quot;</Code> depending on which stream you&apos;re consuming. Re-send on reconnect if still listening.</>],
            [<Code>{'{ type: "propose_skip" }'}</Code>, 'Start a vote to skip the current track'],
            [<Code>{'{ type: "propose_queue", song_id }'}</Code>, <>Start a vote to queue a song. <Code>song_id</Code> must be the <span className="font-semibold text-text-primary">number</span>; a stringified id is silently ignored and the vote never starts.</>],
            [<Code>{'{ type: "vote", value }'}</Code>, <><Code>&quot;yes&quot;</Code> or <Code>&quot;no&quot;</Code> on the active vote</>],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Playback notes:</p>
        <ul className="space-y-2 text-sm text-text-secondary">
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Binary frames only make sense with MediaSource (<Code>audio/mpeg</Code>). Where it&apos;s unsupported, ignore them and point an <Code>{'<audio>'}</Code> element at <Code>/radio/stream.mp3</Code> instead. Tell the server which you chose via the <Code>audio</Code> field.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Because it&apos;s a live stream, buffered audio drifts behind. Seek forward when you fall more than a few seconds behind the buffered end, and evict old buffered ranges or the SourceBuffer eventually throws <Code>QuotaExceededError</Code>.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Reconnect on close. Background tabs get their socket closed and audio paused silently, with no event fired, so a periodic health check is worth having.</li>
        </ul>
      </Section>

      <Section title="Live chat (/ws/radio/chat/)" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          A public chat beside the live station. Reading and posting need no account. It has its own socket; never send
          chat frames on <Code>/ws/radio/</Code>, whose text frames older players read as station state.
        </p>
        <Table
          headers={['Method', 'Path', 'Auth', 'Purpose']}
          rows={[
            ['GET', <Code>/radio/chat/</Code>, 'none', <><Code>{'{ enabled, guests_enabled, reason, links, updated_at, messages }'}</Code>, the last 50 lines</>],
            ['POST', <Code>/radio/chat/ws-ticket/</Code>, 'token', <><Code>{'{ ticket, expires_in }'}</Code>: a 30-second ticket that marks your lines as your account&apos;s</>],
            ['WS', <Code>/ws/radio/chat/</Code>, 'none', 'Live lines, deletions, switches; posting'],
            ['GET, POST', <Code>/radio/chat/state/</Code>, 'admin + 2FA', 'Killswitches, link permission, blocked words'],
            ['DELETE', <Code>{'/radio/chat/messages/{id}/'}</Code>, 'admin + 2FA', 'Hide one line'],
            ['GET, POST', <Code>/radio/chat/bans/</Code>, 'admin + 2FA', 'List bans; ban a line\'s author'],
            ['DELETE', <Code>{'/radio/chat/bans/{id}/'}</Code>, 'admin + 2FA', 'Lift a ban'],
          ]}
        />
        <Pre>{`{ "id": 812, "name": "lucid", "text": "this one hard", "verified": false,
  "user_id": null, "role": null, "sent_at": "2026-11-14T20:01:12.345Z" }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>verified</Code> lines came with a ticket: <Code>name</Code> is the username, <Code>role</Code> is{' '}
          <Code>admin</Code>, <Code>mod</Code> or <Code>member</Code>. Show the difference; it is the only thing that stops a
          guest naming themselves after staff.
        </p>
        <Table
          headers={['Frame', 'Direction', 'Meaning']}
          rows={[
            [<Code>{'{ type: "hello", enabled, guests_enabled, reason, links, updated_at, messages }'}</Code>, 'in', 'On connect'],
            [<Code>{'{ type: "message", message }'}</Code>, 'in', 'Someone posted'],
            [<Code>{'{ type: "sent", nonce, message }'}</Code>, 'in', <>Your line was accepted (only with a <Code>nonce</Code>)</>],
            [<Code>{'{ type: "error", code, detail, retry_after?, nonce? }'}</Code>, 'in', 'Your line was refused'],
            [<Code>{'{ type: "state", ... }'}</Code>, 'in', 'A switch or filter changed'],
            [<><Code>{'{ type: "deleted", ids }'}</Code>, <Code>{'{ type: "cleared" }'}</Code></>, 'in', 'Lines were hidden'],
            [<Code>{'{ type: "send", name, text, client_id, nonce? }'}</Code>, 'out', <>Post. <Code>client_id</Code> is the durable browser id (8 to 64 of <Code>A-Za-z0-9_-</Code>)</>],
            [<Code>{'{ type: "auth", ticket }'}</Code>, 'out', <>Answered by <Code>authenticated</Code> or <Code>auth.failed</Code></>],
            [<Code>ping</Code>, 'out', <>Plain text; answered by <Code>pong</Code></>],
          ]}
        />
        <p className="text-xs text-text-muted">
          Error codes: <Code>disabled</Code>, <Code>guests_disabled</Code>, <Code>banned</Code>, <Code>slow_down</Code>{' '}
          (retry the same nonce after <Code>retry_after</Code>), <Code>empty</Code>, <Code>too_long</Code> (300),{' '}
          <Code>not_english</Code> (any letter, digit or combining mark outside ASCII, styled fonts included; emoji are
          fine), <Code>bad_name</Code>, <Code>reserved_name</Code>, <Code>links</Code>, <Code>blocked</Code>. Limits: one
          line every 1.5 s and 6 per 30 s. Lines are kept 7 days.
        </p>
        <p className="text-xs text-text-muted">
          Moderation: <Code>POST /radio/chat/state/</Code> takes <Code>{'{ enabled?, guests?, reason?, clear? }'}</Code>,
          plus <Code>links</Code> (<Code>everyone</Code>, <Code>signed_in</Code>, <Code>staff</Code>, <Code>off</Code>) and{' '}
          <Code>blocked_words</Code> / <Code>add_words</Code> / <Code>remove_words</Code> (<Code>*</Code> is a wildcard).{' '}
          <Code>POST /radio/chat/bans/</Code> takes <Code>{'{ message_id, minutes?: 60, reason?, purge?: true }'}</Code>;{' '}
          <Code>minutes: 0</Code> bans until lifted.
        </p>
      </Section>

      <Section title="Notes">
        <ul className="space-y-2 text-sm text-text-secondary">
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> Calls are not seeded; every request is independent. Repeats are possible but rare given the 2,452-song catalogue.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> The <Code>song</Code> object is identical to <Code>{`/songs/{id}/`}</Code>: full producers, engineers, lyrics, synced lyrics, and groupbuy info included.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> <Code>image_url</Code> is a relative path (e.g. <Code>/assets/wod.jpg</Code>); prepend <Code>https://juicewrldapi.com</Code> for use in <Code>&lt;img&gt;</Code> tags.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> The stream endpoint supports HTTP Range requests; the browser <Code>&lt;audio&gt;</Code> element handles seeking automatically.</li>
          <li className="flex items-start gap-2"><span className="text-accent mt-0.5">•</span> No rate limiting on public endpoints, but call once per track end, not on a tight loop.</li>
        </ul>
      </Section>
    </div>
  )
}

function HeardleTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="What is Heardle?">
        <p className="text-sm text-text-secondary leading-relaxed">
          A daily song-guessing game: a short clip plays, and each wrong guess unlocks a little more of it. The
          leaderboards and the signed audio clip below are the only Heardle endpoints that work without a user
          token; the puzzle itself (fetching today's round, submitting a guess, skipping, personal stats) needs
          an authenticated account and isn't covered on this tab.
        </p>
      </Section>

      <Section title="Leaderboard (GET .../heardle/leaderboard/)">
        <p className="text-sm text-text-secondary">
          Mounted at <Code>/juicewrld/heardle/leaderboard/</Code> and mirrored under{' '}
          <Code>/accounts/heardle/leaderboard/</Code> and <Code>/juicewrld/accounts/heardle/leaderboard/</Code>.
        </p>
        <Table
          headers={['Param', 'Default', 'Values']}
          rows={[
            [<Code>board</Code>, <Code>streak</Code>, <><Code>streak</Code>, <Code>today</Code>, <Code>versus</Code></>],
            [<Code>mode</Code>, <Code>daily</Code>, <>Also <Code>personal</Code>; ignored for <Code>versus</Code></>],
            [<Code>day</Code>, 'today', <><Code>YYYY-MM-DD</Code></>],
            [<Code>limit</Code>, '50', 'Max 100'],
            [<Code>offset</Code>, '0', ''],
          ]}
        />
        <Pre>{`{
  "board": "streak",
  "mode": "daily",
  "day": "2026-09-10",
  "entries": [ /* row shape depends on board, see below */ ],
  "me": null
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>me</Code> is only populated when an auth token is sent; sending one is optional here.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Row shapes by board:</p>
        <Table
          headers={['Board', 'Fields']}
          rows={[
            ['streak', 'rank, user_id, display_name, discord_username, discord_avatar, played, won, win_rate, current_streak, max_streak, distribution'],
            ['today', 'rank, user_id, display_name, discord_avatar, guesses, won'],
            ['versus', 'rank, user_id, display_name, discord_avatar, played, won, lost, drawn, win_rate'],
          ]}
        />
      </Section>

      <Section title="Signed Clip (GET /heardle/clip/)">
        <p className="text-sm text-text-secondary">
          Serves the round's audio clip. Auth here is a signed <Code>round_token</Code>/<Code>sig</Code> pair
          (HMAC) handed out when the puzzle round was fetched, not an <Code>Authorization</Code> header.
        </p>
        <Table
          headers={['Param', 'Required', 'Description']}
          rows={[
            [<Code>round_token</Code>, 'Yes', ''],
            [<Code>sig</Code>, 'Yes', 'HMAC signature over the round token'],
            [<Code>unlock</Code>, 'No', 'Integer, how much of the clip to unlock (default 0)'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-2">403 on a bad signature:</p>
        <Pre>{`{ "error": "Invalid signature" }`}</Pre>
        <p className="text-xs text-text-muted">Otherwise streams the audio file with <Code>Accept-Ranges: bytes</Code>.</p>
      </Section>
    </div>
  )
}

function FeedsMediaTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="RSS & JSON Feeds">
        <p className="text-sm text-text-secondary leading-relaxed">
          Activity feeds under <Code>/juicewrld/feeds/</Code>, one pair each for the two edit pipelines: song-data
          edits (<Code>tracker</Code>) and comp-file changes (<Code>comp</Code>). Each comes as RSS XML for feed
          readers and as JSON for anything that wants the data directly. All four accept a <Code>limit</Code>{' '}
          param, 1-200, default 50.
        </p>
        <Table
          headers={['Route', 'Content']}
          rows={[
            [<Code>GET /feeds/tracker.rss</Code>, 'RSS XML of approved song edits'],
            [<Code>GET /feeds/comp.rss</Code>, 'RSS XML of comp file commits'],
            [<Code>GET /feeds/tracker.json</Code>, 'JSON of approved song edits'],
            [<Code>GET /feeds/comp.json</Code>, 'JSON of comp file commits'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-2"><Code>tracker.json</Code> row shape:</p>
        <Pre>{`{
  "results": [{
    "id": "song-proposal-0",
    "proposal_id": 0,
    "song_id": 0,
    "action": "",
    "name": "",
    "user": "",
    "fields": [],
    "notes": "",
    "timestamp": "datetime",
    "link": "url"
  }]
}`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-2"><Code>comp.json</Code> row shape:</p>
        <Pre>{`{
  "results": [{
    "id": "",
    "action": "",
    "is_folder": false,
    "path": "",
    "name": "",
    "folder": "",
    "user": "",
    "size": 0,
    "md5": "",
    "source_path": "",
    "timestamp": "datetime",
    "link": "url"
  }]
}`}</Pre>
      </Section>

      <Section title="Static Files">
        <p className="text-sm text-text-secondary">
          Two plain static-file routes outside the main file browser: cover art served straight off disk, and
          general media (news covers, attachments) served from the app's media root.
        </p>
        <Table
          headers={['Route', 'Description']}
          rows={[
            [<Code>{'GET /cover/{name}'}</Code>, 'Image from the Cover Art directory. jpg/jpeg/png/webp/gif only'],
            [<Code>{'GET /media/{path}'}</Code>, "Any file under the app's MEDIA_ROOT, e.g. news covers and attachments"],
          ]}
        />
      </Section>

      <Section title="Link Previews (Discord & Social)">
        <p className="text-sm text-text-secondary leading-relaxed">
          The player is a client-rendered SPA, so Discord, Twitter, Slack and iMessage crawlers, which don't run
          JS, would only ever see the generic site card. A small standalone Node service prerenders per-item
          Open Graph tags (plus a Discord component embed) for these links. Only known bot
          user-agents are sent to it; regular visitors get the normal SPA. It only makes read-only, anonymous{' '}
          <Code>GET</Code> calls to this API, so no extra endpoints or auth are involved.
        </p>
        <Table
          headers={['Link', 'Card', 'API source']}
          rows={[
            [<Code>{'/track/{id}'}</Code>, 'Song: cover art, era, credits, AKAs', <Code>{'/songs/{id}/'}</Code>],
            [<Code>{'/shared/{share_id}'}</Code>, 'Anonymous shared playlist', <Code>{'/playlists/shared/{id}/'}</Code>],
            [<Code>{'/playlists?id={id}&view=shared'}</Code>, "A signed-in user's public library playlist", <Code>{'/library/playlists/public/{id}/'}</Code>],
            [<Code>{'/news/{id}'}</Code>, 'News post: body as Discord markdown, images in a gallery', <Code>{'/news/{id}/'}</Code>],
            [<Code>{'/u/{id}'}</Code>, 'Profile: badges, bio, listening stats, public playlists', 'Profile and library endpoints'],
            [<Code>/wrld</Code>, '999 FM: live status, now playing, up next, listener count', <Code>/radio/live/</Code>],
            [<Code>/</Code>, 'Site card: live catalog stats and the latest news post (also /home, /playlists and /statistics)', 'Stats and news endpoints'],
            [<Code>{'/track/{id}/video.mp4'}</Code>, 'Playable embed video for a song (not bot-gated)', 'Song audio and cover art'],
          ]}
        />
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          A missing or invalid id falls back to the generic site card rather than erroring. Profile avatars are
          base64 in the API, so the service re-serves them as real images at{' '}
          <Code>{'/u/{id}/avatar.{jpg|png|webp|gif}'}</Code>. That route is not bot-gated because Discord's media
          proxy fetches it. Discord component embeds are capped at 3000 bytes, so the service builds the richest
          variant that fits.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          Discord never plays audio from a link embed, but it does play an MP4 inline. So each song is rendered
          once with ffmpeg, its cover art held over the audio at 640x640, cached on disk, and served from{' '}
          <Code>{'/track/{id}/video.mp4'}</Code>. The first request for a song waits on the transcode. Songs over
          20 minutes are skipped, at most two transcodes run at once, and without ffmpeg embeds simply stay
          unplayable. Like the avatar route, this one is not bot-gated. ffmpeg and ffprobe are fixed to{' '}
          <Code>/usr/bin/ffmpeg</Code> and <Code>/usr/bin/ffprobe</Code> (from PATH on Windows), never read from
          the environment.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          Because the video URL is public, rendering is fenced in. Only songs whose embed page was served in the
          last 15 minutes can be rendered. At most 6 renders queue, and anything beyond that is refused. New
          renders are budgeted per hour, 120 overall and 20 per client IP, and cache hits and joining a render
          already in progress cost nothing. Audio downloads are capped at 60 MB. The cover image is fetched only
          from HTTPS URLs on the API or site hosts, with no port or credentials, and redirects are refused.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-2">Service environment variables:</p>
        <Table
          headers={['Var', 'Default', 'Purpose']}
          rows={[
            [<Code>SOCIAL_PREVIEW_PORT</Code>, <Code>8788</Code>, 'Listen port'],
            [<Code>SOCIAL_PREVIEW_HOST</Code>, <Code>127.0.0.1</Code>, 'Bind interface; keep it loopback'],
            [<Code>JWAPI_BASE</Code>, <Code>https://juicewrldapi.com/juicewrld</Code>, 'API base the service reads from'],
            [<Code>SITE_ORIGIN</Code>, <Code>https://player.juicewrldapi.com</Code>, 'Default origin for canonical and og:url links'],
            [<Code>SITE_HOSTS</Code>, <Code>player + beta hosts</Code>, 'Comma-separated hosts links may point back to; the request Host picks the origin, anything else falls back to SITE_ORIGIN'],
            [<Code>SOCIAL_PREVIEW_CACHE</Code>, <Code>OS temp dir</Code>, 'Directory for cached track videos'],
            [<Code>SOCIAL_PREVIEW_VIDEO</Code>, <Code>on</Code>, 'Set to 0 to turn playable track embeds off'],
            [<Code>SOCIAL_PREVIEW_VIDEO_RENDERS_PER_HOUR</Code>, <Code>120</Code>, 'Overall cap on new video renders per hour'],
          ]}
        />
      </Section>
    </div>
  )
}

function ChatTab() {
  const { Code, Section, MethodPath } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Overview">
        <p className="text-sm text-text-secondary leading-relaxed">
          Discord-like servers with text channels, roles/permissions, 1:1 and group DMs, real-time delivery
          over WebSocket, attachments, reactions, read receipts, message pinning, and threads. Direct
          messages are end-to-end encrypted; server channels are plaintext (server-readable).
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          Access is no longer staff-only for servers/channels: admins can flag a server as{' '}
          <Code>is_public</Code>, and any authenticated user can discover, join, and use it. DMs remain
          staff-only.
        </p>
        <Table
          headers={['User', 'Access']}
          rows={[
            ['Staff (manager/admin)', 'Full access, DMs, can create servers'],
            ['Non-staff, member of a server', "That server's channels only, no DMs"],
            ['Non-staff, not a member', 'Can only discover + join public servers'],
          ]}
        />
        <div className="flex items-center gap-2 mt-2">
          <span className="text-xs text-text-muted">Base path</span>
          <Code>/juicewrld/chat/</Code>
          <span className="text-xs text-text-muted">(also </span>
          <Code>/chat/</Code>
          <span className="text-xs text-text-muted">depending on deployment routing)</span>
        </div>
        <div className="flex items-center gap-2 mt-1">
          <span className="text-xs text-text-muted">WebSocket path</span>
          <Code>/juicewrld/ws/chat/</Code>
          <span className="text-xs text-text-muted">(also </span>
          <Code>/ws/chat/</Code>
          <span className="text-xs text-text-muted">)</span>
        </div>
      </Section>

      <Section title="Access Control">
        <p className="text-sm text-text-secondary">
          Every request needs a token. DMs still require staff (<Code>administrator</Code> or{' '}
          <Code>manager</Code> role, or a Django superuser). Server/channel access is now permission-driven:
          staff get full access everywhere, and any authenticated user can join public servers and use their
          channels per that server's roles. An unauthenticated caller gets <Code>401</Code>; an authenticated
          caller without the required permission gets <Code>403</Code>. The same token authenticates the
          WebSocket via a query param.
        </p>
        <Pre>{`Authorization: Token YOUR_TOKEN_HERE`}</Pre>
        <Table
          headers={['Object', 'Rule']}
          rows={[
            ['Server channels', "Caller must be a server member with view_channels resolved for that channel (see Permission Resolution below). Staff/owner/platform admin bypass"],
            ['DMs', 'Caller must be staff and a participant of the conversation'],
            ['Editing a message', 'Author only'],
            ['Deleting / pinning a message', 'Author, users with manage_messages, server owner, or platform administrator'],
            ['Managing roles/overrides', 'Requires manage_roles / manage_channels on the resolved permission set, or owner/platform admin'],
            ['Kicking / timing out a member', 'Requires kick_members or manage_server. Never allowed against the owner'],
            ['Banning / unbanning', 'Requires ban_members or manage_server. Never allowed against the owner or a platform administrator'],
            ['Site-wide moderation', 'Platform administrators only (is_administrator or superuser)'],
          ]}
        />
      </Section>

      <Section title="Conventions">
        <p className="text-sm text-text-secondary">
          Bodies are JSON except uploads (multipart). Timestamps are ISO-8601. List endpoints return{' '}
          <Code>{'{ results: [...] }'}</Code>; message lists also return <Code>has_more</Code>. Errors return{' '}
          <Code>{'{ detail: "..." }'}</Code>.
        </p>
        <Table
          headers={['Code', 'Meaning']}
          rows={[
            ['200 / 201 / 204', 'OK / Created / Deleted (no body)'],
            ['400', 'Validation error'],
            ['401 / 403', 'Missing/invalid token / authenticated but not allowed'],
            ['404', 'Not found or not visible to you'],
            ['409', 'Conflict (e.g. member already exists, or a stale E2E v2 version — the body carries the current value)'],
            ['429', 'Throttled'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Throttle scopes</p>
        <Table
          headers={['Scope', 'Limit', 'Applies to']}
          rows={[
            [<Code>chat_send</Code>, '120/min', 'Creating channel or DM messages'],
            [<Code>chat_edit</Code>, '120/min', 'Editing, deleting, pinning, reacting'],
            [<Code>chat_upload</Code>, '60/min', 'Attachment uploads'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3"><Code>message</Code> shape:</p>
        <Pre>{`{
  "id": 501,
  "channel": 8,
  "conversation": null,
  "author": { "id": 12, "username": "jdoe", "display_name": "J Doe", "avatar": "", "role": "manager" },
  "content": "hello team",
  "is_encrypted": false,
  "ciphertext": "", "nonce": "", "key_version": null,
  "format": 1, "client_id": "", "sender_device": "", "edit_seq": 0, "signature": "",
  "card": null,
  "parent": null,
  "mentions": [15, 16],
  "attachments": [
    { "id": 3, "name": "log.txt", "url": "https://host/.../ab12_log.txt", "mime": "text/plain", "size": 2048,
      "encrypted_name": "", "nonce": "", "key_version": null }
  ],
  "reactions": [ { "emoji": "fire", "count": 2, "user_ids": [12, 15], "me": true } ],
  "reply_count": 0,
  "pinned": false, "pinned_by": null, "pinned_at": null,
  "edited_at": null, "deleted_at": null,
  "created_at": "2026-09-16T19:00:00Z"
}`}</Pre>
        <p className="text-xs text-text-muted">
          For DM messages, <Code>is_encrypted</Code> is <Code>true</Code>, <Code>content</Code> is empty, and{' '}
          <Code>ciphertext</Code>/<Code>nonce</Code>/<Code>key_version</Code> are populated instead. E2E v2 DM
          messages have <Code>format: 2</Code> and fill <Code>client_id</Code>/<Code>sender_device</Code>/
          <Code>edit_seq</Code>/<Code>signature</Code> (see End-to-End Encryption v2); everything else has{' '}
          <Code>format: 1</Code> and leaves them blank. Deleted messages come back with empty{' '}
          <Code>content</Code>/<Code>ciphertext</Code>/<Code>nonce</Code>/<Code>signature</Code>/
          <Code>attachments</Code> and <Code>deleted_at</Code> set. <Code>card</Code> is <Code>null</Code> for ordinary
          messages and a server-built object for a command card (see Command Cards below); clients render a card only
          from this field and never from <Code>content</Code>.
        </p>
      </Section>

      <Section title="Servers">
        <MethodPath method="GET" path="/servers/" />
        <p className="text-xs text-text-muted mb-2">→ <Code>{'{ results: [server, ...] }'}</Code>. <Code>channels</Code> on each server only lists channels you can see.</p>
        <MethodPath method="POST" path="/servers/" className="mt-2" />
        <p className="text-xs text-text-muted mb-2">
          <Code>{'{ name, description?, icon?, is_public? }'}</Code> — creates the server, makes you owner,
          adds a default <Code>general</Code> channel.
        </p>
        <p className="text-xs text-text-muted mb-2">
          <Code>is_public</Code> is honoured only for platform administrators, same as the{' '}
          <Code>PATCH</Code>. Deployments that predate it ignore the field, so a client that offers the
          choice at creation should check <Code>is_public</Code> on the response and follow up with{' '}
          <Code>{'PATCH /servers/{id}/'}</Code> when it came back <Code>false</Code>.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/servers/{id}/', 'Server detail'],
            ['PATCH', '/servers/{id}/', 'Update name/description/icon (owner/admin)'],
            ['DELETE', '/servers/{id}/', 'Delete (owner or platform admin)'],
            ['GET', '/servers/{id}/members/', 'List members'],
            ['POST', '/servers/{id}/members/', 'Add a member: { user_id, server_role } (owner/admin, 409 if already a member, 400 if target not staff)'],
            ['PATCH', '/servers/{id}/members/{user_id}/', 'Update server_role and/or muted (owner/admin)'],
            ['DELETE', '/servers/{id}/members/{user_id}/', 'Kick a member (kick_members or manage_server); you may always remove yourself, owner cannot be removed'],
            ['POST', '/servers/{id}/members/{user_id}/timeout/', 'Time a member out: { duration } in minutes (kick_members or manage_server)'],
            ['DELETE', '/servers/{id}/members/{user_id}/timeout/', 'Lift a timeout early'],
            ['GET', '/servers/{id}/bans/', 'List server bans (ban_members or manage_server)'],
            ['POST', '/servers/{id}/bans/', 'Ban a user: { user_id, reason? }'],
            ['DELETE', '/servers/{id}/bans/{user_id}/', 'Unban a user'],
            ['POST', '/servers/{id}/channels/', 'Create a channel: { name, topic?, category?, is_private?, allowed_members? } (owner/admin)'],
            ['GET', '/channels/{id}/', 'Channel detail'],
            ['PATCH', '/channels/{id}/', 'Update name/topic/category/position/is_private/allowed_members (owner/admin)'],
            ['DELETE', '/channels/{id}/', 'Delete a channel (owner/admin)'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2"><Code>server_role</Code> is <Code>admin</Code> or <Code>member</Code> (owner can&apos;t be assigned). <Code>allowed_members</Code> only applies when <Code>is_private</Code> is true.</p>
        <p className="text-xs text-text-muted mt-2">
          A channel with <Code>is_private</Code> is visible only to the people in <Code>allowed_members</Code>{' '}
          (user ids), anyone an override for one of their roles or for them lets in, server administrators, the
          owner and platform administrators. Everyone else gets a <Code>404</Code>. <Code>PATCH</Code> replaces{' '}
          <Code>allowed_members</Code> as a whole, so send back the list you got plus your change.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Server object, new fields:</p>
        <Table
          headers={['Field', 'Type', 'Description']}
          rows={[
            [<Code>is_public</Code>, 'boolean', 'Whether the server is publicly discoverable/joinable'],
            [<Code>my_permissions</Code>, 'number', "The current user's resolved server-level permission bitmask"],
            [<Code>roles</Code>, 'array', 'All roles in the server (see Roles below)'],
          ]}
        />
        <p className="text-xs text-text-muted mt-1">
          Existing fields unchanged: <Code>id</Code>, <Code>name</Code>, <Code>slug</Code>,{' '}
          <Code>description</Code>, <Code>icon_url</Code>, <Code>owner</Code>, <Code>member_count</Code>,{' '}
          <Code>my_role</Code>, <Code>channels</Code>, <Code>created_at</Code>. <Code>my_role</Code>{' '}
          (<Code>owner</Code>/<Code>admin</Code>/<Code>member</Code>) is kept for backward compatibility —
          prefer <Code>my_permissions</Code> for gating UI.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Only platform admins can toggle <Code>is_public</Code>, via <Code>{'PATCH /servers/{id}/'}</Code>{' '}
          with <Code>{'{ is_public: true }'}</Code> (<Code>403</Code> otherwise). Also accepted on{' '}
          <Code>POST /servers/</Code> (ignored for non-admins).
        </p>
      </Section>

      <Section title="Public Servers: Discover, Join, Leave">
        <MethodPath method="GET" path="/servers/discover/" />
        <p className="text-xs text-text-muted mb-2">Any authenticated user.</p>
        <Pre>{`{
  "results": [
    {
      "id": 3,
      "name": "Community Hub",
      "slug": "community-hub",
      "description": "Talk about everything 999",
      "icon_url": "https://...",
      "member_count": 128,
      "is_member": false,
      "created_at": "2026-09-17T20:00:00Z"
    }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">Use <Code>is_member</Code> to decide whether to show a Join or an Open button.</p>
        <MethodPath method="POST" path="/servers/{id}/join/" className="mt-3" />
        <p className="text-xs text-text-muted mb-2">
          Any authenticated user for public servers; staff for private. Returns the full server object (
          <Code>201</Code>). <Code>409</Code> if already a member. <Code>403</Code> if the server is not
          public and you are not staff.
        </p>
        <MethodPath method="DELETE" path="/servers/{id}/join/" />
        <p className="text-xs text-text-muted">
          Leave a server. <Code>204</Code> on success. <Code>400</Code> if you are the owner (owners cannot
          leave). <Code>404</Code> if not a member.
        </p>
      </Section>

      <Section title="Roles">
        <p className="text-sm text-text-secondary">
          Each server has named roles with colors, an ordered hierarchy, and a permission bitmask. Channels
          can override permissions per role or per member, exactly like Discord.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Permission bitmask — fetch the canonical map:</p>
        <MethodPath method="GET" path="/permissions/" className="mt-2" />
        <Pre>{`{
  "permissions": {
    "view_channels": 1,
    "send_messages": 2,
    "manage_messages": 4,
    "manage_channels": 8,
    "manage_server": 16,
    "manage_roles": 32,
    "kick_members": 64,
    "ban_members": 128,
    "mention_everyone": 256,
    "attach_files": 512,
    "add_reactions": 1024,
    "manage_threads": 2048,
    "administrator": 4096
  }
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>administrator</Code> (4096) grants every permission and bypasses channel overrides. Check
          client-side with <Code>{'(perms & bit) !== 0'}</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Role shape:</p>
        <Pre>{`{
  "id": 12,
  "server": 3,
  "name": "Moderator",
  "color": "#FF5733",
  "position": 50,
  "permissions": 1543,
  "permission_names": ["view_channels", "send_messages", "manage_messages", "attach_files", "add_reactions"],
  "is_default": false,
  "created_at": "2026-09-17T20:10:00Z"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>position</Code>: higher = more authority. The default <Code>@everyone</Code> role is{' '}
          <Code>position 0</Code>. <Code>is_default</Code>: the <Code>@everyone</Code> role, cannot be
          renamed, repositioned, or deleted — every member implicitly has it. <Code>permission_names</Code>{' '}
          is a read-only convenience list derived from the bitmask.
        </p>
        <p className="text-xs text-text-muted">
          Every server is created with two roles: <Code>@everyone</Code> (basic view/send/react/attach) and{' '}
          <Code>Admin</Code> (administrator). The creator gets the <Code>Admin</Code> role.
        </p>
        <MethodPath method="GET" path="/servers/{id}/roles/" className="mt-3" />
        <p className="text-xs text-text-muted mb-2">Any member. → <Code>{'{ results: [role, ...] }'}</Code>, ordered by position desc.</p>
        <MethodPath method="POST" path="/servers/{id}/roles/" />
        <p className="text-xs text-text-muted mb-2">Requires <Code>manage_roles</Code>.</p>
        <Pre>{`{
  "name": "Moderator",
  "color": "#FF5733",
  "position": 50,
  "permissions": 1607
}`}</Pre>
        <p className="text-xs text-text-muted">
          You cannot create a role at or above your own highest role position (unless owner or platform
          admin) — the position is clamped below yours. <Code>201</Code> with the role object. <Code>409</Code>{' '}
          if the name is taken.
        </p>
        <MethodPath method="PATCH" path="/servers/{id}/roles/{role_id}/" className="mt-3" />
        <p className="text-xs text-text-muted mb-2">Requires <Code>manage_roles</Code>. All fields optional.</p>
        <Pre>{`{ "name": "Senior Mod", "color": "#00AAFF", "permissions": 1671, "position": 60 }`}</Pre>
        <p className="text-xs text-text-muted">
          The <Code>@everyone</Code> role rejects <Code>name</Code>/<Code>position</Code> changes
          (permissions/color still editable). You cannot edit a role at or above your highest role.{' '}
          <Code>position</Code> is clamped below your highest role.
        </p>
        <MethodPath method="DELETE" path="/servers/{id}/roles/{role_id}/" className="mt-3" />
        <p className="text-xs text-text-muted">
          Requires <Code>manage_roles</Code>. <Code>204</Code>. <Code>400</Code> for the <Code>@everyone</Code>{' '}
          role. <Code>403</Code> for a role at or above your highest role.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-4">Assign roles to a member:</p>
        <MethodPath method="PUT" path="/servers/{id}/members/{user_id}/roles/" />
        <p className="text-xs text-text-muted mb-2">Requires <Code>manage_roles</Code>.</p>
        <Pre>{`{ "role_ids": [12, 15] }`}</Pre>
        <p className="text-xs text-text-muted">
          Replaces the member&apos;s role set (<Code>@everyone</Code> is always implicit, cannot be assigned/
          removed). You cannot assign a role at or above your own highest role. Returns the updated member
          object:
        </p>
        <Pre>{`{
  "id": 44,
  "user": { "id": 1450, "username": "saint", "display_name": "saint", "avatar": "...", "role": "editor" },
  "server_role": "member",
  "roles": [
    { "id": 12, "name": "Moderator", "color": "#FF5733", "position": 50 }
  ],
  "muted": false,
  "timeout_until": null,
  "joined_at": "2026-09-17T20:00:00Z"
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>timeout_until</Code> is an ISO-8601 datetime while the member is timed out and{' '}
          <Code>null</Code> otherwise. Once it passes, posting is allowed again on its own — no call is
          needed to clear it. See Moderation below.
        </p>
        <p className="text-xs text-text-muted"><Code>{'GET /servers/{id}/members/'}</Code> now includes each member&apos;s <Code>roles</Code> array too.</p>
      </Section>

      <Section title="Channel Permission Overrides">
        <p className="text-sm text-text-secondary">
          Overrides let a channel grant or revoke specific permissions for a role or a single member. They work
          together with <Code>is_private</Code>/<Code>allowed_members</Code>: a private channel is closed to
          anyone it isn&apos;t shared with, whatever <Code>@everyone</Code> may do.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Override shape:</p>
        <Pre>{`{
  "id": 7,
  "channel": 2,
  "role": 12,
  "member": null,
  "allow": 1,
  "deny": 0
}`}</Pre>
        <p className="text-xs text-text-muted">
          Exactly one of <Code>role</Code> or <Code>member</Code> is set. <Code>member</Code> is the{' '}
          <span className="font-semibold text-text-primary">ServerMember id</span> (the <Code>id</Code> field
          from the members list), not the user id.
        </p>
        <MethodPath method="GET" path="/channels/{id}/overrides/" className="mt-3" />
        <p className="text-xs text-text-muted mb-2">Any member who can view the channel. → <Code>{'{ results: [override, ...] }'}</Code></p>
        <MethodPath method="PUT" path="/channels/{id}/overrides/" />
        <p className="text-xs text-text-muted mb-2">Requires <Code>manage_channels</Code>. Upserts (one override per role, one per member, per channel).</p>
        <p className="text-xs text-text-muted font-semibold mt-2">For a role:</p>
        <Pre>{`{ "role": 12, "allow": 8, "deny": 0 }`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-2">For a member:</p>
        <Pre>{`{ "member": 44, "allow": 0, "deny": 2 }`}</Pre>
        <p className="text-xs text-text-muted">Provide exactly one of <Code>role</Code>/<Code>member</Code> or you get <Code>400</Code>.</p>
        <MethodPath method="DELETE" path="/channels/{id}/overrides/{override_id}/" className="mt-3" />
        <p className="text-xs text-text-muted">Requires <Code>manage_channels</Code>. <Code>204</Code>.</p>
      </Section>

      <Section title="Permission Resolution">
        <p className="text-sm text-text-secondary">
          Mirror this client-side to pre-disable UI. The server is authoritative.
        </p>
        <Pre>{`1. If user is the server owner or a platform admin -> ALL permissions.
2. base = @everyone.permissions
3. base |= each of the member's assigned role permissions
4. If base has administrator -> ALL permissions.
5. If evaluating a channel:
   a. perms = base
   b. Apply @everyone channel override:  perms = (perms & ~deny) | allow
   c. Apply combined role overrides:      perms = (perms & ~deny) | allow
   d. Apply member channel override:      perms = (perms & ~deny) | allow
6. If perms has administrator -> ALL permissions.
7. If the channel is private:
   a. on allowed_members, and their own override doesn't deny view_channels
                                         -> perms | view_channels
   b. a role or member override (not @everyone's) allows view_channels -> perms
   c. otherwise                          -> no permissions`}</Pre>
        <p className="text-xs text-text-muted">
          Member overrides beat role overrides; role overrides beat the base. <Code>my_permissions</Code> on
          the server object is the result of steps 1-4 (server-level, no channel).
        </p>
      </Section>

      <Section title="Moderation">
        <p className="text-sm text-text-secondary leading-relaxed">
          Four server-level actions — mute, timeout, kick, ban — plus a site-wide tier for platform
          administrators. Enforcement is server-side: a restricted user is rejected at send time, so the
          client only needs to mirror the state to pre-disable its UI.
        </p>
        <Table
          headers={['Action', 'Scope', 'Endpoint', 'Permission']}
          rows={[
            ['Mute', 'Server', 'PATCH /servers/{id}/members/{user_id}/', <Code>manage_server</Code>],
            ['Timeout', 'Server', 'POST / DELETE /servers/{id}/members/{user_id}/timeout/', <Code>kick_members</Code>],
            ['Kick', 'Server', 'DELETE /servers/{id}/members/{user_id}/', <Code>kick_members</Code>],
            ['Ban', 'Server', 'POST / DELETE /servers/{id}/bans/', <Code>ban_members</Code>],
            ['Ban / mute / timeout', 'Site-wide', 'POST / DELETE /site-moderation/', 'Platform admin'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          <Code>manage_server</Code> (16) is accepted in place of <Code>kick_members</Code> (64) or{' '}
          <Code>ban_members</Code> (128) everywhere above. Server owners and platform administrators always
          pass. Mute is the exception: it needs <Code>manage_server</Code> specifically.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Mute — indefinite, server-scoped</p>
        <MethodPath method="PATCH" path="/servers/{id}/members/{user_id}/" />
        <Pre>{`{ "muted": true }`}</Pre>
        <p className="text-xs text-text-muted">
          They stay a member and keep reading; they just can&apos;t post in any channel on that server.
          Broadcasts <Code>member.updated</Code>. The owner cannot be muted.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Timeout — a mute with an expiry</p>
        <MethodPath method="POST" path="/servers/{id}/members/{user_id}/timeout/" />
        <Pre>{`{ "duration": 60 }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>duration</Code> is required, in <span className="font-semibold text-text-primary">minutes</span>,
          1–40320 (28 days). Sets <Code>timeout_until</Code> on the member and broadcasts{' '}
          <Code>member.timeout</Code>. The owner cannot be timed out.
        </p>
        <MethodPath method="DELETE" path="/servers/{id}/members/{user_id}/timeout/" className="mt-2" />
        <p className="text-xs text-text-muted">
          Clears it early. Broadcasts <Code>member.updated</Code> with <Code>timeout_until: null</Code>.
          Letting it lapse instead needs no call at all.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Kick — removal without a ban</p>
        <MethodPath method="DELETE" path="/servers/{id}/members/{user_id}/" />
        <p className="text-xs text-text-muted">
          Broadcasts <Code>member.left</Code>. A kicked user can rejoin immediately if the server is public
          (or be re-added by a moderator) — ban them instead to keep them out. Self-removal is always
          allowed; the owner can never be removed.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-4">Ban — removal that survives a rejoin</p>
        <MethodPath method="GET" path="/servers/{id}/bans/" />
        <p className="text-xs text-text-muted mb-2">→ <Code>{'{ results: [ban, ...] }'}</Code></p>
        <Pre>{`{
  "id": 7,
  "server": 3,
  "user": { "id": 15, "username": "jdoe", "display_name": "J Doe", "avatar": "", "role": "editor" },
  "reason": "Spam",
  "banned_by": { "id": 12, "username": "admin", "display_name": "Admin", "avatar": "", "role": "administrator" },
  "created_at": "2026-09-10T17:00:00Z"
}`}</Pre>
        <MethodPath method="POST" path="/servers/{id}/bans/" className="mt-2" />
        <Pre>{`{ "user_id": 15, "reason": "Spam" }`}</Pre>
        <p className="text-xs text-text-muted">
          Creates or updates the ban record, removes the user from the server if they were a member, and
          broadcasts <Code>member.left</Code> followed by <Code>member.banned</Code>. A banned user who tries
          to join gets <Code>403 &quot;You are banned from this server.&quot;</Code> The server owner and
          platform administrators cannot be banned.
        </p>
        <MethodPath method="DELETE" path="/servers/{id}/bans/{user_id}/" className="mt-2" />
        <p className="text-xs text-text-muted">
          Broadcasts <Code>member.unbanned</Code>; they can rejoin afterwards. <Code>404</Code> if that user
          isn&apos;t banned.
        </p>
      </Section>

      <Section title="Site-wide Moderation" defaultOpen={false}>
        <p className="text-sm text-text-secondary leading-relaxed">
          Platform administrators only (<Code>UserProfile.is_administrator</Code> or a Django superuser).
          These apply across every chat server <span className="font-semibold text-text-primary">and</span>{' '}
          DMs, independent of any server&apos;s own roles. Non-admins get{' '}
          <Code>403 &quot;Administrator access required.&quot;</Code>
        </p>
        <MethodPath method="GET" path="/site-moderation/?active=true" className="mt-3" />
        <p className="text-xs text-text-muted mb-2">
          Without <Code>active=true</Code> you get every record, including revoked and expired ones.
        </p>
        <Pre>{`{
  "results": [
    {
      "id": 1,
      "user": { "id": 15, "username": "jdoe", "display_name": "J Doe", "avatar": "", "role": "editor" },
      "action": "ban",
      "reason": "Repeated harassment",
      "moderator": { "id": 12, "username": "admin", "display_name": "Admin", "avatar": "", "role": "administrator" },
      "expires_at": null,
      "is_active": true,
      "created_at": "2026-09-10T17:00:00Z"
    }
  ]
}`}</Pre>
        <MethodPath method="POST" path="/site-moderation/" className="mt-3" />
        <Pre>{`{
  "user_id": 15,
  "action": "ban",
  "reason": "Repeated harassment",
  "duration": 1440
}`}</Pre>
        <Table
          headers={['Field', 'Required', 'Notes']}
          rows={[
            [<Code>user_id</Code>, 'yes', 'Target user'],
            [<Code>action</Code>, 'yes', 'ban, mute, or timeout'],
            [<Code>reason</Code>, 'no', 'Max 500 characters'],
            [<Code>duration</Code>, 'no', 'Minutes, max 525600 (1 year). Omit for "until revoked"'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          A new action of the same type for the same user deactivates the previous one. Platform
          administrators cannot be moderated.
        </p>
        <MethodPath method="DELETE" path="/site-moderation/{id}/" className="mt-3" />
        <p className="text-xs text-text-muted">Sets <Code>is_active: false</Code>. <Code>204</Code>.</p>
        <p className="text-xs text-text-muted font-semibold mt-4">What each action does</p>
        <Table
          headers={['Action', 'Blocks posting', 'Blocks chat access', 'Blocks DMs', 'Auto-expires']}
          rows={[
            [<Code>ban</Code>, 'yes', 'yes', 'yes', 'only with duration'],
            [<Code>mute</Code>, 'yes', 'no (can still read)', 'yes', 'only with duration'],
            [<Code>timeout</Code>, 'yes', 'no (can still read)', 'yes', 'only with duration'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          Site-banned users lose chat access entirely (<Code>has_chat_access</Code> returns false) and should
          be dropped from server views on the next <Code>resync</Code>.
        </p>
      </Section>

      <Section title="Moderation Enforcement" defaultOpen={false}>
        <p className="text-sm text-text-secondary">
          What the API refuses, and with which message. There is no endpoint that reports your own
          restrictions, so a client can pre-disable its composer from the member fields it can already see
          (<Code>muted</Code>, <Code>timeout_until</Code>) and must treat the site-wide cases as a{' '}
          <Code>403</Code> on send.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Posting in a channel — blocked when any of:</p>
        <Pre>{`1. An active site-wide ban, mute, or timeout on the user
2. ServerMember.muted is true
3. ServerMember.timeout_until is in the future
4. The user lacks send_messages on that channel

-> 403 { "detail": "You cannot post in this channel." }`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Posting in a DM</p>
        <Pre>{`Active site-wide ban / mute / timeout
-> 403 { "detail": "You are restricted from sending messages." }`}</Pre>
        <p className="text-xs text-text-muted font-semibold mt-3">Joining a server</p>
        <Pre>{`Active site-wide ban, or a ServerBan for that server
-> 403 { "detail": "You are banned from this server." }`}</Pre>
        <p className="text-xs text-text-muted">
          Platform administrators bypass member-level mute/timeout checks when posting, and cannot be banned.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Moderation errors</p>
        <Table
          headers={['Status', 'detail', 'Cause']}
          rows={[
            ['400', 'A duration in minutes is required.', 'Timeout POST without duration'],
            ['400', 'Duration must be between 1 and 40320 minutes.', 'Server timeout out of range'],
            ['400', 'Duration must be between 1 and 525600 minutes.', 'Site timeout out of range'],
            ['400', 'Invalid action.', 'Site moderation action not ban/mute/timeout'],
            ['400', 'The owner cannot be banned. / ...timed out. / ...removed.', 'Target is the server owner'],
            ['400', 'Administrators cannot be banned. / ...moderated.', 'Target is a platform admin'],
            ['403', 'You cannot ban members.', 'Missing ban_members and manage_server'],
            ['403', 'You cannot remove members.', 'Missing kick_members and manage_server'],
            ['404', 'Ban not found.', 'Unban on a user who is not banned'],
          ]}
        />
      </Section>

      <Section title="Channel Messages (plaintext)">
        <MethodPath method="GET" path="/channels/{id}/messages/?limit=30&before={messageId}" />
        <Table
          headers={['Param', 'Description']}
          rows={[
            [<Code>limit</Code>, 'Default 30, max 100'],
            [<Code>{'before={id}'}</Code>, 'Older messages than that id (infinite scroll up)'],
            [<Code>{'after={id}'}</Code>, 'Newer messages than that id (catch-up)'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          → <Code>{'{ results: [message, ...], has_more }'}</Code>, ascending by id. <Code>has_more</Code>{' '}
          means older messages exist before the first item.
        </p>
        <MethodPath method="POST" path="/channels/{id}/messages/" className="mt-3" />
        <Pre>{`{
  "content": "hello",
  "parent": null,
  "mentions": [15],
  "attachments": [ { "name": "log.txt", "url": "chat/attachments/ab12_log.txt", "mime": "text/plain", "size": 2048 } ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>content</Code> or at least one attachment is required. <Code>attachments[].url</Code> is the{' '}
          <Code>url</Code> returned by the upload endpoint. <Code>mentions</Code> keeps only ids that are server
          members. <Code>parent</Code> makes it a threaded reply. Returns the created <Code>message</Code>{' '}
          (201) and broadcasts <Code>message.created</Code>.
        </p>
      </Section>

      <Section title={"Command Cards"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">A command&apos;s answer (the app&apos;s <Code>{"/np"}</Code>, <Code>{"/np -h"}</Code>, <Code>{"/broadcast -h"}</Code>, <Code>{"/help"}</Code>, <Code>{"/theme"}</Code>, <Code>{"/changelog"}</Code> and result lines like &quot;Muted X&quot; with <Code>{"-s"}</Code>) is posted to the room as a *card*. The client names the command and the server builds the card, so a card can&apos;t be written by a member the way chat text can. The one exception is <Code>{"result"}</Code>, whose wording comes from the client but only under a fixed set of titles, with the privileged ones limited to people who hold that standing.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">POST</strong> <Code>{"/channels/{id}/messages/"}</Code></p>
          <Pre>{`{ "command": { "name": "np_history", "user_id": 15, "count": 10 }, "parent": null }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">When <Code>{"command"}</Code> is present, <Code>{"content"}</Code>, <Code>{"attachments"}</Code>, <Code>{"mentions"}</Code> and any <Code>{"card"}</Code> key in the body are ignored. Returns the created <Code>{"message"}</Code> (201) with <Code>{"card"}</Code> set and <Code>{"content"}</Code> holding a short server-written summary (<Code>{"Shared recent plays"}</Code>) for previews, notifications and clients that don&apos;t know about cards. The usual channel rules apply (<Code>{"can_post_channel"}</Code>, mute/timeout, throttle). Anything else in <Code>{"content"}</Code>, including text shaped like a card, stays text with <Code>{"card: null"}</Code>.</p>
          <Table
            headers={["name", "Extra fields", "Card", "Rule"]}
            rows={[
              [<><Code>{"help"}</Code></>, "none", <><Code>{"{ \"kind\": \"help\" }"}</Code></>, "Anyone who can post"],
              [<><Code>{"np"}</Code></>, <><Code>{"user_id?"}</Code></>, <><Code>{"{ \"kind\": \"npNow\", \"user\": brief, \"song\": 42, \"updated_at\": \"...\" }"}</Code></>, <>Your own, or another user&apos;s if they turned on <Code>{"public_now_playing"}</Code>. 404 if nothing is playing (same 5 minute staleness as <Code>{"/accounts/profile/{id}/np/"}</Code>)</>],
              [<><Code>{"np_history"}</Code></>, <><Code>{"user_id?"}</Code>, <Code>{"count?"}</Code></>, <><Code>{"{ \"kind\": \"npHistory\", \"user\": brief | null, \"items\": [{ \"song\": 42, \"played_at\": \"...\" }], \"total\": 120, \"capped\": false }"}</Code></>, <>Your own, or another user&apos;s if they turned on <Code>{"public_play_history"}</Code>. <Code>{"user"}</Code> is <Code>{"null"}</Code> for your own. Newest first from the synced <Code>{"listening_plays"}</Code>. <Code>{"count"}</Code> defaults to 10, max 25 (<Code>{"capped"}</Code> says it was clamped)</>],
              [<><Code>{"broadcast_history"}</Code></>, <><Code>{"count?"}</Code></>, <><Code>{"{ \"kind\": \"broadcastHistory\", \"items\": [broadcast, ...], \"total\": 7 }"}</Code></>, <>Platform administrators with 2FA, the same gate as <Code>{"GET /juicewrld/notifications/broadcast/"}</Code></>],
              [<><Code>{"theme_list"}</Code></>, "none", <><Code>{"{ \"kind\": \"themeList\" }"}</Code></>, "Anyone who can post. Each viewer's client shows its own list"],
              [<><Code>{"changelog"}</Code></>, <><Code>{"branch"}</Code>, <Code>{"count?"}</Code></>, <><Code>{"{ \"kind\": \"changelog\", \"branch\": \"web\", \"commits\": [{ \"sha\", \"message\", \"author\", \"date\", \"url\" }] }"}</Code></>, <>Anyone who can post. The server reads the commits from GitHub (<Code>{"CHANGELOG_GITHUB_REPO"}</Code>, default <Code>{"Juice-WRLD-API/Unreleased"}</Code>; optional <Code>{"GITHUB_TOKEN"}</Code> for the rate limit; cached 60 seconds) and builds each <Code>{"url"}</Code> from the sha. <Code>{"branch"}</Code> must look like a branch name; <Code>{"count"}</Code> defaults to 1, max 15. 502 if GitHub can&apos;t be reached. Whether the newest commit is live is worked out by each viewer&apos;s client</>],
              [<><Code>{"result"}</Code></>, <><Code>{"title"}</Code>, <Code>{"text"}</Code></>, <><Code>{"{ \"kind\": \"result\", \"title\": \"Muted\", \"text\": \"Muted Bob\" }"}</Code></>, <><Code>{"title"}</Code> must be exactly one of the listed titles (anything else is 400). Open: <Code>{"Theme"}</Code>, <Code>{"Muted"}</Code>, <Code>{"Unmuted"}</Code>, <Code>{"Unmute"}</Code>, <Code>{"Last seen"}</Code>. Moderators of the room (manage messages, manage server, kick or ban) or administrators: <Code>{"Bans"}</Code>, <Code>{"Purged"}</Code>, <Code>{"Promote"}</Code>, <Code>{"Promoted"}</Code>. Platform administrators with 2FA: <Code>{"Role granted"}</Code>, <Code>{"Role removed"}</Code>, <Code>{"Roles"}</Code>, <Code>{"Auto-approve"}</Code>, <Code>{"Broadcast"}</Code>. <Code>{"text"}</Code> is required and clamped to 1000 characters. The wording is the poster&apos;s own claim</>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Cards carry song ids, not titles; clients look the titles up. Errors are <Code>{"{ detail }"}</Code>: 400 for a bad <Code>{"command"}</Code>, <Code>{"count"}</Code>, <Code>{"user_id"}</Code>, <Code>{"branch"}</Code> or <Code>{"title"}</Code>, 403 when the privacy, moderator or administrator rule fails, 404 for an unknown user or nothing playing, 502 when GitHub can&apos;t be read for <Code>{"changelog"}</Code>. A card message can&apos;t be edited (<Code>{"PATCH"}</Code> returns 400); it can be deleted like any message, after which <Code>{"card"}</Code> comes back <Code>{"null"}</Code>. Cards are unavailable in direct messages (400): the server can&apos;t see inside an encrypted conversation, so the app shares those answers as plain text.</p>
        </div>
      </Section>

      <Section title="Direct Messages (end-to-end encrypted)">
        <p className="text-sm text-text-secondary">
          DM bodies are encrypted client-side; the server stores and relays ciphertext only. See End-to-End
          Encryption below for the full crypto flow.
        </p>
        <MethodPath method="GET" path="/dms/" className="mt-2" />
        <p className="text-xs text-text-muted mb-2">→ <Code>{'{ results: [conversation, ...] }'}</Code></p>
        <Pre>{`{
  "id": 20,
  "is_group": false,
  "name": "",
  "created_by": 12,
  "current_key_version": 1,
  "participants": [ { "id": 1, "user": user_brief, "muted": false, "joined_at": "..." } ],
  "created_at": "...", "updated_at": "..."
}`}</Pre>
        <MethodPath method="POST" path="/dms/" className="mt-3" />
        <Pre>{`{ "participant_ids": [15], "is_group": false, "name": "" }`}</Pre>
        <p className="text-xs text-text-muted">
          Your own id is added automatically; all participants must be staff. A 2-person non-group conversation
          that already exists returns <Code>200</Code> with the existing conversation instead of duplicating
          it. Groups (<Code>is_group: true</Code> or 3+ participants) may set <Code>name</Code>. Run the E2E
          envelope distribution after creating, before sending encrypted messages.
        </p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/dms/{id}/', 'Conversation detail'],
            ['PATCH', '/dms/{id}/', '{ name?, add_participant_ids?, remove_participant_ids? } (participant). Adding or removing a participant bumps current_key_version — broadcasts conversation.updated, key.rotated on rotation. v2 clients then sign the new member list (/dms/{id}/members/signed/)'],
            ['DELETE', '/dms/{id}/', 'Delete (creator or platform admin)'],
            ['GET', '/dms/{id}/messages/?limit=30&before={messageId}', 'Same pagination as channels; returns encrypted message objects'],
            ['POST', '/dms/{id}/messages/', 'Create an encrypted message (below)'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3"><Code>{'POST /dms/{id}/messages/'}</Code>:</p>
        <Pre>{`{
  "ciphertext": "base64...", "nonce": "base64...", "key_version": 1,
  "parent": null,
  "mentions": [15],
  "attachments": [
    { "name": "attachment.bin", "url": "chat/attachments/xx_attachment.bin", "mime": "application/octet-stream",
      "size": 1024, "encrypted_name": "base64...", "nonce": "base64...", "key_version": 1 }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>ciphertext</Code> (with <Code>nonce</Code>/<Code>key_version</Code>) or at least one attachment
          is required. Attachments must be encrypted client-side before upload, each with its own{' '}
          <Code>nonce</Code>/<Code>key_version</Code> and optional <Code>encrypted_name</Code>.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">v2 message (<Code>format: 2</Code>)</p>
        <Pre>{`{
  "format": 2,
  "client_id": "01J9Z4...",            // client-generated, unique per conversation
  "sender_device": "uuid-per-device",  // your device_id string, not the row id
  "edit_seq": 0,
  "signature": "base64 Ed25519 detached signature",
  "ciphertext": "base64...", "nonce": "base64...", "key_version": 3,
  "parent": null,
  "mentions": [15],
  "attachments": [ { "name": "attachment.bin", "url": "chat/attachments/xx_attachment.bin", "mime": "application/octet-stream", "size": 1024 } ]
}`}</Pre>
        <Table
          headers={['Rule', 'Server behaviour']}
          rows={[
            [<Code>format</Code>, 'Omitted, null, "" or 1 is a v1 message and ignores the v2 fields. Anything other than 1 or 2 → 400 "format must be 1 or 2."'],
            [<><Code>client_id</Code> + <Code>signature</Code></>, 'Both required (client_id truncated to 64 chars) → 400 "v2 messages require client_id and signature."'],
            [<Code>sender_device</Code>, 'Must be one of your non-revoked device_ids → 400 "sender_device must be one of your devices."'],
            [<Code>edit_seq</Code>, 'Must be 0 (or omitted) on send → 400 "edit_seq must be 0 on send."'],
            [<Code>ciphertext</Code>, 'Required even with attachments — the attachment manifest lives in the encrypted body → 400 "v2 messages require ciphertext."'],
            ['Retry with the same client_id', "Idempotent: if you already sent it, the existing message comes back (201, no second message.created). If another user holds that client_id in the conversation → 409 \"client_id is already in use.\""],
            ['Attachment order', 'Attachments are stored in request order, so att[i] in the encrypted manifest pairs with attachments[i] in the response (ascending id)'],
          ]}
        />
        <p className="text-xs text-text-muted">
          The server doesn&apos;t verify the signature — recipients check it against the sender device&apos;s{' '}
          <Code>sign_pub</Code> from its owner&apos;s signed device list. The ciphertext&apos;s associated data binds{' '}
          <Code>client_id</Code>, <Code>sender_device</Code>, <Code>edit_seq</Code> and the mentions.
        </p>
      </Section>

      <Section title="Message Actions (channels and DMs)">
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/messages/{id}/', 'Fetch a message'],
            ['PATCH', '/messages/{id}/', 'Author only. Plaintext: { content }. Encrypted: { ciphertext, nonce, key_version }. v2 (format 2): see below. Sets edited_at, broadcasts message.updated'],
            ['DELETE', '/messages/{id}/', <>Soft delete (author, server owner/admin, or platform admin); broadcasts message.deleted. <Code>?purge=1</Code> hard-deletes the row instead (same permission; replies are detached) and broadcasts message.purged</>],
            ['POST / DELETE', '/messages/{id}/pin/', 'Pin / unpin; broadcasts message.pinned / message.unpinned'],
            ['POST', '/messages/{id}/reactions/', '{ emoji } — add a reaction; broadcasts reaction.added'],
            ['DELETE', '/messages/{id}/reactions/', '{ emoji } or ?emoji= — remove your reaction; broadcasts reaction.removed'],
            ['GET', '/messages/{id}/thread/', 'Replies whose parent is this message'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">Create a reply by posting a normal message with <Code>parent</Code> set.</p>
        <p className="text-xs text-text-muted font-semibold mt-3">Editing a v2 message</p>
        <Pre>{`PATCH /messages/{id}/
{
  "format": 2, "client_id": "01J9Z4...", "sender_device": "uuid-per-device",
  "edit_seq": 1, "signature": "base64...",
  "ciphertext": "base64...", "nonce": "base64...", "key_version": 3,
  "mentions": [15]
}`}</Pre>
        <Table
          headers={['Status', 'detail', 'Cause']}
          rows={[
            ['400', 'v2 messages can only be edited as v2.', 'format omitted or 1 on a format 2 message'],
            ['400', 'client_id cannot change.', 'client_id differs from the stored one'],
            ['400', 'Edits require ciphertext, nonce and key_version.', 'Any of the three missing'],
            ['400', 'sender_device must be one of your devices.', 'Same device check as on send (it may be a different device of yours)'],
            ['409', 'edit_seq must go up.', <>edit_seq ≤ the stored one; the body also carries the current <Code>edit_seq</Code></>],
          ]}
        />
        <p className="text-xs text-text-muted">
          <Code>ciphertext</Code>/<Code>nonce</Code>/<Code>key_version</Code>/<Code>sender_device</Code>/
          <Code>edit_seq</Code>/<Code>signature</Code> are replaced together, and <Code>mentions</Code> is
          replaced too (mentions are bound into the associated data, so every edit restates them — omit it and
          they&apos;re cleared). v1 messages keep the v1 edit rules.
        </p>
      </Section>

      <Section title="Read State">
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['POST', '/channels/{id}/read/', '{ message_id } — marks the channel read up to that message; broadcasts read.receipt'],
            ['POST', '/dms/{id}/read/', 'Same, for a conversation'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          <Code>message_id</Code> may be omitted to clear. Combine <Code>read.receipt</Code> events with each
          message&apos;s <Code>created_at</Code>/id to render unread counts and read indicators.
        </p>
      </Section>

      <Section title="Attachments">
        <MethodPath method="POST" path="/uploads/" />
        <p className="text-xs text-text-muted mb-2">
          <Code>multipart/form-data</Code> with a <Code>file</Code> field. Max 25 MB, executable types rejected.
          For DM attachments, encrypt the file bytes client-side first and upload the encrypted blob as{' '}
          <Code>application/octet-stream</Code>.
        </p>
        <Pre>{`{ "name": "log.txt", "url": "chat/attachments/ab12_log.txt", "mime": "text/plain", "size": 2048 }`}</Pre>
        <p className="text-xs text-text-muted">
          Pass the returned <Code>url</Code> (+ <Code>name</Code>/<Code>mime</Code>/<Code>size</Code>) in a
          message&apos;s <Code>attachments</Code>. DM attachments also need <Code>encrypted_name</Code>,{' '}
          <Code>nonce</Code>, and <Code>key_version</Code>.
        </p>
        <p className="text-sm font-medium text-text-primary mt-4 mb-1">Chunked uploads (large files)</p>
        <p className="text-xs text-text-muted mb-2">
          <Code>POST /uploads/</Code> is capped at 25 MB. For anything bigger, send the file in pieces; the finished
          upload returns the same <Code>{'{ name, url, mime, size }'}</Code> object as <Code>/uploads/</Code> and is used
          the same way in <Code>attachments</Code>. Same blocked extensions as <Code>/uploads/</Code>; token auth required.
        </p>
        <Table
          headers={['Step', 'Request', 'Response']}
          rows={[
            ['1. Init', <>POST <Code>/uploads/chunked/init/</Code> JSON <Code>{'{ "filename", "total_size", "mime"? }'}</Code></>, <><Code>201</Code> <Code>{'{ "upload_id", "chunk_size", "total_chunks" }'}</Code></>],
            ['2. Chunks', <>POST <Code>/uploads/chunked/chunk/</Code> <Code>multipart/form-data</Code>: <Code>upload_id</Code>, <Code>chunk_index</Code> (0-based), <Code>chunk</Code> (the bytes)</>, <><Code>200</Code> <Code>{'{ "upload_id", "chunk_index", "chunks_received", "chunks_remaining" }'}</Code></>],
            ['3. Complete', <>POST <Code>/uploads/chunked/complete/</Code> JSON <Code>{'{ "upload_id" }'}</Code></>, <><Code>201</Code> <Code>{'{ "name", "url", "mime", "size" }'}</Code></>],
          ]}
        />
        <ul className="text-xs text-text-muted list-disc pl-5 space-y-1 mt-2">
          <li><Code>chunk_size</Code> is chosen by the server (default 8 MB); every chunk except the last must be exactly that size, and the last holds the remainder. A chunk of the wrong length is a 400.</li>
          <li>Chunks can be sent in any order, in parallel, and retried; resending an index overwrites it.</li>
          <li>Max total size is 1 GB by default (<Code>total_size</Code> above it is a 400). An unfinished upload is discarded after 6 hours.</li>
          <li><Code>complete</Code> answers 400 if any chunk is missing (<Code>Missing chunks: 3 (+2 more)</Code>) or the assembled size doesn&apos;t match <Code>total_size</Code>.</li>
          <li>An <Code>upload_id</Code> belongs to the user who created it; anyone else gets 404, as does an unknown id. A malformed id is a 400.</li>
          <li>Errors are <Code>{'{ detail }'}</Code>. Throttled under their own <Code>chat_upload_chunk</Code> scope (600/min), looser than <Code>/uploads/</Code> (60/min), since one file is many requests.</li>
          <li>For DMs, encrypt the whole file client-side first and chunk the ciphertext.</li>
        </ul>
        <MethodPath method="GET" path="/attachments/{attachmentId}/stream/" className="mt-3" />
        <p className="text-xs text-text-muted">
          Supports HTTP range requests. Access is checked against the message&apos;s channel/DM membership.
          Since <Code>{'<img>'}</Code>/<Code>{'<audio>'}</Code> can&apos;t send an <Code>Authorization</Code>{' '}
          header, this endpoint also accepts <Code>?token=</Code>; add <Code>?download=1</Code> to force
          download disposition. For DM attachments the bytes are ciphertext — decrypt with the conversation
          room key after fetching. An optional <Code>{'/{filename}'}</Code> suffix is accepted and ignored for lookup,
          so players can show a real file name.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Uploaded media (chat, donor files, news) is served with <Code>X-Content-Type-Options: nosniff</Code> and a
          sandboxing <Code>Content-Security-Policy</Code>, so an uploaded <Code>.html</Code> or <Code>.svg</Code> can&apos;t
          run script on the API origin. Fetch it with <Code>{'<img>'}</Code>/<Code>{'<audio>'}</Code>/<Code>fetch</Code>; don&apos;t
          expect to render it as a page.
        </p>
      </Section>

      <Section title="Presence">
        <MethodPath method="GET" path="/presence/" />
        <p className="text-xs text-text-muted">
          → <Code>{'{ online: [12, 15, 16] }'}</Code> — currently connected staff user ids. Live changes arrive
          as <Code>presence.update</Code> events.
        </p>
      </Section>

      <Section title="WebSocket">
        <Pre>{`wss://YOUR_HOST/juicewrld/ws/chat/`}</Pre>
        <p className="text-xs text-text-muted">
          Authenticate with a short-lived ticket: <Code>POST /chat/ws-ticket/</Code> with your token header, open the socket
          with no query string, and send <Code>{'{ "type": "auth", "ticket": "..." }'}</Code> as the first frame within 10
          seconds. Failure or silence closes the socket with <Code>4401</Code>, and so does the account later losing access
          (token deleted or rotated, deactivation, site ban). A legacy <Code>?token=</Code> in the URL may still be accepted,
          but don&apos;t rely on it. Full flow, rules and close conditions: Realtime Sockets tab. On connect you receive, in
          order:
        </p>
        <Pre>{`{ "type": "connected", "user_id": 12 }
{ "type": "presence.snapshot", "online": [12, 15] }`}</Pre>
        <p className="text-xs text-text-muted">
          The server auto-subscribes you to your servers, visible channels, and conversations, and tells your
          socket to resubscribe when membership changes.
        </p>
        <p className="text-xs text-text-muted font-semibold mt-3">Client → server</p>
        <Table
          headers={['Type', 'Payload', 'Effect']}
          rows={[
            [<Code>ping</Code>, '{}', 'Server replies { type: "pong" }'],
            [<Code>typing.start</Code>, '{ target: { kind: "channel"|"conversation", id } }', 'Broadcasts typing (active) to that room'],
            [<Code>typing.stop</Code>, 'same as above', 'Broadcasts typing (inactive)'],
            [<Code>resync</Code>, '{}', 'Re-subscribes your socket; replies { type: "resynced" }'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">Server → client</p>
        <Table
          headers={['Type', 'Key fields']}
          rows={[
            [<Code>message.created</Code>, 'message'],
            [<Code>message.updated</Code>, 'message'],
            [<Code>message.deleted</Code>, 'message_id, channel, conversation'],
            [<Code>message.purged</Code>, 'message_id, channel, conversation (row hard-deleted by ?purge=1; drop it from the list rather than showing a placeholder)'],
            [<><Code>message.pinned</Code> / <Code>message.unpinned</Code></>, 'message'],
            [<><Code>reaction.added</Code> / <Code>reaction.removed</Code></>, 'message_id, emoji, user_id, channel, conversation'],
            [<Code>read.receipt</Code>, 'user_id, last_read_message_id, channel or conversation'],
            [<Code>typing</Code>, 'user_id, active, kind, id'],
            [<Code>presence.update</Code>, 'user_id, online'],
            [<Code>now_playing.updated</Code>, 'user_id, now_playing (the track object, or null when cleared or when the user has public_now_playing off). Sent to every server the user is a member of, whenever they PATCH their now-playing state (see Now Playing in the Accounts tab)'],
            [<><Code>member.joined</Code> / <Code>member.updated</Code> / <Code>member.left</Code></>, 'server, member or user_id (member.updated also fires on role assignment)'],
            [<Code>member.timeout</Code>, 'server, member (member.timeout_until is now set)'],
            [<Code>member.banned</Code>, 'server, ban — fires right after the member.left for the same user'],
            [<Code>member.unbanned</Code>, 'server, user_id'],
            [<Code>resync</Code>, '(no payload) — sent to a user whose own access changed; re-fetch servers and memberships'],
            [<Code>server.updated</Code>, 'server'],
            [<><Code>channel.created</Code> / <Code>channel.updated</Code></>, 'server, channel'],
            [<Code>channel.deleted</Code>, 'server, channel_id'],
            [<Code>conversation.updated</Code>, 'conversation'],
            [<Code>room.updated</Code>, 'kind (channel|conversation), id, server (channels), last_message_id, last_message_at, author_id (every new message; see the Realtime Sockets tab)'],
            [<Code>unread.changed</Code>, "kind, id, last_read_message_id, unread (reader's own sockets only; see the Realtime Sockets tab)"],
            [<Code>key.rotated</Code>, 'conversation, key_version'],
            [<Code>device.added</Code>, 'conversation, user_id'],
            [<Code>envelope.available</Code>, 'conversation, key_version'],
            [<Code>key.committed</Code>, 'conversation, key_version (v2 — a commitment was established)'],
            [<Code>devices.updated</Code>, 'user_id, list_version, dropped, conversation (v2 — sent once per shared conversation, plus once to the user without conversation)'],
            [<Code>identity.changed</Code>, 'user_id, conversation (v2 — identity reset; same fan-out as devices.updated)'],
            [<Code>todevice.available</Code>, 'device_id (v2 — to the recipient user only; fetch if it names this device)'],
            [<Code>link.claimed</Code>, 'session_id (v2 — to the linking user only)'],
            [<Code>link.requested</Code>, 'device_id, label, expires_at (v2; own sockets; the code is never pushed; see the Realtime Sockets tab)'],
            [<><Code>device.registered</Code> / <Code>device.revoked</Code></>, 'device_id (v1; own sockets only)'],
            [<Code>backup.updated</Code>, '(no payload) (v2 — to the backup owner only)'],
            [<><Code>role.created</Code> / <Code>role.updated</Code></>, 'server, role'],
            [<Code>role.deleted</Code>, 'server, role_id'],
            [<Code>channel.override.updated</Code>, 'server, channel, override'],
            [<Code>channel.override.deleted</Code>, 'server, channel, override_id'],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          Recommended pattern: render optimistic UI from your own REST responses, reconcile/append via these
          events for other users&apos; activity. On <Code>key.rotated</Code>, <Code>device.added</Code>, or{' '}
          <Code>envelope.available</Code>, refetch envelopes for that conversation. For v2: on{' '}
          <Code>key.committed</Code> refetch <Code>{'/dms/{id}/keys/'}</Code>; on <Code>devices.updated</Code>{' '}
          or <Code>identity.changed</Code> refetch <Code>{'/keys/users/{id}/'}</Code> (an identity change means
          the pinned master key no longer matches — surface it before trusting that user again); on{' '}
          <Code>todevice.available</Code> drain <Code>/keys/to-device/</Code>.
        </p>
        <p className="text-xs text-text-muted">
          Override changes also trigger a <Code>resync</Code> to affected members so their channel list
          refreshes. Non-staff members of public servers can now connect to the WebSocket.
        </p>
        <p className="text-xs text-text-muted">
          <Code>room.updated</Code> and <Code>unread.changed</Code> replace the periodic chat/DM list poll; see the Realtime
          Sockets tab.
        </p>
      </Section>

      <Section title="End-to-End Encryption (DMs only)">
        <p className="text-sm text-text-secondary leading-relaxed">
          The server never sees DM plaintext — only device public keys, wrapped room keys, and ciphertext.
          Server channels are plaintext and need none of this. Recommended library: libsodium (
          <Code>libsodium-wrappers</Code>) or TweetNaCl.
        </p>
        <Table
          headers={['Primitive', 'Use']}
          rows={[
            ['X25519 key pair', 'Identity key, one per device'],
            ['Random 32-byte key', 'Room key, per conversation, versioned'],
            [<Code>crypto_box_seal</Code>, "Wrap the room key to a device's X25519 public key"],
            ['XChaCha20-Poly1305 secretbox', 'Encrypt messages/attachments with a fresh nonce per item, using the room key'],
          ]}
        />
        <p className="text-xs text-text-muted font-semibold mt-3">1. Register a device key</p>
        <Pre>{`POST /keys/devices/
{ "device_id": "uuid-per-device", "public_key": "base64 X25519 pub", "algorithm": "x25519", "label": "Chrome on Win" }`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>GET /keys/devices/</Code> lists your devices, <Code>{'DELETE /keys/devices/{device_id}/'}</Code>{' '}
          revokes one. An optional <Code>sign_pub</Code> (Ed25519) may be sent too; device objects now include{' '}
          <Code>sign_pub</Code> and <Code>format</Code> (2 once the device has been published in a signed
          device list).
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">2. Establish a room key for a DM</p>
        <p className="text-xs text-text-muted">
          Create the conversation, then <Code>{'GET /dms/{id}/keys/'}</Code> for every participant device (
          <Code>{'{ current_key_version, results: [device, ...] }'}</Code>), generate a random 32-byte room key
          for that version, and seal it to each device&apos;s public key:
        </p>
        <Pre>{`POST /dms/{id}/envelopes/
{
  "envelopes": [
    { "recipient_device": 3, "key_version": 1, "encrypted_key": "base64 sealed box" },
    { "recipient_device": 4, "key_version": 1, "encrypted_key": "base64 sealed box" }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          The server validates every <Code>recipient_device</Code> belongs to a participant, bumps{' '}
          <Code>current_key_version</Code> if you posted a higher version, and emits <Code>key.rotated</Code>{' '}
          and <Code>envelope.available</Code>.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">3. Obtain your room key</p>
        <Pre>{`GET /dms/{id}/envelopes/              // all versions wrapped for your devices
GET /dms/{id}/envelopes/?key_version=1`}</Pre>
        <p className="text-xs text-text-muted">
          Each result has <Code>encrypted_key</Code>, <Code>key_version</Code>, <Code>recipient_device</Code>{' '}
          (plus <Code>recipient_device_id</Code>, <Code>format</Code>, <Code>sender_device_id</Code>,{' '}
          <Code>signature</Code> — see v2 below). Open the sealed box with your device secret key and cache the room key by{' '}
          <Code>(conversation_id, key_version)</Code>.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">4-6. Send, read, attachments</p>
        <p className="text-xs text-text-muted">
          Encrypt plaintext with the current room key + a fresh nonce, post <Code>ciphertext</Code>/<Code>nonce</Code>/
          <Code>key_version</Code> to <Code>{'POST /dms/{id}/messages/'}</Code>. To read, look up the room key
          for a message&apos;s <Code>key_version</Code> (fetching envelopes if needed) and decrypt. For
          attachments: encrypt the file bytes (and optionally the filename) with the room key, upload the
          encrypted blob, include <Code>nonce</Code>/<Code>key_version</Code>/<Code>encrypted_name</Code> in the
          message, and decrypt after fetching <Code>{'GET /attachments/{id}/stream/'}</Code>.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">7. Key rotation and new devices</p>
        <p className="text-xs text-text-muted">
          Removing a participant bumps <Code>current_key_version</Code> — a remaining participant must generate
          a fresh room key and redistribute envelopes to all current devices. A new device triggers{' '}
          <Code>device.added</Code>; distribute the current room key to it. Refetch envelopes on{' '}
          <Code>key.rotated</Code>/<Code>envelope.available</Code>. Old messages stay readable since
          prior-version envelopes and cached room keys are retained.
        </p>
      </Section>

      <Section title="End-to-End Encryption v2 (DMs)">
        <p className="text-sm text-text-secondary leading-relaxed">
          v2 adds a per-user master signing key (MSK) that signs the user&apos;s device list, per-device Ed25519
          signing keys, signed messages and envelopes, key commitments, compare-and-set key rotation,
          device-to-device messages (QR/code linking, key requests), and an encrypted key backup unlocked by a
          recovery code. It sits beside v1: every v1 endpoint still works, and v1 and v2 messages can coexist
          in one conversation.
        </p>
        <p className="text-sm text-text-secondary leading-relaxed mt-2">
          The server never verifies a v2 signature — clients do, against the MSK they pinned for each user.
          What the server enforces is ordering (every version bump is a compare-and-set, answered with{' '}
          <Code>409</Code> and the current value when you lose) and ownership (you only write your own identity,
          device list and backup, and only send from your own devices). All endpoints below are staff-only,
          like DMs.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Rollout flags</p>
        <MethodPath method="GET" path="/keys/features/" />
        <Pre>{`{ "send": false, "identity": false, "linking": false, "backup": false }`}</Pre>
        <Table
          headers={['Flag', 'Env var', 'Phase']}
          rows={[
            [<Code>send</Code>, <Code>CHAT_E2E_V2_SEND</Code>, '1 — send messages as format 2'],
            [<Code>identity</Code>, <Code>CHAT_E2E_V2_IDENTITY</Code>, '2 — MSK, signed device lists, fan-out to every listed device'],
            [<Code>linking</Code>, <Code>CHAT_E2E_V2_LINKING</Code>, '3 — QR/code device linking, key requests'],
            [<Code>backup</Code>, <Code>CHAT_E2E_V2_BACKUP</Code>, '4 — recovery code backup, rotation policy'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Each flag is off unless its env var is set to a true value (anything other than{' '}
          <Code>0</Code>/<Code>false</Code>/<Code>no</Code>/empty). A phase
          is switched on only once web, Android and iOS all ship read/verify support for it. The flags are
          advisory: the server accepts v2 requests whatever they say, so clients must always be able to read
          and verify v2 data, and keep <em>sending</em> v1 until their flag is on.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Key material</p>
        <Table
          headers={['Key', 'Use']}
          rows={[
            ['MSK (per user)', <>Ed25519. Published as <Code>msk_pub</Code>; signs the device list and the backup key. Pin it per user on first sight</>],
            ['Device enc key', <>X25519 (<Code>enc_pub</Code>, stored as the device&apos;s <Code>public_key</Code>). Envelopes and to-device payloads are sealed to it</>],
            ['Device sign key', <>Ed25519 (<Code>sign_pub</Code>). Signs messages, envelopes, commitments and to-device messages</>],
            ['Room key', 'Per conversation and key_version, as in v1, plus a published commitment to it'],
            ['Backup key', <>X25519 derived from the recovery code (<Code>backup_pub</Code>, signed by the MSK). Seals the MSK and each room key in the backup</>],
          ]}
        />

        <p className="text-xs text-text-muted font-semibold mt-3">Reading a user&apos;s keys</p>
        <MethodPath method="GET" path="/keys/users/{id}/" />
        <MethodPath method="GET" path="/keys/users/?ids=12,15,16" className="mt-1" />
        <Pre>{`{
  "user_id": 15,
  "msk_pub": "base64 Ed25519 pub",
  "list_version": 4,
  "devices": [ { "device_id": "uuid-a", "enc_pub": "base64", "sign_pub": "base64" } ],
  "list_sig": "base64 MSK signature",
  "server_devices": [
    { "id": 7, "device_id": "uuid-a", "public_key": "base64", "sign_pub": "base64", "format": 2, "revoked": false }
  ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          <Code>devices</Code> + <Code>list_sig</Code> is the signed list — verify it with the pinned{' '}
          <Code>msk_pub</Code> and never accept a <Code>list_version</Code> lower than one you&apos;ve seen.{' '}
          <Code>server_devices</Code> is every device row (revoked ones included) so you can map a listed{' '}
          <Code>device_id</Code> to the row <Code>id</Code> that envelopes and to-device messages address;
          ignore rows that aren&apos;t in the signed list. A user who hasn&apos;t published an identity comes
          back with empty <Code>msk_pub</Code>, <Code>list_version: 0</Code> and <Code>devices: []</Code> (not
          404). The batch form takes up to 200 comma-separated ids and returns{' '}
          <Code>{'{ results: [...] }'}</Code> in request order. Your own record also includes{' '}
          <Code>backup_pub</Code> and <Code>backup_sig</Code>.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Publishing an identity</p>
        <MethodPath method="PUT" path="/keys/identity/" />
        <Pre>{`{ "msk_pub": "base64 Ed25519 pub", "reset": false }
// optional header on reset:  X-Device-Id: uuid-of-this-device`}</Pre>
        <Table
          headers={['Case', 'Result']}
          rows={[
            ['No identity yet', '200 — stored; returns your keys record (list empty until you PUT a device list)'],
            ['Same msk_pub again', '200 — no-op, returns the record'],
            ['Different msk_pub, no reset', <>409 &quot;An identity is already set. Pass reset: true to replace it.&quot; with the current <Code>msk_pub</Code></>],
            ['reset: true', <>200 — replaces the MSK; clears the signed list, <Code>list_sig</Code> and the backup (<Code>backup_pub</Code>/<Code>backup_sig</Code>/<Code>sealed_msk</Code> and every backup entry); revokes every device from the old list except the one named by <Code>X-Device-Id</Code>; broadcasts <Code>identity.changed</Code></>],
          ]}
        />
        <p className="text-xs text-text-muted">
          <Code>list_version</Code> is not reset — it keeps counting so no client ever accepts an older list
          again. After a reset, publish <Code>current + 1</Code> signed by the new MSK.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Publishing the signed device list</p>
        <MethodPath method="PUT" path="/keys/devices/list/" />
        <Pre>{`X-Device-Id: uuid-a   (required when this list claims a link session; the publishing device)
{
  "list_version": 5,
  "list_sig": "base64 MSK signature over the list",
  "devices": [
    { "device_id": "uuid-a", "enc_pub": "base64 X25519", "sign_pub": "base64 Ed25519" },
    { "device_id": "uuid-b", "enc_pub": "base64 X25519", "sign_pub": "base64 Ed25519" }
  ]
}`}</Pre>
        <Table
          headers={['Rule', 'Server behaviour']}
          rows={[
            ['Shape', '1–50 devices, each with non-empty device_id (≤64), enc_pub and sign_pub, no duplicate device_ids → otherwise 400'],
            ['Identity first', <>409 &quot;Publish an identity before a device list.&quot; (with <Code>list_version</Code>) if no MSK is set</>],
            ['Compare-and-set', <><Code>list_version</Code> must be exactly current + 1, else 409 &quot;Stale device list version.&quot; with the current <Code>list_version</Code>. Two devices publishing at once can&apos;t both win — refetch, merge, re-sign, retry</>],
            ['Device rows', <>Each listed device is created or updated (<Code>public_key</Code> = enc_pub, <Code>sign_pub</Code>, <Code>format: 2</Code>, un-revoked). A new row takes its label from a pending link session for that device_id</>],
            ['Dropped devices', 'Devices in the previous list but not this one are revoked'],
            ['Link sessions', <>Unexpired, unclaimed link sessions whose device_id is in the list (other than the publishing device&apos;s own) are claimed by the device named in <Code>X-Device-Id</Code> → <Code>link.claimed</Code>. Missing header when a session would be claimed → 400</>],
          ]}
        />
        <p className="text-xs text-text-muted">
          Returns your keys record and broadcasts <Code>devices.updated</Code>{' '}
          (<Code>{'{ user_id, list_version, dropped }'}</Code>) to every conversation you&apos;re in and to you.
          When <Code>dropped</Code> is true, conversations containing you should rotate their room key.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Conversation keys: commitment and rotation</p>
        <MethodPath method="GET" path="/dms/{id}/keys/?key_version={n}" />
        <Pre>{`{
  "current_key_version": 3,
  "results": [ device, ... ],
  "key_version": 3,
  "commitment": {
    "conversation": 20, "key_version": 3, "key_commitment": "base64",
    "creator_user": 12, "creator_device": "uuid-a", "commit_sig": "base64", "created_at": "..."
  },
  "message_count": 41,
  "members": [ { "user_id": 12, "list_version": 5 }, { "user_id": 15, "list_version": 2 } ]
}`}</Pre>
        <p className="text-xs text-text-muted">
          The v1 fields are unchanged. <Code>key_version</Code> defaults to the current version; pass it to
          check an older envelope. <Code>commitment</Code> is <Code>null</Code> until that version is
          established. <Code>message_count</Code> (messages sent under that version) feeds the client&apos;s
          rotation policy. <Code>members[].list_version</Code> tells you whose signed list is newer than your
          cached one.
        </p>
        <MethodPath method="POST" path="/dms/{id}/keys/establish/" className="mt-3" />
        <Pre>{`{ "key_version": 3, "key_commitment": "base64", "creator_device": "uuid-a", "commit_sig": "base64" }`}</Pre>
        <Table
          headers={['Status', 'Meaning']}
          rows={[
            ['201', <>Commitment stored and returned; broadcasts <Code>key.committed</Code></>],
            ['400', 'A field is missing, or creator_device is not one of your non-revoked devices'],
            ['404', 'Not a participant'],
            ['409', <>&quot;This key version is already established.&quot; — first write wins; the body carries the winning <Code>commitment</Code>. Discard your key and adopt that version&apos;s key from its envelopes</>],
            ['409', <>&quot;Only the current key version can be established.&quot; with <Code>current_key_version</Code></>],
          ]}
        />
        <MethodPath method="POST" path="/dms/{id}/keys/rotate/" className="mt-3" />
        <Pre>{`{ "expected_version": 3 }   ->   200 { "current_key_version": 4 }`}</Pre>
        <p className="text-xs text-text-muted">
          Compare-and-set bump of <Code>current_key_version</Code>; broadcasts <Code>key.rotated</Code>. If
          someone rotated first → 409 &quot;The key version has already moved on.&quot; with{' '}
          <Code>current_key_version</Code> — don&apos;t rotate again, just use theirs. The winner then
          establishes the new version and posts v2 envelopes for it.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">v2 envelopes</p>
        <Pre>{`POST /dms/{id}/envelopes/
{
  "envelopes": [
    { "format": 2, "recipient_device": 7, "key_version": 3, "encrypted_key": "base64 sealed box",
      "sender_device": "uuid-a", "signature": "base64" }
  ]
}`}</Pre>
        <Table
          headers={['Rule', 'Server behaviour']}
          rows={[
            ['Committed only', 'Skipped unless that key_version has a commitment and is ≤ current_key_version'],
            ['Sender', 'Skipped unless sender_device is one of your non-revoked device_ids and signature is non-empty'],
            ['No version bump', 'v2 envelopes never move current_key_version — rotation is its own compare-and-set'],
            ['First write wins', 'If a format 2 envelope already exists for (conversation, key_version, recipient), it is kept and returned as-is, so a later member can\'t overwrite a good envelope with one the recipient would reject'],
            ['v1 vs v2', 'A v2 envelope replaces an existing v1 one; a v1 post never overwrites a v2 envelope'],
          ]}
        />
        <p className="text-xs text-text-muted">
          Invalid items are skipped silently; 400 only if none survive. v1 and v2 items can share one request.
          Envelope objects now carry <Code>recipient_device_id</Code> and <Code>sender_device_id</Code> (the
          device_id strings the signature covers) plus <Code>format</Code> and <Code>signature</Code>;{' '}
          <Code>sender_device_id</Code> is <Code>null</Code> on v1 envelopes.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">To-device messages</p>
        <p className="text-xs text-text-muted">
          A signed mailbox between devices, used for linking bundles and key requests/shares. Both{' '}
          <Code>GET</Code> and <Code>POST</Code> need an <Code>X-Device-Id</Code> header naming one of your
          non-revoked devices (the recipient on GET, the sender on POST), else 400.
        </p>
        <Pre>{`POST /keys/to-device/
X-Device-Id: uuid-a
{
  "messages": [
    { "recipient_device": 9, "type": "key_request", "payload": "base64 sealed...", "signature": "base64" }
  ]
}
-> 201 { "sent": 1 }`}</Pre>
        <Table
          headers={['Rule', 'Server behaviour']}
          rows={[
            [<Code>type</Code>, <><Code>link_bundle</Code>, <Code>key_request</Code>, <Code>key_share</Code> or <Code>key_request_cancel</Code></>],
            ['Batch', '1–60 messages; payload a non-empty string ≤ 1,000,000 chars (a 512 KB chunk, sealed and base64\'d); signature required → otherwise 400'],
            ['Recipients', <>Row <Code>id</Code>s of your own non-revoked devices — linking and key requests never cross accounts. Any other → 403 &quot;Unknown recipient device.&quot; and nothing is sent</>],
            ['Rate', '60 messages per sender device per minute → 429 "Too many to-device messages; slow down."'],
            ['Notify', <><Code>todevice.available</Code> (<Code>{'{ device_id }'}</Code>) to each recipient device&apos;s owner</>],
          ]}
        />
        <MethodPath method="GET" path="/keys/to-device/" className="mt-3" />
        <Pre>{`{ "results": [
  { "id": 88, "type": "key_request", "sender_device": "uuid-a", "sender_user": 12,
    "payload": "base64...", "signature": "base64", "created_at": "..." }
] }`}</Pre>
        <p className="text-xs text-text-muted">
          Up to 100, oldest first. Messages stay until acknowledged, or expire after 14 days.{' '}
          <Code>sender_device</Code> is the device_id string — verify <Code>signature</Code> with that
          device&apos;s <Code>sign_pub</Code> from the sender&apos;s signed list.
        </p>
        <MethodPath method="POST" path="/keys/to-device/ack/" className="mt-3" />
        <Pre>{`{ "ids": [88, 89] }   ->   200 { "deleted": 2 }`}</Pre>
        <p className="text-xs text-text-muted">
          Up to 500 ids; only messages addressed to one of your devices are deleted. No{' '}
          <Code>X-Device-Id</Code> needed. Keep fetching until a page comes back empty.
        </p>

        <p className="text-xs text-text-muted font-semibold mt-3">Linking a new device</p>
        <MethodPath method="POST" path="/keys/link-sessions/" />
        <Pre>{`{ "device_id": "uuid-new", "enc_pub": "base64", "sign_pub": "base64", "label": "Pixel 9" }
-> 201 { "session_id": "7K3QM9XA", "expires_at": "..." }`}</Pre>
        <MethodPath method="GET" path="/keys/link-sessions/{code}/" className="mt-2" />
        <Pre>{`{ "session_id": "7K3QM9XA", "device_id": "uuid-new", "enc_pub": "base64", "sign_pub": "base64",
  "label": "Pixel 9", "expires_at": "...", "claimed": false, "claimed_by": null }
// once claimed: "claimed": true, "claimed_by": { "device_id": "uuid-a", "sign_pub": "base64" }`}</Pre>
        <ol className="text-xs text-text-muted list-decimal pl-5 space-y-1">
          <li>The new device, signed in to the same account, creates a session and shows the 8-character code (Crockford base32) as a QR code or text. Sessions last 10 minutes; a 503 means no free code could be allocated.</li>
          <li>An existing device looks the code up. Lookup uppercases it, strips dashes and spaces, and maps I/L → 1 and O → 0, so a typed code survives. Only your own unexpired sessions are visible; anything else → 404 &quot;Link code not found or expired.&quot;</li>
          <li>The existing device adds the new one to its signed list and <Code>PUT</Code>s <Code>/keys/devices/list/</Code> with its own <Code>X-Device-Id</Code>. That claims the session in its name and sends <Code>link.claimed</Code> (<Code>{'{ session_id }'}</Code>) to the account&apos;s sockets.</li>
          <li>It then sends the new device a <Code>link_bundle</Code> — the MSK secret, <Code>backup_pub</Code> and every room key it holds, sealed to the new device and split across several to-device messages when large — which the new device drains from <Code>/keys/to-device/</Code>. The new device accepts a bundle only while it doesn&apos;t yet hold the MSK, and only from the session&apos;s <Code>claimed_by.device_id</Code>.</li>
        </ol>

        <p className="text-xs text-text-muted font-semibold mt-3">Key backup</p>
        <Table
          headers={['Method', 'Path', 'Description']}
          rows={[
            ['GET', '/keys/backup/', '{ backup_pub, backup_sig, sealed_msk }, or 404 "No backup."'],
            ['PUT', '/keys/backup/', 'Set up or replace the backup (below); broadcasts backup.updated to you'],
            ['GET', '/keys/backup/entries/?after={id}', '{ results: [{ id, conversation, key_version, sealed }], next } — 500 per page; next is the last id when the page is full, else null'],
            ['POST', '/keys/backup/entries/', '{ backup_pub?, entries: [...] } — add room keys, ≤ 500 per call → 201 { accepted }'],
          ]}
        />
        <Pre>{`PUT /keys/backup/
{
  "backup_pub": "base64 X25519 pub",
  "backup_sig": "base64 MSK signature",
  "sealed_msk": "base64",
  "expected_backup_pub": "base64 (only when replacing)",
  "entries": [ { "conversation": 20, "key_version": 3, "sealed": "base64 (≤ 1024 chars)" } ]
}
-> 200 { "backup_pub": "...", "backup_sig": "..." }`}</Pre>
        <Table
          headers={['Case', 'Result']}
          rows={[
            ['No identity', '409 "Publish an identity before a backup."'],
            ['First setup, or same backup_pub', <>Stores <Code>backup_pub</Code>/<Code>backup_sig</Code>/<Code>sealed_msk</Code>; any <Code>entries</Code> are added</>],
            ['Different backup_pub (new recovery code)', <>Compare-and-set: <Code>expected_backup_pub</Code> must equal the current key, else 409 &quot;The backup key has changed since you read it.&quot; with <Code>backup_pub</Code>. <Code>entries</Code> must be sent (every entry re-sealed to the new key, any size) else 409 &quot;Replacing the backup key requires every entry re-sealed to it.&quot; Old entries are deleted and the new ones land atomically with the key swap</>],
          ]}
        />
        <p className="text-xs text-text-muted">
          Entries for conversations you&apos;re not in are silently dropped, and each{' '}
          <Code>(conversation, key_version)</Code> is first-write-wins — a duplicate is ignored rather than
          overwriting the stored one. On <Code>POST /keys/backup/entries/</Code>, pass the{' '}
          <Code>backup_pub</Code> you sealed to: if it has since been replaced → 409 &quot;The backup key has
          changed.&quot; with the current <Code>backup_pub</Code> (entries sealed to the old key would be
          unreadable with the new code). No backup yet → 409 &quot;No backup is set up.&quot;{' '}
          <Code>accepted</Code> counts entries kept after the membership filter, including ones ignored as
          duplicates. An identity reset wipes the backup.
        </p>
      </Section>

      <Section title="Deployment Notes">
        <p className="text-sm text-text-secondary">
          The channel layer uses Redis (<Code>channels_redis</Code>) at{' '}
          <Code>redis://localhost:6379/2</Code> by default; override with <Code>CHANNEL_REDIS_URL</Code>. Set{' '}
          <Code>USE_INMEMORY_CHANNEL_LAYER=1</Code> to force the in-memory layer (single process only) — it
          also falls back automatically if <Code>channels_redis</Code> isn&apos;t installed.
        </p>
        <p className="text-xs text-text-muted mt-2">
          Run <Code>pip install -r requirements.txt</Code> and <Code>python manage.py migrate</Code> after
          deploying, and serve via the ASGI app so WebSockets work.
        </p>
        <Table
          headers={['Migration', 'What it does']}
          rows={[
            [<Code>chat.0002_server_roles_and_public</Code>, <>Adds <Code>is_public</Code>, <Code>ServerRole</Code>, <Code>ChannelPermissionOverride</Code>, member <Code>roles</Code> M2M</>],
            [<Code>chat.0003_backfill_default_roles</Code>, <>Creates <Code>@everyone</Code> + <Code>Admin</Code> roles for existing servers and assigns <Code>Admin</Code> to existing owners/admins</>],
            [<Code>chat.0005_e2e_v2</Code>, <>E2E v2: device <Code>sign_pub</Code>/<Code>format</Code>, envelope <Code>format</Code>/<Code>sender_device</Code>/<Code>signature</Code>, message v2 fields (unique <Code>client_id</Code> per conversation), and the <Code>UserKeys</Code>, <Code>KeyCommitment</Code>, <Code>ToDeviceMessage</Code>, <Code>LinkSession</Code>, <Code>BackupEntry</Code> tables</>],
          ]}
        />
        <p className="text-xs text-text-muted mt-2">
          E2E v2 phases are switched on with <Code>CHAT_E2E_V2_SEND</Code>, <Code>CHAT_E2E_V2_IDENTITY</Code>,{' '}
          <Code>CHAT_E2E_V2_LINKING</Code> and <Code>CHAT_E2E_V2_BACKUP</Code> (all off by default) — see{' '}
          <Code>GET /keys/features/</Code>.
        </p>
      </Section>
    </div>
  )
}

function CdnTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title={"What is the distributed CDN?"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Reference for the <Code>{"cdn"}</Code> app (<Code>{"cdn/"}</Code> in the backend). Verified against the server code, not just the client implementation. Sections marked <strong className="text-text-primary">(node-side)</strong> describe a convention the server relays but does not enforce.</p>
        </div>
      </Section>

      <Section title={"What is the distributed CDN?"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">A peer-to-peer delivery layer for library files. Volunteer-run nodes host copies of the compilation and serve them straight to the browser over WebRTC, so file bytes never pass through the main API server. The API does three things: resolve a path to a ranked list of nodes, hand out signed download tokens, and relay WebRTC signaling (about 2 KB per download). Everything else is the node operator&apos;s bandwidth.</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>REST base path: <Code>{"/juicewrld/cdn/"}</Code></li>
            <li>Signaling: <Code>{"/juicewrld/ws/cdn/signal/"}</Code> (also answers on <Code>{"/ws/cdn/signal/"}</Code>). Served by the Daphne process (port 8001), not the Waitress API.</li>
          </ul>
          <Pre>{`Browser                    API Server                  CDN Node
   |                           |                           |
   | 1. GET /cdn/resolve/?filepath=...                      |
   | ------------------------> |                           |
   | <--- ranked nodes + signed tokens ---                  |
   |                           |                           |
   | 2. WS /ws/cdn/signal/?role=client&token=TOKEN          |
   | ------------------------> |  ---- session ----------> |
   | <--- { type: "ready", session_id, ice_servers } ---    |
   |                           |                           |
   | 3. RTCPeerConnection + DataChannel("file"), SDP offer  |
   | --- offer --------------> | --- relayed ------------> |
   | <-- answer -------------- | <-- answer -------------- |
   |                           |                           |
   | 4. P2P established (STUN hole-punched, encrypted)      |
   | <=====================================================>|
   |                           |                           |
   | 5. { t:"meta" } -> binary chunks -> { t:"done" }       |
   | <=====================================================>|
   |                           |                           |
   | 6. Verify BLAKE2b, assemble Blob                       |
   |    mismatch -> POST /cdn/report-violation/             |
   |    failure  -> next node -> GET /files/download/       |`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Fallback target:</strong> <Code>{"GET /juicewrld/files/download/"}</Code> (served by the media process on port 8002). <Code>{"/cdn/resolve/"}</Code> always includes this URL as <Code>{"direct_url"}</Code>, and sets <Code>{"direct: true"}</Code> when no node is worth trying. The server never redirects for you.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Rollout status (time-sensitive, not derivable from code):</strong> no public nodes had registered and the master manifest had not been generated as of the last check, so <Code>{"/cdn/resolve/"}</Code> returned an empty <Code>{"nodes"}</Code> array. Wiring a client up is safe, since the fallback is the download you already do.</p>
        </div>
      </Section>

      <Section title={"Authentication at a glance"} defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={["Caller", "Credential", "Endpoints"]}
            rows={[
              ["Anyone", "none", <><Code>{"server-key"}</Code>, <Code>{"ice-config"}</Code>, <Code>{"master-hashes*"}</Code>, <Code>{"nodes/"}</Code></>],
              ["Logged-in user", <><Code>{"Authorization: Token <user token>"}</Code> (required)</>, <><Code>{"nodes/register/"}</Code></>],
              ["Anyone, optionally a user", <><Code>{"Authorization: Token <user token>"}</Code> (optional)</>, <><Code>{"resolve"}</Code>, <Code>{"report-violation"}</Code>, <Code>{"log-download"}</Code></>],
              ["Administrator", <><Code>{"Authorization: Token <user token>"}</Code> for a superuser or a profile with <Code>{"is_administrator"}</Code></>, <><Code>{"admin/*"}</Code></>],
              ["Node", <><Code>{"X-CDN-Key: <api_key>"}</Code> or <Code>{"Authorization: Node <api_key>"}</Code></>, <><Code>{"nodes/heartbeat"}</Code>, <Code>{"nodes/me"}</Code>, <Code>{"nodes/speed-test"}</Code>, <Code>{"nodes/file-list"}</Code>, <Code>{"nodes/file-list/delta"}</Code>, <Code>{"nodes/challenge"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"resolve"}</Code>, <Code>{"report-violation"}</Code> and <Code>{"log-download"}</Code> use the default DRF token auth, so a malformed or stale <Code>{"Authorization: Token"}</Code> header returns <Code>{"401"}</Code> even though the endpoint is otherwise public. Omit the header when you have no valid token.</p>
        </div>
      </Section>

      <Section title={"Endpoint overview"} defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={["Method", "Path", "Auth", "Description"]}
            rows={[
              ["GET", <><Code>{"/cdn/resolve/"}</Code></>, "optional", "Ranked nodes + signed tokens for a file"],
              ["GET", <><Code>{"/cdn/ice-config/"}</Code></>, "none (node key optional)", "STUN list; adds TURN credentials for a valid node key"],
              ["GET", <><Code>{"/cdn/server-key/"}</Code></>, "none", "Server RSA public key (PEM)"],
              ["GET", <><Code>{"/cdn/nodes/"}</Code></>, "none", "List online, approved, public nodes"],
              ["POST", <><Code>{"/cdn/report-violation/"}</Code></>, "optional", "Report a node that served a wrong hash"],
              ["POST", <><Code>{"/cdn/log-download/"}</Code></>, "optional", "Log a completed CDN download"],
              ["GET", <><Code>{"/cdn/master-hashes/"}</Code></>, "none", "Paginated master hash list"],
              ["GET", <><Code>{"/cdn/master-hashes/since/{timestamp}/"}</Code></>, "none", "Entries changed after an ISO timestamp (max 5000)"],
              ["GET", <><Code>{"/cdn/master-hashes/file/"}</Code></>, "none", "Hash entry for one file"],
              ["GET", <><Code>{"/cdn/master-hashes/signature/"}</Code></>, "none", "Manifest version, hash and RSA signature"],
              ["POST", <><Code>{"/cdn/nodes/register/"}</Code></>, "user", "Register a node, returns its API key once"],
              ["POST", <><Code>{"/cdn/nodes/heartbeat/"}</Code></>, "node", "Report status, receive directives"],
              ["GET/PATCH", <><Code>{"/cdn/nodes/me/"}</Code></>, "node", "Read or edit the node's own record"],
              ["POST", <><Code>{"/cdn/nodes/speed-test/"}</Code></>, "node", "Report measured speeds"],
              ["POST", <><Code>{"/cdn/nodes/file-list/"}</Code></>, "node", "Replace the node's full file list"],
              ["POST", <><Code>{"/cdn/nodes/file-list/delta/"}</Code></>, "node", "Apply an incremental file-list change"],
              ["GET/POST", <><Code>{"/cdn/nodes/challenge/"}</Code></>, "node", "Get a nonce, then return it signed to prove key ownership"],
              ["GET", <><Code>{"/cdn/admin/nodes/"}</Code></>, "admin", "Every registered node"],
              ["PATCH", <><Code>{"/cdn/admin/nodes/{node_id}/"}</Code></>, "admin", "Approve, disable or reset a node"],
              ["DELETE", <><Code>{"/cdn/admin/nodes/{node_id}/"}</Code></>, "admin", "Permanently delete a node"],
              ["GET", <><Code>{"/accounts/nodes/"}</Code></>, "user", "List the nodes you own"],
              ["POST", <><Code>{"/accounts/nodes/claim/"}</Code></>, "user", "Link an existing node to your account by API key"],
              ["GET/PATCH", <><Code>{"/accounts/nodes/{node_id}/"}</Code></>, "user (owner)", "Read or edit a node you own"],
              ["DELETE", <><Code>{"/accounts/nodes/{node_id}/"}</Code></>, "user (owner)", "Delete (or unlink) a node you own"],
              ["POST", <><Code>{"/accounts/nodes/{node_id}/regenerate-key/"}</Code></>, "user (owner)", "Issue a new API key (shown once)"],
              ["GET", <><Code>{"/cdn/admin/stats/"}</Code></>, "admin", "CDN-wide stats"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">All request bodies are JSON (the API only accepts the JSON parser).</p>
        </div>
      </Section>

      <Section title={"Resolve a file (GET /cdn/resolve/)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Returns up to five nodes hosting the file, best first, each with its own signed token.</p>
          <Table
            headers={["Param", "Required", "Description"]}
            rows={[
              [<><Code>{"filepath"}</Code></>, "yes", <>Library-relative path. Backslashes are converted to <Code>{"/"}</Code> and leading/trailing slashes are stripped. Missing -&gt; 400 <Code>{"{ \"error\": \"filepath required\" }"}</Code></>],
            ]}
          />
          <Pre>{`{
  "filepath": "Compilation/1. Released Discography/…/Lucid Dreams.mp3",
  "expected_hash": "a1b2c3d4e5f6…",
  "size": 8432100,
  "is_donor": false,
  "client_country": "DE",
  "transport": "webrtc",
  "node_count": 3,
  "nodes": [
    {
      "node_id": "550e8400-e29b-41d4-a716-446655440000",
      "name": "FastNode-EU",
      "region": "eu-west",
      "upload_speed_mbps": 250.0,
      "score": 12.4501,
      "token": "eyJub2RlX2lkIjoi….c2lnbmF0dXJl",
      "transport": "webrtc"
    }
  ],
  "direct": false,
  "direct_url": "/juicewrld/files/download/?path=Compilation%2F1.%20Released%20Discography%2F…%2FLucid%20Dreams.mp3"
}`}</Pre>
          <Table
            headers={["Field", "Type", "Meaning"]}
            rows={[
              [<><Code>{"expected_hash"}</Code></>, "string", "BLAKE2b-256 hex from the master list. Empty string if the file has no master entry"],
              [<><Code>{"size"}</Code></>, "number", "Bytes from the master list, 0 if unknown"],
              [<><Code>{"is_donor"}</Code></>, "boolean", <>Whether the requester&apos;s profile has <Code>{"is_donor"}</Code></>],
              [<><Code>{"client_country"}</Code></>, "string", <>ISO country from Cloudflare&apos;s <Code>{"CF-IPCountry"}</Code> header. Empty when unknown (no header, <Code>{"XX"}</Code>, Tor)</>],
              [<><Code>{"node_count"}</Code></>, "number", <>Length of <Code>{"nodes"}</Code></>],
              [<><Code>{"direct"}</Code></>, "boolean", <><Code>{"true"}</Code> when <Code>{"nodes"}</Code> is empty or no node&apos;s base score (before the donor and region boosts) reaches 5.0. Skip the CDN and use <Code>{"direct_url"}</Code></>],
              [<><Code>{"direct_url"}</Code></>, "string", <>Origin download URL for this file (<Code>{"/juicewrld/files/download/?path=…"}</Code>), always present. Includes <Code>{"&channel=<slug>"}</Code> when the master entry has a channel</>],
              [<><Code>{"nodes[].score"}</Code></>, "number", "Ranking score, higher is better, already sorted"],
              [<><Code>{"nodes[].token"}</Code></>, "string", "Signed token for this node + filepath, valid 5 minutes"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Which nodes qualify.</strong> A node is returned only if all of these hold:</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><Code>{"is_active"}</Code>, <Code>{"is_approved"}</Code> and <Code>{"is_public"}</Code> are true.</li>
            <li><Code>{"status"}</Code> is <Code>{"online"}</Code> and its last heartbeat is within 300 seconds.</li>
            <li>Its reported file list contains the path <strong className="text-text-primary">with a hash equal to the master hash</strong>. A node holding a stale or different copy is excluded. If the file has no master entry, the hash check is skipped and any node listing the path qualifies (and <Code>{"expected_hash"}</Code> is empty, so the client cannot verify).</li>
          </ul>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Ranking.</strong> <Code>{"score = max(upload_speed_mbps, 0.1) * 1/(1 + total_requests * 1e-7) * max(trust_score, 1) * 0.01"}</Code>. So faster, less-loaded, more-trusted nodes come first. Donors get <Code>{"score * 1.5"}</Code>, but the multiplier is applied to every candidate equally, so it changes the reported <Code>{"score"}</Code> values and <strong className="text-text-primary">not the order</strong>. Do not promise donors better nodes.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Region.</strong> The score is then multiplied by <strong className="text-text-primary">1.5</strong> if the node is in the client&apos;s country, or <strong className="text-text-primary">1.2</strong> if it&apos;s on the same continent. The client&apos;s country comes from the <Code>{"CF-IPCountry"}</Code> header, so this only works when traffic goes through Cloudflare. Without the header, no boost applies. The node&apos;s free-text <Code>{"region"}</Code> is parsed best-effort: ISO country codes (<Code>{"US"}</Code>, <Code>{"de"}</Code>, <Code>{"uk"}</Code> -&gt; GB), cloud-style prefixes (<Code>{"us-east"}</Code> -&gt; US, <Code>{"eu-west-1"}</Code> -&gt; Europe) and continent names or codes (<Code>{"Europe"}</Code>, <Code>{"EU"}</Code>, <Code>{"North America"}</Code>). <Code>{"NA"}</Code>, <Code>{"AS"}</Code> and <Code>{"SA"}</Code> are read as continents, not Namibia, American Samoa or Saudi Arabia. Anything else, like a city name, gets no boost.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Direct hint.</strong> <Code>{"direct"}</Code> is <Code>{"true"}</Code> when there are no candidates or the top score (after the region boost) is below <strong className="text-text-primary">5.0</strong>. At the default trust of 100, that&apos;s a node reporting under about 5 Mbps. <Code>{"nodes"}</Code> is still returned, so a client can ignore the hint.</p>
        </div>
      </Section>

      <Section title={"Download tokens"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Format: <Code>{"base64url(payload_json).base64url(signature)"}</Code>. The signature is RSA-PSS (SHA-256, max salt length) by the server key over the encoded payload string. Payload:</p>
          <Pre>{`{ "node_id": "550e8400-…", "filepath": "path/to/file.mp3", "exp": 1790000000, "donor": false, "req": "42" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"req"}</Code> is the requesting user&apos;s numeric id, or <Code>{"\"\""}</Code> for anonymous. Verify with the key from <Code>{"/cdn/server-key/"}</Code>.</p>
          <p className="text-sm text-text-secondary leading-relaxed">The signaling server checks signature and expiry <strong className="text-text-primary">once, at connect</strong>. Tokens are <strong className="text-text-primary">not</strong> single-use: the server keeps no record of use, so the same token can open several sessions until it expires. If a download fails, use the next node&apos;s token from the same resolution or call <Code>{"/cdn/resolve/"}</Code> again.</p>
        </div>
      </Section>

      <Section title={"ICE configuration (GET /cdn/ice-config/)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">The STUN part comes from the <Code>{"CDN_ICE_SERVERS"}</Code> env var (JSON array) and defaults to two Google STUN servers. When a TURN relay is configured (<Code>{"CDN_TURN_URLS"}</Code> and <Code>{"CDN_TURN_SECRET"}</Code> both set), one TURN entry with short-lived credentials is added after the STUN entries, depending on who is asking:</p>
          <Table
            headers={["Where", "Who", "TURN included?", "Credential TTL"]}
            rows={[
              [<><Code>{"ready"}</Code> message</>, "Listener that connected with a valid download token", <>Yes, fresh per session (label <Code>{"listener-<session_id>"}</Code>)</>, <><Code>{"CDN_TURN_TTL_LISTENER"}</Code>, default 3600 s</>],
              [<><Code>{"GET /cdn/ice-config/"}</Code> with <Code>{"X-CDN-Key"}</Code> (or <Code>{"Authorization: Node …"}</Code>)</>, "Active, approved node", <>Yes (label <Code>{"node-<node_id>"}</Code>), sent with <Code>{"Cache-Control: no-store"}</Code></>, <><Code>{"CDN_TURN_TTL_NODE"}</Code>, default 86400 s</>],
              [<><Code>{"GET /cdn/ice-config/"}</Code> anonymous, or with an unknown/inactive/unapproved key</>, "Anyone", "No, STUN only", "n/a"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">The endpoint stays public: a bad key never returns <Code>{"401"}</Code>, just the STUN-only list. With the TURN settings unset every caller gets the STUN list, exactly as before.</p>
          <p className="text-sm text-text-secondary leading-relaxed">Anonymous response:</p>
          <Pre>{`{ "ice_servers": [ { "urls": "stun:stun.l.google.com:19302" }, { "urls": "stun:stun1.l.google.com:19302" } ] }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">With TURN (node or listener):</p>
          <Pre>{`{ "ice_servers": [
  { "urls": "stun:stun.l.google.com:19302" },
  { "urls": "stun:stun1.l.google.com:19302" },
  { "urls": [ "turn:turn.example.com:3478?transport=udp",
              "turn:turn.example.com:3478?transport=tcp",
              "turns:turn.example.com:5349?transport=tcp" ],
    "username": "1790000000:node-550e8400-…",
    "credential": "base64-hmac" }
] }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Credentials</strong> follow coturn&apos;s <Code>{"use-auth-secret"}</Code> scheme (the &quot;TURN REST API&quot;): <Code>{"username"}</Code> is <Code>{"\"<unix expiry>:<label>\""}</Code> and <Code>{"credential"}</Code> is <Code>{"base64(HMAC-SHA1(CDN_TURN_SECRET, username))"}</Code>. coturn must run with <Code>{"use-auth-secret"}</Code> and <Code>{"static-auth-secret"}</Code> set to the same value as <Code>{"CDN_TURN_SECRET"}</Code>. It rejects credentials once the expiry has passed, so there is no fixed password to leak. Nodes re-fetch <Code>{"ice-config"}</Code> on every signaling connect and every 6 hours while connected, so the 24 h node TTL leaves plenty of margin.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">URL order matters.</strong> The node&apos;s ICE library (aioice) uses only the first TURN URL, so list <Code>{"turn:…?transport=udp"}</Code> first in <Code>{"CDN_TURN_URLS"}</Code>.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Why TURN.</strong> With STUN only, a listener behind carrier-grade or symmetric NAT (common on ISPs, nearly universal on mobile) can never reach a node: its public port changes per destination, so the node&apos;s connectivity checks never arrive. Listeners that can connect directly still do; only the hard cases use relay bandwidth.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Running the relay (coturn)</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>Put it on a host with a public IP. TURN is raw UDP/TCP and <strong className="text-text-primary">cannot go through Cloudflare&apos;s proxy</strong>, so its DNS record must be DNS-only (grey cloud). That exposes the host&apos;s IP, so use a small separate VPS rather than the API origin.</li>
            <li>Open <Code>{"3478"}</Code> UDP+TCP (TURN), <Code>{"5349"}</Code> TCP (TURN over TLS, for networks that block UDP), and the UDP relay range (<Code>{"min-port"}</Code>–<Code>{"max-port"}</Code>).</li>
            <li><Code>{"turnserver.conf"}</Code> essentials:</li>
          </ul>
          <Pre>{`listening-port=3478
tls-listening-port=5349
realm=juicewrldapi.com
use-auth-secret
static-auth-secret=<same value as CDN_TURN_SECRET>
external-ip=<public IP>            # if the host is behind NAT
min-port=49152
max-port=65535
fingerprint
no-multicast-peers
# Stop the relay reaching private/internal addresses (SSRF):
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
# Bandwidth guards:
user-quota=12
total-quota=1200
max-bps=0
cert=/path/fullchain.pem
pkey=/path/privkey.pem`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Checking the relay.</strong> In a browser console, with credentials from an authenticated <Code>{"ice-config"}</Code> call:</p>
          <Pre>{`const pc = new RTCPeerConnection({iceServers:[{urls:'turn:turn.example.com:3478?transport=udp', username:'<u>', credential:'<c>'}]});
pc.createDataChannel('x'); pc.onicecandidate = e => console.log(e.candidate ? e.candidate.candidate : 'DONE');
await pc.setLocalDescription(await pc.createOffer());`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">A line containing <Code>{"typ relay"}</Code> means it works. If there isn&apos;t one, the credentials are bad, a port is blocked, or <Code>{"external-ip"}</Code> is wrong.</p>
        </div>
      </Section>

      <Section title={"WebRTC signaling (WS /ws/cdn/signal/)"} defaultOpen={false}>
        <div className="space-y-3">
          <Pre>{`wss://juicewrldapi.com/juicewrld/ws/cdn/signal/?role=client&token=TOKEN`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">One socket per node attempt. The socket only carries the handshake.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Close codes</strong></p>
          <Table
            headers={["Code", "Sent to", "Meaning"]}
            rows={[
              [<><Code>{"4000"}</Code></>, "any", <><Code>{"role"}</Code> is not <Code>{"client"}</Code> or <Code>{"node"}</Code></>],
              [<><Code>{"4001"}</Code></>, "node", "Bad API key, or node not approved/active"],
              [<><Code>{"4003"}</Code></>, "client", "Invalid, tampered or expired token"],
              [<><Code>{"4004"}</Code></>, "client", <>Target node has no live signaling connection. Preceded by <Code>{"{ \"type\": \"error\", \"reason\": \"node_offline\" }"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Server -&gt; client</strong></p>
          <Table
            headers={["Type", "Fields", "Notes"]}
            rows={[
              [<><Code>{"ready"}</Code></>, <><Code>{"session_id"}</Code>, <Code>{"ice_servers"}</Code></>, "Sent right after the node was notified. Build the peer connection and send your offer"],
              [<><Code>{"answer"}</Code></>, <><Code>{"session_id"}</Code>, <Code>{"sdp"}</Code></>, "Relayed from the node"],
              [<><Code>{"ice"}</Code></>, <><Code>{"session_id"}</Code>, <Code>{"candidate"}</Code></>, "Relayed from the node, optional"],
              [<><Code>{"error"}</Code></>, <><Code>{"reason"}</Code></>, <>Server-generated. Only <Code>{"node_offline"}</Code> is emitted by the server itself</>],
              [<><Code>{"session_error"}</Code></>, <><Code>{"session_id"}</Code>, <Code>{"reason"}</Code></>, <>Relayed from the node. Nodes use reasons such as <Code>{"invalid_token"}</Code>, <Code>{"not_hosted"}</Code>, <Code>{"private"}</Code> <strong className="text-text-primary">(node-side)</strong></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">There is no <Code>{"teardown"}</Code> message to clients: the server only sends <Code>{"teardown"}</Code> to the node when the client socket closes. Treat a closed socket after a failure as the end signal.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Client -&gt; server</strong> (anything else is ignored)</p>
          <Table
            headers={["Type", "Payload", "When"]}
            rows={[
              [<><Code>{"offer"}</Code></>, <><Code>{"{ sdp }"}</Code></>, "After ICE gathering finishes"],
              [<><Code>{"ice"}</Code></>, <><Code>{"{ candidate }"}</Code></>, "Optional"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">The server does <strong className="text-text-primary">not</strong> check that the node actually hosts the file; that is the node&apos;s job (<Code>{"not_hosted"}</Code>).</p>
          <Pre>{`const ws = new WebSocket(signalUrl)
let pc

ws.onmessage = async (event) => {
  const msg = JSON.parse(event.data)

  if (msg.type === 'ready') {
    pc = new RTCPeerConnection({ iceServers: msg.ice_servers })
    const channel = pc.createDataChannel('file', { ordered: true })
    channel.binaryType = 'arraybuffer'
    channel.onmessage = handleData

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await waitIceComplete(pc)        // 4s cap, then send anyway
    ws.send(JSON.stringify({ type: 'offer', sdp: pc.localDescription.sdp }))
  }

  if (msg.type === 'answer') {
    await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
  }

  if (msg.type === 'error' || msg.type === 'session_error') {
    // tear down and move to the next node
  }
}`}</Pre>
          <p className="text-sm font-medium text-text-primary mt-2">Node side of the socket</p>
          <p className="text-sm text-text-secondary leading-relaxed">A node connects with <Code>{"?role=node&key=API_KEY"}</Code>. It then receives, per client:</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><Code>{"{ \"type\": \"session\", \"session_id\", \"filepath\", \"token\" }"}</Code> when a client connects. The node must re-validate <Code>{"token"}</Code> against the server public key and confirm it hosts <Code>{"filepath"}</Code>.</li>
            <li><Code>{"{ \"type\": \"offer\" | \"ice\", \"session_id\", … }"}</Code> relayed from the client.</li>
            <li><Code>{"{ \"type\": \"teardown\", \"session_id\" }"}</Code> when the client socket closes.</li>
          </ul>
          <p className="text-sm text-text-secondary leading-relaxed">It may send only <Code>{"answer"}</Code>, <Code>{"ice"}</Code> or <Code>{"session_error"}</Code>, each carrying the <Code>{"session_id"}</Code>; other types are dropped. The &quot;is this node online&quot; registry is an in-process dict, so <strong className="text-text-primary">run a single Daphne process</strong>; multiple workers would each see only their own nodes and return false <Code>{"node_offline"}</Code>.</p>
        </div>
      </Section>

      <Section title={"DataChannel protocol (node-side)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">The server never sees this traffic. The node pushes the file down the DataChannel named <Code>{"file"}</Code>. Every frame is a JSON control string or a binary <Code>{"ArrayBuffer"}</Code>; branch on <Code>{"typeof event.data"}</Code>.</p>
          <Pre>{`Node -> Browser:  { "t": "meta", "size": 8432100, "hash": "a1b2…", "chunk": 16384 }
Node -> Browser:  <ArrayBuffer 16384 bytes> …
Node -> Browser:  { "t": "done", "size": 8432100 }`}</Pre>
          <Table
            headers={["Control frame", "Fields", "Meaning"]}
            rows={[
              [<><Code>{"meta"}</Code></>, "size, hash, chunk", "Always first. hash is BLAKE2b-256 hex"],
              [<><Code>{"done"}</Code></>, "size", "Transfer finished. Compare against bytes received"],
              [<><Code>{"error"}</Code></>, "none", "Node-side failure. Abort, try the next node"],
            ]}
          />
        </div>
      </Section>

      <Section title={"Hash verification & violations"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Every library file has a BLAKE2b-256 (32-byte digest) hash in the master list. After <Code>{"done"}</Code>, hash the assembled Blob and compare with <Code>{"expected_hash"}</Code>. A mismatch means corrupted or tampered data: report it, then move on.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/report-violation/"}</Code></p>
          <Pre>{`{ "node_id": "550e8400-…", "filepath": "path/to/file.mp3", "reported_hash": "deadbeef…" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"reported_hash"}</Code> is required: the 64 hex characters you computed. Send <Code>{"Authorization: Token <key>"}</Code> when the user is signed in, or the report won&apos;t count.</p>
          <Table
            headers={["Status", "Body"]}
            rows={[
              ["400", <><Code>{"{ \"error\": \"node_id and filepath required\" }"}</Code></>],
              ["404", <><Code>{"{ \"error\": \"node not found\" }"}</Code></>],
              ["200", <><Code>{"{ \"accepted\": false, \"reason\": \"hash matches master\" }"}</Code> when <Code>{"reported_hash"}</Code> equals the master hash</>],
              ["200", <><Code>{"{ \"accepted\": false, \"reason\": \"reported_hash required\" }"}</Code> or <Code>{"\"file has no master hash\""}</Code></>],
              ["200", <><Code>{"{ \"accepted\": true, \"counted\": <bool>, \"node_active\": <bool> }"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Every accepted report is recorded. One that counts also subtracts <strong className="text-text-primary">25</strong> from the node&apos;s <Code>{"trust_score"}</Code> and adds 1 to <Code>{"hash_violations"}</Code>. At <Code>{"trust_score <= 0"}</Code> or <Code>{"hash_violations >= 5"}</Code> the node is set <Code>{"is_approved=false, is_active=false"}</Code> and disappears from resolution until an admin restores it.</p>
          <p className="text-sm text-text-secondary leading-relaxed">A report counts only when it comes from a signed-in account, and each account and each address counts once per node per 24 hours. Send one only on a real hash mismatch, never on a timeout, stall or failed handshake.</p>
        </div>
      </Section>

      <Section title={"Log a download (POST /cdn/log-download/)"} defaultOpen={false}>
        <div className="space-y-3">
          <Pre>{`{ "node_id": "550e8400-…", "filepath": "path/to/file.mp3", "bytes_served": 8432100 }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Always answers <Code>{"{ \"logged\": true }"}</Code> and always writes a <Code>{"CdnDownloadLog"}</Code> row (with a null node if <Code>{"node_id"}</Code> is missing/unknown and an empty path if <Code>{"filepath"}</Code> is missing). If the node exists and <Code>{"bytes_served > 0"}</Code>, the node&apos;s <Code>{"total_bytes_served"}</Code> and <Code>{"total_requests"}</Code> are incremented, and those counters feed both ranking (load factor) and the admin stats. A non-numeric <Code>{"bytes_served"}</Code> causes a 500. Nodes are expected to log their own transfers; the endpoint is unauthenticated, so treat the counters as advisory.</p>
        </div>
      </Section>

      <Section title={"Public nodes (GET /cdn/nodes/)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Nodes that are active, approved, public and <Code>{"status == online"}</Code>.</p>
          <Pre>{`{
  "nodes": [{
    "node_id": "550e8400-…", "name": "FastNode-EU", "region": "eu-west",
    "is_public": true, "status": "online", "online": true,
    "file_count": 2400, "current_storage_bytes": 51200000000, "max_storage_bytes": 107374182400,
    "upload_speed_mbps": 250.0, "download_speed_mbps": 500.0,
    "public_base_url": "https://node.example.com"
  }]
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"online"}</Code> is recomputed from the heartbeat age (300 s). <Code>{"status"}</Code> is only flipped to <Code>{"offline"}</Code> by a Celery beat task every 120 s, so the two can briefly disagree.</p>
        </div>
      </Section>

      <Section title={"Master hash list"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Built by scanning every active channel root for files with the extensions <Code>{".mp3 .zip .wav .mp4 .m4a .mov .txt .caf .mkv .flac .aiff .aif .opus .png .jpg .jpeg .webp"}</Code>. Regeneration is <strong className="text-text-primary">not scheduled</strong>: run <Code>{"python manage.py generate_master_hashes"}</Code> or call the Celery task <Code>{"cdn.regenerate_master_hashes"}</Code> yourself. A new manifest version is only created when the fingerprint changes.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/master-hashes/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Params: <Code>{"page"}</Code> (default 1, out-of-range returns the last page), <Code>{"page_size"}</Code> (default 500, max 2000), <Code>{"channel"}</Code> (channel slug). Ordered by <Code>{"filepath"}</Code>.</p>
          <Pre>{`{
  "manifest_version": 12, "count": 9800, "page": 1, "num_pages": 20, "has_next": true,
  "files": [{ "filepath": "…/Lucid Dreams.mp3", "blake2b_hash": "a1b2c3d4…", "size": 8432100,
              "channel_slug": "compilation", "updated_at": "2026-09-20T12:00:00.000000+00:00" }]
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"manifest_version"}</Code> is 0 if no manifest exists yet.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/master-hashes/since/{timestamp}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Entries with <Code>{"updated_at"}</Code> after an ISO-8601 timestamp in the path, oldest first, capped at 5000. Unparseable timestamp -&gt; 400 <Code>{"{ \"error\": \"invalid timestamp\" }"}</Code>. Deleted files are not reported, so a delta sync cannot remove entries; re-pull the full list occasionally.</p>
          <Pre>{`{ "since": "2026-01-01T00:00:00Z", "count": 0, "files": [] }`}</Pre>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/master-hashes/file/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"?filepath="}</Code> (normalized like <Code>{"/resolve/"}</Code>). Missing -&gt; 400 <Code>{"{ \"error\": \"filepath required\" }"}</Code>, unknown -&gt; 404 <Code>{"{ \"error\": \"not found\" }"}</Code>. Returns one entry object.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/master-hashes/signature/"}</Code></p>
          <Pre>{`{
  "version": 12, "manifest_hash": "f0e1d2c3b4a5…", "signature": "base64-rsa-signature",
  "total_files": 9800, "total_bytes": 214748364800,
  "generated_at": "2026-09-20T12:00:00.000000+00:00",
  "public_key": "-----BEGIN PUBLIC KEY-----\\n…"
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">To verify the whole list: sort entries by <Code>{"filepath"}</Code>, join lines <Code>{"filepath:blake2b_hash:size"}</Code> with <Code>{"\\n"}</Code>, take BLAKE2b-256 hex, compare to <Code>{"manifest_hash"}</Code>, then verify <Code>{"signature"}</Code> (base64, RSA-PSS SHA-256) over the string <Code>{"\"{version}:{manifest_hash}\""}</Code>. Returns 404 <Code>{"{ \"error\": \"manifest not generated yet\" }"}</Code> before the first build.</p>
        </div>
      </Section>

      <Section title={"Server public key (GET /cdn/server-key/)"} defaultOpen={false}>
        <div className="space-y-3">
          <Pre>{`{ "public_key": "-----BEGIN PUBLIC KEY-----\\nMIIBIjAN…\\n-----END PUBLIC KEY-----\\n" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">PEM SubjectPublicKeyInfo. Nodes use it to verify tokens and the manifest. The private key lives at <Code>{"CDN_SIGNING_KEY_PATH"}</Code> (default <Code>{"cdn_signing_key.pem"}</Code> in the project root) and is auto-generated (RSA-2048) on first use if the file is missing.</p>
        </div>
      </Section>

      <Section title={"Node API"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">For people running a node. Auth is a node API key (<Code>{"X-CDN-Key"}</Code> or <Code>{"Authorization: Node …"}</Code>). A deactivated node gets <Code>{"401 \"Node is deactivated.\""}</Code>. Node endpoints answer 401 <Code>{"{ \"error\": \"authentication required\" }"}</Code> with no key.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/nodes/register/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Body: <Code>{"name"}</Code> (required), and optional <Code>{"public_key"}</Code> (PEM, for challenges), <Code>{"max_storage_bytes"}</Code>, <Code>{"is_public"}</Code> (default true), <Code>{"selected_channels"}</Code> (list), <Code>{"port"}</Code>, <Code>{"public_base_url"}</Code>, <Code>{"region"}</Code> (use an ISO country code like <Code>{"DE"}</Code> so the node can get the region boost, see Resolve). Returns <strong className="text-text-primary">201</strong>:</p>
          <Pre>{`{ "node_id": "…", "api_key": "…", "is_approved": false, "status": "pending",
  "message": "Node registered. Awaiting administrator approval before serving public traffic." }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">The <Code>{"api_key"}</Code> is shown once; only its BLAKE2b hash is stored. Registration requires a user token (<Code>{"401"}</Code> without one), and the new node&apos;s <Code>{"owner"}</Code> is set to that user, so it shows up under <Code>{"/accounts/nodes/"}</Code>. Nothing is served until an admin sets <Code>{"is_approved"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/nodes/heartbeat/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Send at least every 300 s. Optional fields: <Code>{"current_storage_bytes"}</Code>, <Code>{"file_count"}</Code>, <Code>{"upload_speed_mbps"}</Code>, <Code>{"download_speed_mbps"}</Code>, <Code>{"port"}</Code>, <Code>{"public_base_url"}</Code>. The node&apos;s IP is taken from <Code>{"X-Forwarded-For"}</Code>. Sets <Code>{"status=online"}</Code> only if approved and active. Response:</p>
          <Pre>{`{ "node_id": "…", "status": "online", "is_approved": true, "is_active": true,
  "manifest_version": 12, "directives": ["reverify"] }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"directives"}</Code> may contain <Code>{"deactivate"}</Code> (node is inactive) <Code>{"reverify"}</Code> (node has recorded violations; re-hash local files and re-upload the file list) and <Code>{"verify_key"}</Code> (node has a <Code>{"public_key"}</Code> that hasn&apos;t been proven yet; run the challenge flow). Compare <Code>{"manifest_version"}</Code> with your own to know when to re-sync hashes.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET"}</Code> / <Code>{"PATCH /cdn/nodes/me/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Read the node&apos;s own record (includes <Code>{"trust_score"}</Code>, <Code>{"hash_violations"}</Code>, <Code>{"total_bytes_served"}</Code>, <Code>{"available_storage_bytes"}</Code>, etc.). PATCH accepts <Code>{"name"}</Code>, <Code>{"is_public"}</Code>, <Code>{"max_storage_bytes"}</Code>, <Code>{"selected_channels"}</Code>, <Code>{"region"}</Code>, <Code>{"public_base_url"}</Code>. Approval, trust and counters are read-only here.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/nodes/speed-test/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Body <Code>{"upload_speed_mbps"}</Code>, <Code>{"download_speed_mbps"}</Code>. Upload speed drives ranking. Returns both values plus <Code>{"last_speed_test"}</Code>. Speeds are self-reported and unverified.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/nodes/file-list/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Full replace: <Code>{"{ \"files\": [ { \"filepath\", \"blake2b_hash\", \"size\" } ] }"}</Code>. Paths are normalized to forward slashes. Files absent from the list are deleted server-side. Returns <Code>{"{ \"stored\": n, \"removed\": n }"}</Code>; non-list <Code>{"files"}</Code> -&gt; 400 <Code>{"{ \"error\": \"files must be a list\" }"}</Code>. Updates the node&apos;s <Code>{"file_count"}</Code> and <Code>{"current_storage_bytes"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /cdn/nodes/file-list/delta/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"{ \"added\": [ { filepath, blake2b_hash, size } ], \"removed\": [ \"path\", … ] }"}</Code>. Returns <Code>{"{ \"added\": n, \"removed\": n }"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET"}</Code> / <Code>{"POST /cdn/nodes/challenge/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Proves the node holds the private key for the <Code>{"public_key"}</Code> it registered with. Both calls return 400 <Code>{"{ \"error\": \"node has no public_key\" }"}</Code> if none was registered.</p>
          <ol className="space-y-1.5 text-sm text-text-secondary list-decimal pl-5">
            <li><Code>{"GET"}</Code> issues a fresh nonce: <Code>{"{ \"challenge\": \"<random string>\", \"expires_at\": \"<ISO time>\" }"}</Code>. It&apos;s valid for <strong className="text-text-primary">120 s</strong>. Each <Code>{"GET"}</Code> replaces the previous nonce.</li>
            <li>Sign the exact <Code>{"challenge"}</Code> string (UTF-8) with RSA-PSS (MGF1-SHA256, max salt length) over SHA-256, base64-encode it, and <Code>{"POST { \"challenge\": \"…\", \"signature\": \"…\" }"}</Code>.</li>
            <li>The nonce is used up by the first <Code>{"POST"}</Code>, whether the signature is right or not. An unknown, expired or already-used nonce returns 400 <Code>{"{ \"error\": \"unknown or expired challenge\" }"}</Code>, so on failure call <Code>{"GET"}</Code> again.</li>
            <li>Returns <Code>{"{ \"verified\": true|false }"}</Code>. On success the node&apos;s <Code>{"key_verified_at"}</Code> is set (shown in <Code>{"nodes/me"}</Code> and admin node lists).</li>
          </ol>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">When to run it.</strong> Heartbeats include the <Code>{"verify_key"}</Code> directive while the node has a <Code>{"public_key"}</Code> but no <Code>{"key_verified_at"}</Code>. Run the flow once when it appears. Verification isn&apos;t yet required for approval or used in ranking; admins can see <Code>{"key_verified_at"}</Code> when approving.</p>
        </div>
      </Section>

      <Section title={"Admin: nodes & stats"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Require an administrator. Without credentials: <Code>{"401"}</Code>; authenticated non-admin: <Code>{"403"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/admin/nodes/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Every registered node. Fields: <Code>{"id"}</Code>, <Code>{"node_id"}</Code>, <Code>{"name"}</Code>, <Code>{"owner"}</Code>, <Code>{"owner_username"}</Code>, <Code>{"region"}</Code>, <Code>{"is_public"}</Code>, <Code>{"is_active"}</Code>, <Code>{"is_approved"}</Code>, <Code>{"status"}</Code>, <Code>{"online"}</Code>, <Code>{"file_count"}</Code>, <Code>{"current_storage_bytes"}</Code>, <Code>{"max_storage_bytes"}</Code>, <Code>{"upload_speed_mbps"}</Code>, <Code>{"download_speed_mbps"}</Code>, <Code>{"trust_score"}</Code>, <Code>{"hash_violations"}</Code>, <Code>{"total_bytes_served"}</Code>, <Code>{"total_requests"}</Code>, <Code>{"ip_address"}</Code>, <Code>{"port"}</Code>, <Code>{"public_base_url"}</Code>, <Code>{"last_heartbeat"}</Code>, <Code>{"created_at"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"PATCH /cdn/admin/nodes/{node_id}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"node_id"}</Code> is the UUID. Unknown -&gt; 404 <Code>{"{ \"error\": \"node not found\" }"}</Code>. Returns the full admin node object.</p>
          <Table
            headers={["Field", "Type", "Effect"]}
            rows={[
              [<><Code>{"is_approved"}</Code></>, "boolean", "Approve or revoke"],
              [<><Code>{"is_active"}</Code></>, "boolean", "Enable/disable without touching approval"],
              [<><Code>{"trust_score"}</Code></>, "number", "Set the score (default 100 for new nodes)"],
              [<><Code>{"hash_violations"}</Code></>, "number", "Set the counter"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Re-enabling a node auto-disabled for violations requires resetting <strong className="text-text-primary">both</strong> <Code>{"is_approved"}</Code>/<Code>{"is_active"}</Code> and the score/counter, otherwise the next accepted report can disable it again.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"DELETE /cdn/admin/nodes/{node_id}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Permanently deletes any node. Unknown -&gt; 404 <Code>{"{ \"error\": \"node not found\" }"}</Code>; success -&gt; <Code>{"204"}</Code> with no body.</p>
          <p className="text-sm text-text-secondary leading-relaxed">Deletion cascades: the node&apos;s file list, throughput samples, peer speed tests (both sides), violations and download logs are removed with it. The node&apos;s API key stops working immediately. To keep history, disable the node with <Code>{"PATCH"}</Code> (<Code>{"is_active: false"}</Code>) instead.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"GET /cdn/admin/stats/"}</Code></p>
          <Pre>{`{ "total_nodes": 15, "online_nodes": 8, "pending_nodes": 3,
  "total_bytes_served": 1099511627776, "total_requests": 42000,
  "manifest_version": 12, "master_files": 9800, "master_bytes": 214748364800 }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"online_nodes"}</Code> counts <Code>{"status=online"}</Code> among approved, active nodes; <Code>{"pending_nodes"}</Code> counts every node with <Code>{"is_approved=false"}</Code> (including ones disabled for violations).</p>
        </div>
      </Section>

      <Section title={"Node tunnel and change propagation"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            <strong className="text-text-primary">GET / POST</strong> <Code>{'/cdn/nodes/tunnel/'}</Code> (node auth) gives an
            approved, active node the token for its Cloudflare Tunnel, creating the tunnel and DNS record on first call.{' '}
            <Code>{'{ "serve_port": 8787 }'}</Code> on POST changes the loopback port of the node&apos;s file server.
          </p>
          <Pre>{`{ "enabled": true, "tunnel_token": "...", "hostname": "cdn-node-7c9e66797425.juicewrldapi.com", "serve_port": 8787 }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            <Code>{'{ "enabled": false, "reason": "..." }'}</Code> when tunnels are off or the node isn&apos;t approved yet;
            502 if Cloudflare fails. Run <Code>cloudflared</Code> with the token, serve files on <Code>serve_port</Code>,
            then send <Code>serve_ready: true</Code> in a heartbeat. Resolve entries for the node then carry{' '}
            <Code>{'transport: "tunnel"'}</Code> and a <Code>serve_url</Code>.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            <strong className="text-text-primary">GET</strong> <Code>{'/cdn/admin/proposals/{proposal_id}/propagation/'}</Code>{' '}
            shows whether each active node has picked up a reviewed comp change: <Code>server</Code>,{' '}
            <Code>proposal</Code>, and <Code>nodes</Code> with location and a <Code>state</Code> of{' '}
            <Code>offline</Code>, <Code>propagating</Code> or <Code>propagated</Code>.
          </p>
        </div>
      </Section>

      <Section title={"Account: your nodes"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">All of these use token auth (<Code>{"Authorization: Token ..."}</Code>) and only ever touch nodes owned by the caller; a node you don&apos;t own is <Code>{"404 { \"detail\": \"Node not found.\" }"}</Code>.</p>
          <Table
            headers={["Method", "Path", "Description"]}
            rows={[
              ["GET", <><Code>{"/accounts/nodes/"}</Code></>, <>Your nodes: <Code>{"{ \"nodes\": [node, ...] }"}</Code></>],
              ["POST", <><Code>{"/accounts/nodes/claim/"}</Code></>, "Link an existing node to your account using its API key"],
              ["GET", <><Code>{"/accounts/nodes/{node_id}/"}</Code></>, "One node"],
              ["PATCH", <><Code>{"/accounts/nodes/{node_id}/"}</Code></>, <>Edit <Code>{"name"}</Code>, <Code>{"is_public"}</Code>, <Code>{"max_storage_bytes"}</Code>, <Code>{"selected_channels"}</Code> (list), <Code>{"region"}</Code>, <Code>{"public_base_url"}</Code></>],
              ["DELETE", <><Code>{"/accounts/nodes/{node_id}/"}</Code></>, "Delete or unlink (below)"],
              ["POST", <><Code>{"/accounts/nodes/{node_id}/regenerate-key/"}</Code></>, "Issue a new API key"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">The node object has <Code>{"node_id"}</Code>, <Code>{"name"}</Code>, <Code>{"owner"}</Code>, <Code>{"region"}</Code>, <Code>{"is_public"}</Code>, <Code>{"is_active"}</Code>, <Code>{"is_approved"}</Code>, <Code>{"status"}</Code>, <Code>{"online"}</Code>, <Code>{"file_count"}</Code>, <Code>{"current_storage_bytes"}</Code>, <Code>{"max_storage_bytes"}</Code>, <Code>{"available_storage_bytes"}</Code>, <Code>{"upload_speed_mbps"}</Code>, <Code>{"download_speed_mbps"}</Code>, <Code>{"observed_download_speed_mbps"}</Code>, <Code>{"observed_sample_count"}</Code>, <Code>{"trust_score"}</Code>, <Code>{"hash_violations"}</Code>, <Code>{"total_bytes_served"}</Code>, <Code>{"total_requests"}</Code>, <Code>{"selected_channels"}</Code>, <Code>{"ip_address"}</Code>, <Code>{"port"}</Code>, <Code>{"public_base_url"}</Code>, <Code>{"last_heartbeat"}</Code>, <Code>{"last_speed_test"}</Code>, <Code>{"key_verified_at"}</Code> and <Code>{"created_at"}</Code>. <Code>{"is_approved"}</Code>, <Code>{"trust_score"}</Code>, the observed/served counters and the timestamps are read-only; <Code>{"PATCH"}</Code> ignores them.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /accounts/nodes/claim/"}</Code></p>
          <Pre>{`{ "api_key": "the node's API key" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Sets you as the node&apos;s owner and returns the node object. Use it to re-link a node you unlinked with <Code>{"?unlink=1"}</Code>, or one registered without a user token. Errors: <Code>{"400 { \"detail\": \"api_key is required.\" }"}</Code>, <Code>{"404 { \"detail\": \"No node matches that API key.\" }"}</Code>, and <Code>{"403 { \"detail\": \"This node is already linked to another account.\" }"}</Code> when someone else owns it. Claiming a node you already own is a no-op that returns it.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"POST /accounts/nodes/{node_id}/regenerate-key/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">No body. The old key stops working immediately and the new one is shown once:</p>
          <Pre>{`{ "node_id": "…", "api_key": "…", "message": "Store this API key now. It will not be shown again." }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Put the new key in the node&apos;s config before its next heartbeat, or it will be rejected.</p>
          <p className="text-sm font-medium text-text-primary mt-2"><Code>{"DELETE /accounts/nodes/{node_id}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Token auth; the node must be owned by the caller, otherwise <Code>{"404 { \"detail\": \"Node not found.\" }"}</Code>.</p>
          <Table
            headers={["Query", "Effect", "Response"]}
            rows={[
              ["*(none)*", "Permanently deletes the node, cascading exactly like the admin delete", <><Code>{"200 { \"detail\": \"Node deleted.\" }"}</Code></>],
              [<><Code>{"unlink=1"}</Code> (<Code>{"true"}</Code>/<Code>{"yes"}</Code>)</>, "Only removes the node from your account; it keeps running and can be re-claimed with its API key", <><Code>{"200 { \"detail\": \"Node unlinked from your account.\" }"}</Code></>],
            ]}
          />
          <div className="border-l-2 border-[var(--border)] pl-3 text-xs text-text-muted leading-relaxed">Before this change a plain <Code>{"DELETE"}</Code> only unlinked. Clients that relied on that must now pass <Code>{"?unlink=1"}</Code>.</div>
        </div>
      </Section>

      <Section title={"Background jobs & config"} defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={["Item", "Detail"]}
            rows={[
              [<><Code>{"cdn.mark_stale_nodes_offline"}</Code></>, <>Celery beat, every 120 s. Sets <Code>{"offline"}</Code> where last heartbeat is older than 300 s</>],
              [<><Code>{"cdn.regenerate_master_hashes"}</Code></>, <>Celery task, not scheduled. Same as <Code>{"manage.py generate_master_hashes"}</Code></>],
              [<><Code>{"CDN_SIGNING_KEY_PATH"}</Code></>, "Path of the RSA private key"],
              [<><Code>{"CDN_ICE_SERVERS"}</Code></>, "JSON array of STUN servers (default: two Google STUN servers)"],
              [<><Code>{"CDN_TURN_URLS"}</Code></>, <>Comma-separated TURN URLs, <Code>{"turn:…?transport=udp"}</Code> first. Unset = no TURN</>],
              [<><Code>{"CDN_TURN_SECRET"}</Code></>, <>Shared with coturn&apos;s <Code>{"static-auth-secret"}</Code>. Unset = no TURN</>],
              [<><Code>{"CDN_TURN_TTL_LISTENER"}</Code></>, <>TURN credential lifetime for listeners (<Code>{"ready"}</Code>), default 3600 s</>],
              [<><Code>{"CDN_TURN_TTL_NODE"}</Code></>, <>TURN credential lifetime for nodes (<Code>{"ice-config"}</Code>), default 86400 s</>],
              [<><Code>{"CDN_NODE_HEARTBEAT_TIMEOUT"}</Code></>, <>Defined in settings but <strong className="text-text-primary">not used</strong>: the 300 s timeout is hard-coded in <Code>{"cdn/router.py"}</Code> and the beat task</>],
            ]}
          />
        </div>
      </Section>

      <Section title={"Client timeouts, fallback & failure modes"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">These budgets are client recommendations; the server enforces none of them except the token lifetime.</p>
          <Table
            headers={["Stage", "Budget", "On expiry"]}
            rows={[
              ["Signaling connect", "15 s", <>No <Code>{"ready"}</Code> -&gt; close, try the next node</>],
              ["ICE gathering", "4 s", "Send the offer anyway"],
              ["Data stall", "30 s", "No DataChannel frame for 30 s -> abort, try the next node"],
              ["Token lifetime", "5 min (server-enforced, at connect)", "Re-resolve"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Fallback order</strong></p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>If <Code>{"direct"}</Code> is <Code>{"true"}</Code>, skip straight to <Code>{"direct_url"}</Code>. Otherwise walk <Code>{"nodes"}</Code> in score order: open signaling with that node&apos;s token, negotiate, receive, verify the hash.</li>
            <li>Any failure (offline node, handshake timeout, stalled channel, hash mismatch) tears down and moves to the next node.</li>
            <li><Code>{"direct"}</Code> is <Code>{"true"}</Code>, nodes exhausted, or <Code>{"node_count"}</Code> was 0 -&gt; <Code>{"GET direct_url"}</Code>. The CDN is an optimisation, never a requirement.</li>
            <li>Roughly 10-20% of consumer networks sit behind symmetric NAT, where STUN hole-punching fails. Those attempts die at the peer-connection stage; expect it.</li>
            <li>Let users turn it off with a persisted preference that skips <Code>{"/cdn/resolve/"}</Code>.</li>
          </ul>
        </div>
      </Section>

      <Section title={"Node speed measurement (implemented)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Backend-side implementation of the Node Speed Measurement API draft. This is what&apos;s actually live in <Code>{"cdn/"}</Code> now — use it as the contract for the node app&apos;s changes.</p>
          <p className="text-sm font-medium text-text-primary mt-2">1. Real transfer telemetry</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"POST /log-download/"}</Code> (unauthenticated, unchanged endpoint) now accepts two new optional fields:</p>
          <Pre>{`{
  "node_id": "550e8400-e29b-41d4-a716-446655440000",
  "filepath": "compilation/track.flac",
  "bytes_served": 41943040,
  "elapsed_ms": 3120,
  "reported_by": "listener"
}`}</Pre>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><Code>{"elapsed_ms"}</Code> (number, optional) — wall-clock ms for the transfer.</li>
            <li><Code>{"reported_by"}</Code> (<Code>{"\"node\""}</Code> | <Code>{"\"listener\""}</Code>, optional, defaults to <Code>{"\"node\""}</Code>) — who&apos;s reporting.</li>
          </ul>
          <p className="text-sm text-text-secondary leading-relaxed">When <Code>{"elapsed_ms > 0"}</Code>, the server computes Mbps and stores it as a <Code>{"NodeThroughputSample"}</Code>. Only <Code>{"reported_by: \"listener\""}</Code> samples move the node&apos;s new <Code>{"observed_download_speed_mbps"}</Code> field (median of the last 20 listener samples). Node-reported samples are stored but don&apos;t affect it.</p>
          <p className="text-sm text-text-secondary leading-relaxed">Still unauthenticated — same trust level as today&apos;s advisory counters. Not changed as part of this work; flagged as an open call for whoever owns auth policy.</p>
          <p className="text-sm font-medium text-text-primary mt-2">2. Peer-to-peer speedtest</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"POST /nodes/peer-test/request/"}</Code> Auth: <Code>{"X-CDN-Key"}</Code></p>
          <Pre>{`{}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">(body is ignored — the requesting node is whoever the API key identifies)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Response <Code>{"200"}</Code>:</p>
          <Pre>{`{
  "test_id": "b7e6...",
  "peer_node_id": "6b1f...",
  "role": "initiator",
  "expires_at": "2026-09-22T20:10:00Z"
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Response <Code>{"403"}</Code> if the requesting node isn&apos;t approved yet (it couldn&apos;t join the signaling socket anyway).</p>
          <p className="text-sm text-text-secondary leading-relaxed">Response <Code>{"503"}</Code> if fewer than 1 eligible peer is online, or all eligible peers are in this node&apos;s 24h pairing cooldown.</p>
          <p className="text-sm text-text-secondary leading-relaxed">Peer is picked randomly from <Code>{"is_active=True, is_approved=True, is_public=True, status='online'"}</Code> nodes, excluding self and anyone paired with this node in the last 24h. Test expires 180s after creation.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"POST /nodes/peer-test/report/"}</Code> Auth: <Code>{"X-CDN-Key"}</Code></p>
          <Pre>{`{
  "test_id": "b7e6...",
  "sent_mbps": 210.4,
  "received_mbps": 198.7,
  "duration_ms": 4032
}`}</Pre>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><Code>{"202"}</Code> while waiting on the other side to report.</li>
            <li><Code>{"200"}</Code> once both sides have reported. Reporting again after that returns the same result and changes nothing:</li>
          </ul>
          <Pre>{`{ "test_id": "b7e6...", "status": "complete", "agreement": "consistent" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"agreement"}</Code> is <Code>{"\"consistent\""}</Code> if both cross-legs (A&apos;s sent vs B&apos;s received, and vice versa) are within 25%, else <Code>{"\"disputed\""}</Code>.</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><Code>{"400"}</Code> if <Code>{"test_id"}</Code> isn&apos;t a UUID or the numbers aren&apos;t finite and non-negative, <Code>{"404"}</Code> unknown test_id, <Code>{"403"}</Code> if the authenticated node isn&apos;t part of that test, <Code>{"410"}</Code> if the test expired before both sides reported.</li>
          </ul>
          <p className="text-sm font-medium text-text-primary mt-2">3. Signaling addition: <Code>{"peer_session"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Same <Code>{"role=node"}</Code> websocket (<Code>{"/ws/cdn/signal/?role=node&key=..."}</Code>) used for listener sessions now also relays peer tests. After a successful <Code>{"/nodes/peer-test/request/"}</Code> call, both nodes receive:</p>
          <Pre>{`{ "type": "peer_session", "session_id": "<test_id>", "peer_node_id": "...", "role": "initiator" | "responder" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">From there, send <Code>{"offer"}</Code> / <Code>{"answer"}</Code> / <Code>{"ice"}</Code> / <Code>{"teardown"}</Code> with the same <Code>{"session_id"}</Code> — the server relays each message verbatim to the other node&apos;s socket (no token/filepath validation, unlike listener sessions). Whoever got <Code>{"role: \"initiator\""}</Code> sends the <Code>{"offer"}</Code> first. If a node&apos;s last signaling socket closes mid-test, the server sends its peer a <Code>{"teardown"}</Code> for that <Code>{"session_id"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2">What this means for the node app</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>Call <Code>{"POST /nodes/peer-test/request/"}</Code> periodically (e.g. every few hours, back off on 503).</li>
            <li>Handle the <Code>{"peer_session"}</Code> message in <Code>{"signaling.py"}</Code> alongside the existing listener <Code>{"session"}</Code> handler — same offer/answer/ice/teardown shape, keyed by <Code>{"session_id"}</Code>.</li>
            <li>Once connected, send ~8–16MB each direction, time it locally, then <Code>{"POST /nodes/peer-test/report/"}</Code> with your own side&apos;s numbers.</li>
            <li>The listener-side timing report (<Code>{"elapsed_ms"}</Code>/<Code>{"reported_by: \"listener\""}</Code> on <Code>{"/log-download/"}</Code>) is a player-client change, not a node-app change — mentioned here for completeness.</li>
          </ul>
          <p className="text-sm font-medium text-text-primary mt-2">Not decided (backend manager&apos;s call, not resolved in this pass)</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>Whether <Code>{"/log-download/"}</Code> should move behind listener auth.</li>
            <li>How much weight <Code>{"observed_download_speed_mbps"}</Code> gets in routing (<Code>{"cdn/router.py"}</Code> scoring is unchanged — still uses only <Code>{"upload_speed_mbps"}</Code>).</li>
            <li>Rate limiting on <Code>{"/nodes/peer-test/request/"}</Code>.</li>
            <li>Whether peer-test payload size should scale with reported connection speed.</li>
          </ul>
        </div>
      </Section>

    </div>
  )
}

function CoverArtTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Community Cover Art">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Anyone with an account can send in cover art for a song. A manager or administrator reviews it, and
            approving it adds the image to Files in the <Code>community</Code> channel at{' '}
            <Code>{'Cover Arts/Community-Made/<era>/<song>/<song>.png'}</Code>.{' '}
            <strong className="text-text-primary">Approving never changes the song</strong>: its{' '}
            <Code>image_url</Code> stays as it is, and only staff editing the song can change it.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            Songs are picked by internal <Code>id</Code> (<Code>song.id</Code>, not <Code>public_id</Code>), the same
            as edit proposals. Approved covers are ordinary Files images, so load them with{' '}
            <Code>{'/files/download/?path=<comp_path>&channel=community'}</Code>.
          </p>
        </div>
      </Section>

      <Section title="Submitting (any signed-in user)" defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/cover-art/'}</Code>, 'Your own submissions, newest first, paginated'],
              ['POST', <Code>{'/accounts/cover-art/'}</Code>, 'Send in cover art for a song (multipart)'],
              ['GET', <Code>{'/accounts/cover-art/{id}/'}</Code>, 'One of your submissions, any status'],
              ['DELETE', <Code>{'/accounts/cover-art/{id}/'}</Code>, 'Withdraw a submission that is still pending; its image is deleted'],
              ['GET', <Code>{'/accounts/cover-art/{id}/image/'}</Code>, 'The image itself (see Images)'],
            ]}
          />
          <Pre>{`POST /accounts/cover-art/
Authorization: Token <token>
Content-Type: multipart/form-data

song=94086
image=<file>
notes=Artwork from the official SoundCloud upload   (optional)`}</Pre>
          <Table
            headers={['Field', 'Type', 'Description']}
            rows={[
              [<Code>song</Code>, 'number', 'Internal song id'],
              [<Code>image</Code>, 'file', 'JPEG, PNG or WebP, at most 20 MB, 300 to 6000 pixels on each side'],
              [<Code>notes</Code>, 'string', 'Optional, at most 1000 characters: where the art comes from, anything a reviewer should know'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            The server decodes the image and saves it again in the same format. That removes EXIF and other
            metadata (phone photos carry GPS), turns the image upright if EXIF said it was rotated, and shrinks
            anything over 3000 pixels on a side to 3000. <Code>width</Code>, <Code>height</Code> and{' '}
            <Code>size</Code> describe the stored image.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            <Code>{'GET /accounts/cover-art/'}</Code> returns <Code>{'{ count, limit, offset, results }'}</Code>. Params:{' '}
            <Code>status</Code> (one status), <Code>song</Code> (internal id), <Code>limit</Code> (default 50,
            1 to 200) and <Code>offset</Code>.
          </p>
        </div>
      </Section>

      <Section title="Limits and errors" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Each is a 400 with a <Code>detail</Code> message unless noted.</p>
          <Table
            headers={['Limit', 'Rule']}
            rows={[
              ['Per song', 'One pending submission per song per user. Withdraw it to send a different image'],
              ['Pending', 'At most 10 pending submissions per user'],
              ['Daily', <>20 submissions a day per user (429). Servers can change it with <Code>COVER_ART_SUBMIT_RATE</Code></>],
              ['Size', 'Uploads over 20 MB get a 413'],
              ['Near-copies', <>An image 95% or more similar to cover art the server already holds is turned away: a pending or approved submission, a stored cover, or an image in Files (<Code>.png</Code>, <Code>.jpg</Code>, <Code>.jpeg</Code>, <Code>.webp</Code>, any channel). The message names what it matched. Rejected and reversed submissions don&apos;t count</>],
            ]}
          />
          <Pre>{`{ "detail": "This image is 100.0% similar to Cover Arts/Official Covers/1400x 999 Freestyle.png, which is already in Files." }`}</Pre>
        </div>
      </Section>

      <Section title="The submission object" defaultOpen={false}>
        <div className="space-y-3">
          <Pre>{`{
  "id": 12,
  "song": 94086,
  "song_public_id": 163,
  "song_name": "Song Title",
  "song_image_url": "/assets/drfl.png",
  "submitter_id": 40,
  "submitter_username": "someone",
  "submitter_is_editor": false,
  "image_url": "/juicewrld/accounts/cover-art/12/image/",
  "mime": "image/png",
  "width": 1400,
  "height": 1400,
  "size": 2381940,
  "notes": "Artwork from the official SoundCloud upload",
  "status": "pending",
  "reviewer_username": null,
  "review_notes": "",
  "comp_proposal_id": null,
  "comp_channel": null,
  "comp_path": null,
  "created_at": "2026-10-27T20:12:03.512Z",
  "reviewed_at": null
}`}</Pre>
          <Table
            headers={['Field', 'Description']}
            rows={[
              [<Code>image_url</Code>, <>Where the submitted image is served. Site-relative like a song&apos;s <Code>image_url</Code>: prepend <Code>https://juicewrldapi.com</Code></>],
              [<Code>song_image_url</Code>, <>What the song shows right now, to compare against. <Code>null</Code> once the song is deleted</>],
              [<Code>status</Code>, <><Code>pending</Code>, <Code>approved</Code>, <Code>rejected</Code> or <Code>reversed</Code></>],
              [<Code>comp_channel</Code>, <>Set on approval: the channel the cover was filed in, <Code>community</Code></>],
              [<Code>comp_path</Code>, <>Set on approval: where the cover is in that channel, e.g. <Code>{'Cover Arts/Community-Made/Goodbye & Good Riddance/Lucid Dreams/Lucid Dreams.png'}</Code>. Its file URLs need <Code>{'&channel=community'}</Code></>],
              [<Code>comp_proposal_id</Code>, "Set on approval: the comp upload proposal that put it there, so it shows in the file's history"],
              [<Code>submitter_username</Code>, <>Discord name when linked, like proposals. <Code>null</Code> once the account is deleted</>],
              [<Code>submitter_is_editor</Code>, <><Code>true</Code> when the sender is an editor or admin, globally or through an editor membership on any channel</>],
            ]}
          />
        </div>
      </Section>

      <Section title="Images" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            <Code>{'GET /accounts/cover-art/{id}/image/'}</Code> serves the stored image with its own{' '}
            <Code>Content-Type</Code>.
          </p>
          <Table
            headers={['Status', 'Who can load it']}
            rows={[
              ['approved', <>Anyone, no auth, <Code>{'Cache-Control: public, max-age=86400'}</Code>, so an <Code>{'<img>'}</Code> tag can load it directly. The same picture is in Files at <Code>comp_path</Code></>],
              ['pending, rejected, reversed', <>Only the submitter and reviewers, with <Code>Authorization: Token</Code>, and <Code>{'Cache-Control: private, no-store'}</Code>. Anyone else gets a 404. An <Code>{'<img>'}</Code> tag can&apos;t send the header, so fetch it and show a blob URL</>],
            ]}
          />
        </div>
      </Section>

      <Section title="Reviewing (manager or administrator)" defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/admin/cover-art/'}</Code>, 'All submissions, newest first, paginated. Same params as your own list'],
              ['GET', <Code>{'/accounts/admin/cover-art/?counts=1'}</Code>, <><Code>{'{ total, pending, approved, rejected, reversed }'}</Code> only</>],
              ['POST', <Code>{'/accounts/admin/cover-art/{id}/review/'}</Code>, 'Approve or reject a pending submission'],
              ['POST', <Code>{'/accounts/admin/cover-art/{id}/reverse/'}</Code>, 'Take back an approval'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            Reviewers are managers of the primary channel and administrators, the people who review song edit
            proposals. Songs aren&apos;t per channel, so a <Code>?channel=</Code> param is ignored here. Administrators
            need two-factor set up; API keys need the <Code>admin</Code> scope.
          </p>
          <Pre>{`POST /accounts/admin/cover-art/{id}/review/
Authorization: Token <token>
Content-Type: application/json

{
  "action": "approve",        // "approve" | "reject"
  "review_notes": "optional"
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            Both return the updated submission. Reviewing one that isn&apos;t pending is a 400.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-sm text-text-secondary leading-relaxed">
            <li>
              <strong className="text-text-primary">approve</strong> files the image in the <Code>community</Code>{' '}
              channel at <Code>{'Cover Arts/Community-Made/<era>/<song>/<song>.png'}</Code> (a later cover of the same song
              gets <Code>{' (2)'}</Code>), always as a PNG (a JPEG or
              WebP is converted). It is an upload comp proposal, created already approved and credited to the
              submitter, so it gets a revision, a commit and a CDN manifest entry like any other upload. The song is
              not touched and the image becomes public. If the upload fails, or the server has no active{' '}
              <Code>community</Code> channel, nothing changes and the submission stays pending (400): a cover is never
              filed in the primary channel instead.
            </li>
            <li>
              <strong className="text-text-primary">reject</strong> leaves the song and Files alone. The image stays
              private and on the server so the submitter can still see what they sent.
            </li>
            <li>
              <strong className="text-text-primary">reverse</strong> works only on an approved submission. It reverses
              the comp upload, so the file leaves Files (it goes to the comp archive) and the image stops being
              public.
            </li>
          </ul>
          <p className="text-sm text-text-secondary leading-relaxed">
            Reviews and reversals go to the audit log (<Code>cover_art.reviewed</Code>,{' '}
            <Code>cover_art.reversed</Code>). A new submission posts to the proposals Discord webhook.
          </p>
        </div>
      </Section>

      <Section title="Artist folders" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            An administrator can make an account an <strong className="text-text-primary">artist</strong>{' '}
            (<Code>artist_enabled</Code> and <Code>artist_folder</Code> on{' '}
            <Code>{'PATCH /accounts/admin/users/{id}/'}</Code>), or approve its artist application{' '}
            (<Code>{'application_type: "artist"'}</Code> on <Code>POST /accounts/application/</Code>). An artist has a
            folder of their own, <Code>{'Cover Arts/<artist_folder>/'}</Code> in the <Code>community</Code> channel, and
            puts covers there with no review. <Code>/account/me/</Code> carries <Code>is_artist</Code> and{' '}
            <Code>artist_folder</Code>.
          </p>
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/artist/covers/'}</Code>, <><Code>{'{ folder, path, channel, max_files, files: [{ name, path, channel, size, hash, updated_at }] }'}</Code></>],
              ['POST', <Code>{'/accounts/artist/covers/'}</Code>, <>Multipart: <Code>image</Code> (required), <Code>name</Code> (optional file name without extension). 201 with the new file&apos;s entry</>],
              ['DELETE', <Code>{'/accounts/artist/covers/?name=<file name>'}</Code>, 'Takes one cover out of the folder (404 when it is not there)'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            Anyone who isn&apos;t an artist gets 403, administrators included. Uploads are checked and cleaned like
            submissions but keep their format (<Code>.jpg</Code>, <Code>.png</Code>, <Code>.webp</Code>). A name
            already in the folder is a 400; remove the old one first. A folder holds at most 500 covers, and uploads
            are throttled (<Code>ARTIST_COVER_UPLOAD_RATE</Code>, default <Code>200/day</Code>).
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            Each upload or removal is a comp proposal by the artist, approved at once, so it has a revision, a commit
            and a CDN manifest entry; a removed cover goes to the comp archive. Audit events:{' '}
            <Code>artist_cover.uploaded</Code>, <Code>artist_cover.deleted</Code>.
          </p>
        </div>
      </Section>

      <Section title="Community Edits (remixes, session edits and stem edits)">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Anyone with an account can send in a remix, session edit or stem edit. A manager or administrator reviews it, and
            approving it files it in the <Code>community</Code> channel at{' '}
            <Code>{'<Type>/<Era>/<title> by <name>.<ext>'}</Code> (type folders <Code>Remixes</Code>, <Code>Session Edits</Code>,
            <Code>Stem Edits</Code>, <Code>Other Edits</Code>; the era of the song it was made from, else <Code>Unknown Era</Code>).
            Before an upload is stored it is
            compared with the audio already here, and one that is too similar gets a 409 naming what it matched.
          </p>
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/community-edits/'}</Code>, 'Your own submissions, newest first, paginated'],
              ['POST', <Code>{'/accounts/community-edits/'}</Code>, 'Send in an edit (multipart)'],
              ['GET', <Code>{'/accounts/community-edits/check/?sha256='}</Code>, 'Is a file with exactly these bytes already here? No upload needed'],
              ['GET', <Code>{'/accounts/community-edits/{id}/'}</Code>, 'One of your submissions, any status'],
              ['DELETE', <Code>{'/accounts/community-edits/{id}/'}</Code>, 'Withdraw a pending submission; its file is deleted'],
              ['GET', <Code>{'/accounts/community-edits/{id}/audio/'}</Code>, 'The audio, with Range. Public once approved; otherwise submitter and reviewers only (fetch it with the token and play a blob URL)'],
            ]}
          />
          <Pre>{`POST /accounts/community-edits/
Authorization: Token <token>
Content-Type: multipart/form-data

file=<audio file>
title=Lucid Dreams (slowed + reverb)
kind=remix
song=94086          (optional)
notes=Made from the session stems   (optional)`}</Pre>
          <Table
            headers={['Field', 'Description']}
            rows={[
              [<Code>file</Code>, 'MP3, M4A, FLAC, WAV, Ogg, Opus or AIFF, at most 95 MB, 10 seconds to 20 minutes. The container has to match the extension. Stored as sent, not re-encoded'],
              [<Code>title</Code>, 'Required, at most 200 characters'],
              [<Code>kind</Code>, <><Code>remix</Code> (default), <Code>session_edit</Code> (the song made longer from its own session), <Code>stem_edit</Code> (a new song from the stems of one or more sessions) or <Code>other</Code></>],
              [<Code>song</Code>, <>Optional internal song id it was made from (<Code>song.id</Code>, not <Code>public_id</Code>)</>],
              [<Code>notes</Code>, 'Optional, at most 1000 characters'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            Limits: 5 pending per user, 10 a day (429), 413 over 95 MB (the proxy stops anything over 100 MB with its
            own HTML 413). The submission object matches cover art&apos;s, with <Code>title</Code>, <Code>kind</Code>,{' '}
            <Code>audio_url</Code>, <Code>extension</Code>, <Code>size</Code>, <Code>duration</Code> and{' '}
            <Code>sha256</Code> in place of the image fields.
          </p>
        </div>
      </Section>

      <Section title="Community Edits: duplicates" defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={['Compared with', 'Blocks from']}
            rows={[
              ['Other community edits, pending or approved', '75%'],
              [<>Audio in Files, every channel, except under <Code>Compilation/</Code></>, '75%'],
              ['Catalogue songs', '95% (a remix is meant to sound like its song)'],
            ]}
          />
          <Pre>{`409
{
  "detail": "This sounds 98.6% like Remixes & Edits/Someone/Lucid Dreams Remix.mp3, which is already in Files.",
  "code": "duplicate",
  "match": { "source": "comp_edit_audio", "score": 98.6, "verdict": "duplicate",
             "target": "file", "path": "Remixes & Edits/Someone/Lucid Dreams Remix.mp3", "channel": "comp" }
}`}</Pre>
          <Table
            headers={['match.target', 'Fields', 'Meaning']}
            rows={[
              [<Code>file</Code>, <><Code>path</Code>, <Code>channel</Code> (and <Code>title</Code> for an approved edit)</>, 'A file in Files'],
              [<Code>song</Code>, <><Code>{'song: { id, public_id, name }'}</Code>, <Code>path</Code></>, 'A catalogue song'],
              [<Code>pending</Code>, <><Code>mine</Code>; <Code>submission</Code> and <Code>title</Code> only when it is yours</>, 'An edit waiting for review. Someone else\'s is never named'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            <Code>{'GET check/?sha256=<64 hex>'}</Code> returns <Code>{'{ "match": ... }'}</Code> or{' '}
            <Code>{'{ "match": null }'}</Code> for exact copies only, before uploading (120 an hour). Rejected and
            reversed edits don&apos;t count.
          </p>
        </div>
      </Section>

      <Section title="Community Edits: reviewing" defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/admin/community-edits/'}</Code>, <>All submissions (<Code>status</Code>, <Code>limit</Code>, <Code>offset</Code>)</>],
              ['GET', <Code>{'/accounts/admin/community-edits/?counts=1'}</Code>, <><Code>{'{ total, pending, approved, rejected, reversed }'}</Code></>],
              ['POST', <Code>{'/accounts/admin/community-edits/{id}/review/'}</Code>, <><Code>{'{ "action": "approve" | "reject", "review_notes": "optional" }'}</Code></>],
              ['POST', <Code>{'/accounts/admin/community-edits/{id}/reverse/'}</Code>, 'Take back an approval'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            Same reviewers and rules as cover art: approving is an approved comp upload credited to the submitter,
            never filed in the primary channel; reversing sends the file to the comp archive. Audit events:{' '}
            <Code>community_edit.reviewed</Code>, <Code>community_edit.reversed</Code>.
          </p>
        </div>
      </Section>
    </div>
  )
}

function LyricsGenTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Donor lyrics generation">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Donors can have the server transcribe a song (plain lyrics) or time lyrics they already have, by the line
            or by the word, with a local Whisper model. Base: <Code>/accounts/donor/lyrics/</Code>. Every endpoint
            needs a token and <Code>is_donor</Code>, superusers included. API keys need write or admin scope for POST
            and DELETE.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            Generation never changes a song. The result is a preview the client shows for editing; saving it back to
            a song goes through the normal edit flow.
          </p>
          <ol className="list-decimal pl-5 space-y-1 text-sm text-text-secondary leading-relaxed">
            <li>Read <Code>GET options/</Code>. When <Code>available</Code> is false, show <Code>unavailable_reason</Code>. Each mode in <Code>options</Code> has its own <Code>available</Code> too.</li>
            <li>For a song with no lyrics, start <Code>mode=plain</Code>. A song or comp file already on the API is sent by <Code>song_id</Code> or <Code>file_path</Code>; anything else is uploaded.</li>
            <li>With plain lyrics (edited or existing), start <Code>synced</Code> or <Code>word_synced</Code> with them as <Code>plain_lyrics</Code>, or send existing LRC as <Code>synced_lyrics</Code>.</li>
            <li>Uploaded audio is deleted after each job, so the next step needs the file again. A <Code>song_id</Code> or <Code>file_path</Code> job just sends the same source.</li>
          </ol>
        </div>
      </Section>

      <Section title="Jobs" defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'options/'}</Code>, 'Availability, size limit, mode labels, and whether each mode needs lyrics'],
              ['GET', <Code>{'jobs/'}</Code>, <>Your jobs, newest first, as <Code>{'{ results }'}</Code> without lyrics</>],
              ['POST', <Code>{'jobs/'}</Code>, '202 with the job. Multipart for uploads; JSON or form data for song_id / file_path'],
              ['GET', <Code>{'jobs/{id}/'}</Code>, 'Status and the editable preview (owner only)'],
              ['GET', <Code>{'jobs/{id}/?output=txt|lrc|enhanced_lrc'}</Code>, 'Download the result'],
              ['DELETE', <Code>{'jobs/{id}/'}</Code>, 'Delete a completed or failed job (204)'],
            ]}
          />
          <Table
            headers={['Field', 'Meaning']}
            rows={[
              [<Code>file</Code>, 'Audio upload, at most 100 MiB by default'],
              [<Code>song_id</Code>, <>A song on the API, by public id or id (as <Code>{'/songs/{id}/'}</Code>). Its <Code>path</Code> must be audio in the primary comp</>],
              [<Code>file_path</Code>, <>An audio file in a comp, as in <Code>{'/files/download/?path='}</Code></>],
              [<Code>channel</Code>, <>Optional comp slug for <Code>file_path</Code>; defaults to the primary comp</>],
              [<Code>mode</Code>, <>Required: <Code>plain</Code>, <Code>synced</Code> or <Code>word_synced</Code></>],
              [<Code>plain_lyrics</Code>, 'One lyric line per line, up to 30,000 characters'],
              [<Code>synced_lyrics</Code>, 'Instead of plain text: standard or enhanced LRC, up to 30,000 characters'],
              [<Code>language</Code>, 'Optional two or three letter code; omit to detect'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            Send exactly one audio source, and exactly one lyrics field for a sync mode (none for plain). Songs and
            comp files are read in place, so the upload size limit doesn&apos;t apply (the 30-minute length limit does).
          </p>
          <Pre>{`// A song already on the API: no upload
await fetch(BASE + '/accounts/donor/lyrics/jobs/', {
  method: 'POST',
  headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ song_id: song.public_id, mode: 'plain' }),
})
// then poll jobs/{id}/ every few seconds until completed or failed`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            A job has <Code>id</Code>, <Code>mode</Code>, <Code>status</Code> (<Code>queued</Code>, <Code>processing</Code>,{' '}
            <Code>completed</Code>, <Code>failed</Code>, <Code>cancelled</Code>), <Code>progress</Code> (0 to 99 while
            processing, 100 when done; it sits at 0 while the model loads), <Code>filename</Code>, <Code>source</Code>{' '}
            (<Code>null</Code> for an upload, else <Code>{'{ channel, path, song }'}</Code>), <Code>language</Code>,{' '}
            <Code>result</Code>, <Code>error</Code> and timestamps.
          </p>
          <Pre>{`"result": {
  "plain_lyrics": "Hello world",
  "synced_lyrics": "[00:12.50]Hello world",
  "word_synced_lyrics": "[00:12.50]<00:12.50>Hello <00:13.10>world<00:13.80>",
  "segments": [{ "start": 12.5, "end": 13.8, "text": "Hello world", "estimated": false,
    "words": [{ "start": 12.5, "end": 13.0, "word": "Hello", "estimated": false }] }],
  "unaligned_lines": 0,
  "unaligned_words": 1
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            JSON times are seconds; LRC uses centiseconds. Limits: 10 submissions an hour (staff skip this), two
            active jobs and 100 kept jobs per user. Errors: 400 bad input, 403 not a donor, 404 someone else&apos;s
            job, 409 output not ready or deleting an active job, 429 limits, 503 generation off or the queue is down.
          </p>
        </div>
      </Section>

      <Section title="Administrator: all jobs and the model" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Administrators with two-factor; API keys need the <Code>admin</Code> scope.</p>
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/accounts/admin/lyrics/jobs/'}</Code>, <>Every user&apos;s jobs: <Code>{'{ count, active, results }'}</Code>. Filters: <Code>status</Code> (or <Code>active</Code>), <Code>user</Code>, <Code>limit</Code>, <Code>offset</Code></>],
              ['GET', <Code>{'/accounts/admin/lyrics/jobs/{id}/'}</Code>, <>Any job with its lyrics and result; <Code>?output=</Code> downloads as above</>],
              ['POST', <Code>{'/accounts/admin/lyrics/jobs/{id}/cancel/'}</Code>, 'Cancel a queued or processing job. 409 for any other status. A job already inside Whisper runs to the end and its result is discarded'],
              ['GET / PUT', <Code>{'/accounts/admin/lyrics/settings/'}</Code>, <>The Whisper model: <Code>{'{ "whisper_model": "medium" }'}</Code>. <Code>""</Code> goes back to the server default</>],
            ]}
          />
          <Pre>{`{ "whisper_model": "medium", "default_model": "small", "effective_model": "medium",
  "available_models": ["tiny.en", "tiny", "...", "turbo"],
  "updated_by": "admin-name", "updated_at": "2026-10-22T12:00:00Z" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            The next job picks up a model change without a restart. A model that isn&apos;t cached downloads on its
            first job, so that one is slow.
          </p>
        </div>
      </Section>
    </div>
  )
}

function RecognitionTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Song recognition">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Identify a catalogue recording from a 3 to 20 second clip (the player&apos;s Identify song dialog). It is
            off on a server until an index has been built; until then <Code>status</Code> says{' '}
            <Code>available: false</Code> and uploads get 503.
          </p>
          <Table
            headers={['Method', 'Path', 'Description']}
            rows={[
              ['GET', <Code>{'/recognition/status/'}</Code>, <><Code>{'{ "contract_version": 1, "available": true }'}</Code></>],
              ['POST', <Code>{'/recognition/'}</Code>, <>Multipart with exactly one file in <Code>audio</Code>. Token optional</>],
            ]}
          />
          <Pre>{`{
  "contract_version": 1,
  "status": "match",
  "matches": [{
    "song_id": 123, "recording_id": "recording-456", "title": "Song name",
    "artist": "Juice WRLD", "version": "Original", "image_url": null, "offset_seconds": 42.5
  }]
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            <Code>status</Code> is <Code>match</Code> (one result), <Code>ambiguous</Code> (2 to 5, best first) or{' '}
            <Code>no_match</Code>. <Code>song_id</Code> opens with <Code>{'/songs/{id}/'}</Code>. Songs with no{' '}
            <Code>path</Code> are never returned.
          </p>
        </div>
      </Section>

      <Section title="Errors" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Errors are <Code>{'{ "code", "detail" }'}</Code>.</p>
          <Table
            headers={['Status', 'Code', 'When']}
            rows={[
              ['400', <Code>invalid_audio</Code>, 'Not exactly one audio file, undecodable, or silent'],
              ['401', <Code>authentication_failed</Code>, 'Invalid token'],
              ['413', <Code>clip_too_large</Code>, 'Over 5 MiB'],
              ['415', <Code>unsupported_audio</Code>, 'Not WebM/Matroska, Ogg, MP4/M4A, AAC, MP3, WAV or FLAC'],
              ['415', <Code>unsupported_media_type</Code>, 'Body is not multipart'],
              ['422', <Code>invalid_duration</Code>, 'Decoded audio outside 3 to 20 seconds'],
              ['429', <Code>rate_limited</Code>, <>Quota hit; <Code>Retry-After</Code> is set</>],
              ['503', <Code>recognition_unavailable</Code>, <>Not ready, or busy (<Code>Retry-After: 5</Code>)</>],
              ['504', <Code>recognition_timeout</Code>, 'Matching ran past its deadline'],
            ]}
          />
        </div>
      </Section>
    </div>
  )
}

function ExpansionTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title="Domain Expansion catalogue">
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Songs and albums from services other than JWA (Apple Music today). A player that plays one reports its
            tags, explicit flag, lyrics and cover here so every client gets them, then uploads the audio so it plays
            from our storage. Rows are keyed by <Code>source</Code> and <Code>key</Code>: for{' '}
            <Code>apple</Code>, <Code>{'song:<id>'}</Code> or <Code>{'album:<id>'}</Code>.
          </p>
          <Table
            headers={['Method', 'Path', 'Auth', 'Description']}
            rows={[
              ['GET', <Code>{'/expansion/tracks/?source=apple&keys=song:1,album:2'}</Code>, 'none', <>Up to 200 keys. <Code>lyrics=0</Code> leaves lyrics out. Unknown keys are left out</>],
              ['POST', <Code>{'/expansion/tracks/'}</Code>, 'token', 'Report up to 100 tracks (300 requests an hour)'],
              ['POST', <Code>{'/expansion/audio/'}</Code>, 'token', 'Upload a song\'s audio (120 an hour)'],
              ['GET', <Code>{'/expansion/audio/{hash}/'}</Code>, 'none', 'Stream the audio, with Range'],
              ['GET', <Code>{'/expansion/covers/{hash}/'}</Code>, 'none', 'The cover image'],
            ]}
          />
          <Pre>{`{
  "source": "apple",
  "tracks": {
    "song:1440833098": {
      "source": "apple", "key": "song:1440833098", "kind": "song",
      "title": "Alright", "artist": "Kendrick Lamar", "album": "To Pimp a Butterfly",
      "album_key": "album:1440829580", "isrc": "USUM71500283", "duration": 219, "explicit": true,
      "cover": "3f1c9a0d6e2b4c8a9f7e5d3b1a0c2e4f",
      "cover_url": "/juicewrld/expansion/covers/3f1c9a0d6e2b4c8a9f7e5d3b1a0c2e4f/",
      "audio": { "hash": "9b2e...", "url": "/juicewrld/expansion/audio/9b2e.../", "mime": "audio/mp4",
                 "codec": "mp4a.40.2", "lossless": false, "bitrate": 256000, "duration": 219.37, "size": 7154688 },
      "updated_at": "2026-10-26T01:00:00Z",
      "lyrics": "...", "synced_lyrics": "[00:01.00]...", "lyrics_source": "apple"
    }
  }
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            Unknown values are <Code>null</Code>. <Code>audio</Code> is <Code>null</Code> until someone uploads the
            song (albums never have it). <Code>cover_url</Code> and <Code>audio.url</Code> are relative: prepend{' '}
            <Code>https://juicewrldapi.com</Code>.
          </p>
        </div>
      </Section>

      <Section title="Reporting tracks" defaultOpen={false}>
        <div className="space-y-3">
          <Pre>{`POST /expansion/tracks/
{
  "entries": [{ "source": "apple", "key": "song:1440833098", "title": "Alright",
                "duration": 219, "explicit": true, "lyrics_source": "apple",
                "cover": "3f1c9a0d6e2b4c8a9f7e5d3b1a0c2e4f" }],
  "covers": { "3f1c9a0d6e2b4c8a9f7e5d3b1a0c2e4f": "<base64 JPEG or PNG>" }
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">
            Only <Code>source</Code> and <Code>key</Code> are required. <Code>cover</Code> is the first 32 hex
            characters of the image&apos;s SHA-256. Send entries with just the hash first; hashes the server lacks come
            back in <Code>missing_covers</Code>, then post again with the bytes in <Code>covers</Code> (at most 10,
            6 MB and 6000 px each). <Code>lyrics_source</Code> is the service name for its own lyrics,{' '}
            <Code>file</Code> for file tags, or <Code>user</Code>.
          </p>
          <p className="text-sm text-text-secondary leading-relaxed">
            The response has <Code>tracks</Code> (each valid entry as stored now), <Code>created</Code>,{' '}
            <Code>missing_covers</Code> and <Code>errors</Code>. A bad entry doesn&apos;t fail the rest.
          </p>
          <Table
            headers={['Field', 'How a report merges']}
            rows={[
              ['title, artist, album, album_key, isrc, duration', 'Fill blanks only'],
              [<Code>explicit</Code>, <>Fills an unknown flag; can raise <Code>false</Code> to <Code>true</Code>, never lower it</>],
              ['Lyrics', <>Replace when they rank at least as high: the service&apos;s own, then <Code>file</Code> and the rest, then <Code>user</Code>. Synced timings are never dropped at the same rank</>],
              [<Code>cover</Code>, 'Replaced only by one with more pixels'],
            ]}
          />
        </div>
      </Section>

      <Section title="Uploading audio" defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">
            Multipart <Code>source</Code>, <Code>key</Code> and <Code>file</Code> (M4A with AAC or ALAC, MP3, FLAC or
            Opus, at most 95 MB; keep the extension). The track must be reported already, with a{' '}
            <Code>duration</Code>, and the file must be within 4 seconds (or 3%) of it.
          </p>
          <Table
            headers={['Status', 'Meaning']}
            rows={[
              ['201', <><Code>{'{ track, stored: true }'}</Code>: the file is now the song&apos;s audio</>],
              ['200', <><Code>{'{ track, stored: false }'}</Code>: the song already has audio at least as good</>],
              ['400', 'Not supported audio, wrong length, an album, or no duration on the track'],
              ['404', 'The track has not been reported'],
              ['413', 'Too big'],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">
            A song keeps its first file until a clearly better one arrives: lossless beats lossy, otherwise more than
            10% higher bitrate. Look the track up first and skip the upload when yours isn&apos;t better.
          </p>
        </div>
      </Section>
    </div>
  )
}

function TierListsTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title={"Tier Lists"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Account-synced song tier lists (S/A/B/... rows of songs). Any logged-in user, including standard accounts, can create them; no editor role required. Lists are private by default and can be shared by making them public.</p>
        </div>
      </Section>

      <Section title={"Personal Tier Lists (auth required)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"Authorization: Token YOUR_TOKEN_HERE"}</Code> — only your own lists are visible or editable here; another user&apos;s list id returns <Code>{"404"}</Code>.</p>
          <Table
            headers={["Method", "Path", "Description"]}
            rows={[
              ["GET", <><Code>{"/library/tierlists/"}</Code></>, "All your tier lists, most recently updated first"],
              ["POST", <><Code>{"/library/tierlists/"}</Code></>, "Create a tier list"],
              ["PATCH", <><Code>{"/library/tierlists/{id}/"}</Code></>, "Update any of name, is_public, data"],
              ["DELETE", <><Code>{"/library/tierlists/{id}/"}</Code></>, "Delete a tier list (204)"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">There is no authenticated <Code>{"GET /library/tierlists/{id}/"}</Code> — read a single list from the list response, or from the public endpoint below (which also serves your own private lists).</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"GET /library/tierlists/"}</Code> returns a plain array (not <Code>{"{ results }"}</Code>) of <Code>{"tierlist"}</Code> objects:</p>
          <Pre>{`{
  "id": 7,
  "name": "Unreleased ranked",
  "is_public": false,
  "data": {
    "v": 1,
    "tiers": [
      { "id": "s", "label": "S", "color": "#ff7f7f" },
      { "id": "a", "label": "A", "color": "#ffbf7f" }
    ],
    "rows": { "s": [101, 57], "a": [12] },
    "filters": { "categories": ["unreleased"], "eras": ["DRFL", "GBGR"], "albumId": null }
  },
  "ranked_count": 3,
  "created_at": "2026-09-30T18:00:00Z",
  "updated_at": "2026-09-30T18:05:00Z"
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"ranked_count"}</Code> is computed by the server from <Code>{"data.rows"}</Code> (number of distinct songs placed) and is read-only.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">POST</strong> <Code>{"/library/tierlists/"}</Code></p>
          <Pre>{`{ "name": "Unreleased ranked", "is_public": false, "data": { "v": 1, "tiers": [...], "rows": {...}, "filters": {...} } }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"name"}</Code> and <Code>{"data"}</Code> are required; <Code>{"is_public"}</Code> is optional (default <Code>{"false"}</Code>). Returns the created <Code>{"tierlist"}</Code> (201).</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">PATCH</strong> <Code>{"/library/tierlists/{id}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Send only the fields you&apos;re changing. <Code>{"data"}</Code> is replaced whole — there&apos;s no partial merge of tiers or rows, so send the full object. Returns the updated <Code>{"tierlist"}</Code>.</p>
        </div>
      </Section>

      <Section title={"The data object"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">The server stores <Code>{"data"}</Code> as-is after validating its shape. It doesn&apos;t check that song ids exist, so the client should resolve them against <Code>{"/songs/"}</Code> and skip ids it can&apos;t find.</p>
          <Table
            headers={["Field", "Rule"]}
            rows={[
              [<><Code>{"v"}</Code></>, <>Must be the integer <Code>{"1"}</Code></>],
              [<><Code>{"tiers"}</Code></>, "Array of 1–30 tiers, in display order"],
              [<><Code>{"tiers[].id"}</Code></>, "String, 1–64 chars, unique within the list"],
              [<><Code>{"tiers[].label"}</Code></>, "String, at most 20 chars (may be empty)"],
              [<><Code>{"tiers[].color"}</Code></>, <>String, at most 16 chars (e.g. <Code>{"#ff7f7f"}</Code>)</>],
              [<><Code>{"rows"}</Code></>, "Object mapping a tier id to an ordered array of song ids. Every key must be a tier id; tiers with no songs can be omitted. Songs not in any row are unranked"],
              [<><Code>{"rows[tier]"}</Code></>, "Positive integer song ids. A song may appear only once across all rows. At most 5000 ranked songs in total"],
              [<><Code>{"filters"}</Code></>, "Object describing which songs the list ranks from"],
              [<><Code>{"filters.categories"}</Code></>, <>Non-empty subset of <Code>{"\"released\""}</Code>, <Code>{"\"unreleased\""}</Code></>],
              [<><Code>{"filters.eras"}</Code></>, "Array of at most 50 era names (strings; may be empty)"],
              [<><Code>{"filters.albumId"}</Code></>, <>Required key: an integer, or <Code>{"null"}</Code> for no album filter</>],
            ]}
          />
        </div>
      </Section>

      <Section title={"Limits and errors"} defaultOpen={false}>
        <div className="space-y-3">
          <Table
            headers={["Limit", "Value"]}
            rows={[
              ["Tier lists per user", "200"],
              ["Request body (POST/PATCH)", <>256 KB (by <Code>{"Content-Length"}</Code>)</>],
              ["Name", "1–100 chars after trimming whitespace"],
            ]}
          />
          <Table
            headers={["Status", "detail", "Cause"]}
            rows={[
              ["400", "Request body must be an object.", "Body isn't a JSON object"],
              ["400", "A tier list name is required.", <>Missing or blank <Code>{"name"}</Code> (POST, or PATCH that includes <Code>{"name"}</Code>)</>],
              ["400", "Tier list name must be at most 100 characters.", "Name too long"],
              ["400", "is_public must be a boolean.", <>Non-boolean <Code>{"is_public"}</Code></>],
              ["400", "You can have at most 200 tier lists.", "Per-user cap reached (POST)"],
              ["400", "data.v must be 1. / data.tiers must be an array of 1-30 tiers. / ...", <><Code>{"data"}</Code> failed validation — <Code>{"detail"}</Code> names the offending field (see table above)</>],
              ["400", "Song {id} appears in more than one place.", "Duplicate song across rows"],
              ["400", "data.rows has unknown tier id \"{id}\".", <><Code>{"rows"}</Code> key with no matching tier</>],
              ["401", "", "Missing/invalid token"],
              ["404", "Not found.", "List doesn't exist or isn't yours"],
              ["413", "Request body is too large.", "Body over 256 KB"],
            ]}
          />
        </div>
      </Section>

      <Section title={"Public Tier Lists (no auth required)"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">GET</strong> <Code>{"/library/tierlists/public/{id}/"}</Code></p>
          <p className="text-sm text-text-secondary leading-relaxed">Anyone can read a list with <Code>{"is_public: true"}</Code>. A private list returns <Code>{"404"}</Code> — except to its owner, when the request carries the owner&apos;s token. Returns the <Code>{"tierlist"}</Code> object plus <Code>{"owner"}</Code>:</p>
          <Pre>{`{
  "id": 7,
  "name": "Unreleased ranked",
  "is_public": true,
  "data": { "v": 1, "tiers": [...], "rows": {...}, "filters": {...} },
  "ranked_count": 3,
  "created_at": "...", "updated_at": "...",
  "owner": { "id": 12, "display_name": "J Doe" }
}`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"owner.display_name"}</Code> falls back to the Discord username, then the account username.</p>
        </div>
      </Section>

      <Section title={"On Public Profiles"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"GET /accounts/profile/{user_id}/"}</Code> (see Accounts) now includes <Code>{"tierlists"}</Code>: the user&apos;s public tier lists, most recently updated first, as summaries without <Code>{"data"}</Code>:</p>
          <Pre>{`"tierlists": [
  { "id": 7, "name": "Unreleased ranked", "ranked_count": 3, "created_at": "...", "updated_at": "..." }
]`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Unlike <Code>{"playlists"}</Code>, this isn&apos;t gated by a profile-level toggle — each list&apos;s own <Code>{"is_public"}</Code> is the only switch. Fetch <Code>{"/library/tierlists/public/{id}/"}</Code> for the full list.</p>
        </div>
      </Section>

      <Section title={"Deployment Notes"} defaultOpen={false}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Run <Code>{"python manage.py migrate"}</Code> after deploying — <Code>{"library.0005_tierlist"}</Code> creates the <Code>{"TierList"}</Code> table. Tier lists are also browsable in Django admin.</p>
        </div>
      </Section>

    </div>
  )
}

function SocketsTab() {
  const { Code, Section } = usePrimitives()
  return (
    <div className="space-y-6">
      <Section title={"Overview"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">Two sockets carry push events so clients don&apos;t have to poll. Both are served by the WebSocket (Daphne) process and live under both <Code>{"/juicewrld/ws/..."}</Code> and <Code>{"/ws/..."}</Code>.</p>
          <Table
            headers={["Socket", "Path", "Auth", "Carries"]}
            rows={[
              ["Notifications", <><Code>{"/juicewrld/ws/notifications/"}</Code></>, "None, or optional ticket for per-user events (receive-only)", "Server-wide events such as new news posts, plus events addressed to one user"],
              ["Chat", <><Code>{"/juicewrld/ws/chat/"}</Code></>, "Ticket, first frame", "Per-user and per-room chat events. Full event list in the Staff Chat tab"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Events are fanned out through the Channels layer. REST requests run in a different process from the sockets, so events only reach clients when the Redis channel layer is running (<Code>{"CHANNEL_REDIS_URL"}</Code>). With the in-memory fallback, REST-triggered events never arrive.</p>
        </div>
      </Section>

      <Section title={"Notifications socket"}>
        <div className="space-y-3">
          <Pre>{`wss://YOUR_HOST/juicewrld/ws/notifications/`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">No auth and nothing to send. Every connected client receives every event as a JSON text frame. Send the text <Code>{"ping"}</Code> for a <Code>{"pong"}</Code> keepalive. Because it is public, it only ever carries data that is already public.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Per-user events (optional auth)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Any logged-in account (not just chat users) can also receive events meant only for it.</p>
          <ol className="space-y-1.5 text-sm text-text-secondary list-decimal pl-5">
            <li><Code>{"POST /notifications/ws-ticket/"}</Code> (also <Code>{"/juicewrld/notifications/ws-ticket/"}</Code>) with <Code>{"Authorization: Token ..."}</Code> returns <Code>{"{ \"ticket\": \"...\", \"expires_in\": 30 }"}</Code>. Notification tickets are signed with their own salt, so they don&apos;t work on the chat socket and chat tickets don&apos;t work here.</li>
            <li>After connecting, send <Code>{"{ \"type\": \"auth\", \"ticket\": \"...\" }"}</Code>.</li>
            <li>The server answers <Code>{"{ \"type\": \"authenticated\" }"}</Code>, or <Code>{"{ \"type\": \"auth.failed\" }"}</Code> (the socket stays open and keeps receiving public events).</li>
          </ol>
          <p className="text-sm text-text-secondary leading-relaxed">Authenticating adds the socket to the account&apos;s private group; it never removes the public events. Unauthenticated sockets never receive per-user events. Ticket rules (30s, bound to the API token) match the chat socket. Authorization is checked once at auth time, so a token rotated afterwards doesn&apos;t close the socket; reconnect with a fresh ticket.</p>
          <p className="text-sm font-medium text-text-primary mt-2">News events</p>
          <p className="text-sm text-text-secondary leading-relaxed">Fired when a news post is created. Edits and deletes are not pushed.</p>
          <Pre>{`{ "type": "news", "action": "created", "post": { "id": 12, "title": "New leak dropped", "summary": "...", "channel": "leaks", "featured": true, "image_url": "...", "author": "someuser", "published_at": "..." } }`}</Pre>
          <Table
            headers={["Field", "Notes"]}
            rows={[
              [<><Code>{"type"}</Code></>, <><Code>{"news"}</Code></>],
              [<><Code>{"action"}</Code></>, <><Code>{"created"}</Code></>],
              [<><Code>{"post"}</Code></>, <>The normal post object <strong className="text-text-primary">without <Code>{"body"}</Code></strong>; fetch <Code>{"GET /news/{id}/"}</Code> for the article</>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Every post is broadcast regardless of news channel.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Device events (per user)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Sent only to the account&apos;s own authenticated notifications sockets (see the ticket above), so a client that isn&apos;t on the chat socket still hears about its encrypted-chat devices.</p>
          <Pre>{`{ "type": "device", "action": "registered", "device_id": "abc123", "label": "Firefox on Linux" }
{ "type": "todevice", "action": "available", "device_id": "abc123" }`}</Pre>
          <Table
            headers={["Event", "When", "Do"]}
            rows={[
              [<><Code>{"device.registered"}</Code></>, "One of your devices registered or re-registered a key", "Refetch your device list"],
              [<><Code>{"todevice.available"}</Code></>, "A to-device message was queued for one of your devices", <>If <Code>{"device_id"}</Code> is this device, drain <Code>{"/chat/keys/to-device/"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">These mirror the chat socket&apos;s <Code>{"device.registered"}</Code> and <Code>{"todevice.available"}</Code>. Treat the two as the same signal and don&apos;t act twice.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Login approval (per user)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Sent only to the account&apos;s own authenticated notifications sockets, when a new device asks to sign in with login approval (Accounts tab).</p>
          <Pre>{`{ "type": "login_approval", "action": "created", "id": "6f1c..." }`}</Pre>
          <Table
            headers={["Event", "When", "Do"]}
            rows={[
              [<><Code>{"login_approval.created"}</Code></>, "A new login approval request was created for your account", <>Refetch <Code>{"GET /accounts/account/login-approvals/"}</Code> and show the approve prompt</>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">The code, secret, IP and user agent are never pushed; the event only wakes the device, which reads the details over authenticated REST. Keep a slow fallback poll in case the socket is down.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Now playing (public)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Sent to every notifications socket, authenticated or not, so profile pages can update live.</p>
          <Pre>{`{ "type": "now_playing", "action": "updated", "user_id": 42, "now_playing": { "song": 94080, "path": "...", "position": 12.5, "updated_at": "..." } }`}</Pre>
          <Table
            headers={["Field", "Notes"]}
            rows={[
              [<><Code>{"user_id"}</Code></>, "The user whose state changed"],
              [<><Code>{"now_playing"}</Code></>, <>The track object (the inner <Code>{"now_playing"}</Code> of <Code>{"GET /accounts/profile/{id}/np/"}</Code>), or <Code>{"null"}</Code> when playback stopped, was cleared, or the user has <Code>{"public_now_playing"}</Code> off</>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Sent only when the publicly visible song changes: a new track, a stop, or the <Code>{"public_now_playing"}</Code> toggle. The client&apos;s 20s keepalive PATCH of the same song is not pushed, and nothing is sent for users who keep it private.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Broadcast messages (admin)</p>
          <p className="text-sm text-text-secondary leading-relaxed">An administrator can push a message to every connected notifications socket from the frontend. The REST call does the sending, so it works from any client that can reach the API.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"POST /notifications/broadcast/"}</Code> (also <Code>{"/juicewrld/notifications/broadcast/"}</Code>) with <Code>{"Authorization: Token ..."}</Code>. Requires an administrator account with two-factor enabled; anyone else gets <Code>{"403"}</Code>.</p>
          <Pre>{`{ "message": "Server restarting in 5 minutes", "title": "Maintenance", "level": "warning" }`}</Pre>
          <Table
            headers={["Field", "Notes"]}
            rows={[
              [<><Code>{"message"}</Code></>, "Required, up to 500 characters"],
              [<><Code>{"title"}</Code></>, "Optional, up to 100 characters"],
              [<><Code>{"level"}</Code></>, <>Optional: <Code>{"info"}</Code> (default), <Code>{"success"}</Code>, <Code>{"warning"}</Code>, <Code>{"error"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Returns <Code>{"{ \"sent\": true, \"id\": 42 }"}</Code>, or <Code>{"400"}</Code> for a missing or oversized field. The broadcast is saved before it is pushed. Every connected client then receives:</p>
          <Pre>{`{ "type": "broadcast", "action": "message", "id": 42, "title": "Maintenance", "message": "Server restarting in 5 minutes", "level": "warning", "sender": "someadmin", "sent_at": "2026-10-01T12:00:00+00:00" }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"sent: true"}</Code> means the server accepted and queued it, not that anyone received it. Delivery is best effort and, like all REST-triggered events, needs the Redis channel layer. Render <Code>{"title"}</Code> and <Code>{"message"}</Code> as plain text. Only currently connected sockets get the live push, so clients should also fetch the catch-up list below.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Admin history.</strong> <Code>{"GET /notifications/broadcast/?limit=50&offset=0"}</Code> (same auth as the POST: administrator with two-factor) returns every past broadcast, newest first:</p>
          <Pre>{`{ "count": 1, "limit": 50, "offset": 0, "results": [ { "id": 42, "title": "Maintenance", "message": "Server restarting in 5 minutes", "level": "warning", "sender": "someadmin", "sent_at": "2026-10-01T12:00:00+00:00" } ] }`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"limit"}</Code> defaults to 50 and is capped at 200. Broadcasts are also listed in the Django admin.</p>
          <p className="text-sm text-text-secondary leading-relaxed"><strong className="text-text-primary">Catch-up (public).</strong> <Code>{"GET /notifications/broadcasts/recent/"}</Code> needs no auth and returns <Code>{"{ \"results\": [...] }"}</Code> with the broadcasts from the last 24 hours, oldest first, at most the newest 20. Call it when the app starts or the socket reconnects and pass <Code>{"?after_id=<highest id you have seen>"}</Code> to get only newer ones. Dedupe by <Code>{"id"}</Code>, since a broadcast can arrive over both the socket and this list.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Sending your own notification (server side)</p>
          <Pre>{`from juicewrld.notifications import broadcast_notification
broadcast_notification('kind', 'action', {'key': 'value'})   # -> {"type": "kind", "action": "action", "key": "value"}`}</Pre>
          <Pre>{`from juicewrld.notifications import notify_user
notify_user(user, 'kind', 'action', {'key': 'value'})   # only that user's authenticated sockets`}</Pre>
          <p className="text-sm text-text-secondary leading-relaxed">Both are best effort: a missing or unreachable channel layer is swallowed so the REST request that triggered it never fails.</p>
        </div>
      </Section>

      <Section title={"Chat socket authentication"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">The socket no longer needs the long-lived API token in the URL (where proxies and access logs keep it). Trade the token for a ticket, then send the ticket as the first frame.</p>
          <ol className="space-y-1.5 text-sm text-text-secondary list-decimal pl-5">
            <li><Code>{"POST /chat/ws-ticket/"}</Code> (also <Code>{"/juicewrld/chat/ws-ticket/"}</Code>) with <Code>{"Authorization: Token ..."}</Code>:</li>
          </ol>
          <p className="text-sm text-text-secondary leading-relaxed">``<Code>{"json { \"ticket\": \"...\", \"expires_in\": 30 } "}</Code>``</p>
          <ol className="space-y-1.5 text-sm text-text-secondary list-decimal pl-5">
            <li>Open <Code>{"wss://YOUR_HOST/juicewrld/ws/chat/"}</Code> with no query string and, within 10 seconds, send:</li>
          </ol>
          <p className="text-sm text-text-secondary leading-relaxed">``<Code>{"json { \"type\": \"auth\", \"ticket\": \"...\" } "}</Code>``</p>
          <ol className="space-y-1.5 text-sm text-text-secondary list-decimal pl-5">
            <li>The server answers <Code>{"connected"}</Code>, then <Code>{"presence.snapshot"}</Code>. Until then the socket joins no rooms and receives no events.</li>
          </ol>
          <Table
            headers={["Rule", "Detail"]}
            rows={[
              ["Lifetime", "30 seconds. Fetch a fresh ticket for every connect and reconnect"],
              ["Single use", <>Enforced where the server cache is shared (Redis). With the default per-process cache, the 30s lifetime is the only replay limit. Set <Code>{"USE_REDIS_CACHE=1"}</Code></>],
              ["Bound to the token", "Rotating or deleting the account's API token, or deactivating the account, kills any ticket issued from it"],
              ["Signed, not stored", <>The API and WebSocket processes share only the database and <Code>{"SECRET_KEY"}</Code>, so tickets are signed rather than kept in a cache</>],
              ["Bad first frame", <>Anything other than an <Code>{"auth"}</Code> frame, a frame over 4096 bytes, bad JSON, or silence for 10s closes the socket with <Code>{"4401"}</Code></>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Legacy, still accepted: <Code>{"?ticket=..."}</Code> or <Code>{"?token=..."}</Code> in the URL (skips the first frame), and <Code>{"{ \"type\": \"auth\", \"token\": \"...\" }"}</Code>. Set <Code>{"CHAT_WS_ALLOW_QUERY_TOKEN=0"}</Code> to reject raw tokens on the socket once clients use tickets; tickets keep working.</p>
          <p className="text-sm font-medium text-text-primary mt-2">When the server closes your socket</p>
          <p className="text-sm text-text-secondary leading-relaxed">A connected socket is closed with code <Code>{"4401"}</Code> when its account loses access:</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li>the API token it connected with is deleted or rotated</li>
            <li>the account is deactivated</li>
            <li>a site ban is issued (moderation endpoint or Django admin)</li>
            <li>a non-staff user loses their last server membership</li>
          </ul>
          <p className="text-sm text-text-secondary leading-relaxed">This is checked whenever the server sends that user a <Code>{"resync"}</Code>, which also happens on server bans, kicks and leaves. Treat <Code>{"4401"}</Code> as &quot;sign in again&quot;, not &quot;retry with the same token&quot;. Changes made with bulk queryset operations (<Code>{"QuerySet.update()"}</Code> and the like) skip Django signals, so they only take effect at the next reconnect.</p>
        </div>
      </Section>

      <Section title={"Chat push events"}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary leading-relaxed">These events replace client polling. The full chat event table is in the Staff Chat tab; the ones below are the additions.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Chat list and unread</p>
          <p className="text-sm text-text-secondary leading-relaxed">Replaces the periodic chat/DM list poll. Load the list over REST once, and again after a reconnect or a <Code>{"resynced"}</Code>; drive everything else from events.</p>
          <Table
            headers={["Type", "Fields", "Sent to", "Use"]}
            rows={[
              [<><Code>{"room.updated"}</Code></>, <><Code>{"kind"}</Code> (<Code>{"channel"}</Code> or <Code>{"conversation"}</Code>), <Code>{"id"}</Code>, <Code>{"server"}</Code> (channels only), <Code>{"last_message_id"}</Code>, <Code>{"last_message_at"}</Code>, <Code>{"author_id"}</Code></>, "Everyone in the room, on every new message", <>Re-sort the list. Bump unread when <Code>{"author_id"}</Code> isn&apos;t you</>],
              [<><Code>{"unread.changed"}</Code></>, <><Code>{"kind"}</Code>, <Code>{"id"}</Code>, <Code>{"last_read_message_id"}</Code>, <Code>{"unread"}</Code></>, "The reader's own sockets only, after they mark a room read (REST or socket)", "Sync the authoritative unread count to the user's other devices"],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">There is no server-computed unread count for new messages (that would be one count query per recipient per message), so clients increment from <Code>{"room.updated"}</Code>. <Code>{"unread"}</Code> counts messages by other people that are not deleted and have an id greater than <Code>{"last_read_message_id"}</Code>.</p>
          <p className="text-sm font-medium text-text-primary mt-2">Device approval inbox (E2E v2)</p>
          <p className="text-sm text-text-secondary leading-relaxed">Replaces the 10s poll for pending link requests and device changes.</p>
          <Table
            headers={["Type", "Fields", "Sent to", "Use"]}
            rows={[
              [<><Code>{"link.requested"}</Code></>, <><Code>{"device_id"}</Code>, <Code>{"label"}</Code>, <Code>{"expires_at"}</Code></>, "The account's own sockets, when a device opens a link session", "Show \"a new device wants to link\" right away"],
              [<><Code>{"device.registered"}</Code></>, <><Code>{"device_id"}</Code></>, "The account's own sockets, on v1 device registration", "Refresh the device list"],
              [<><Code>{"device.revoked"}</Code></>, <><Code>{"device_id"}</Code></>, "The account's own sockets, on v1 device revocation", <>Refresh the list; a device that sees its own <Code>{"device_id"}</Code> was removed</>],
            ]}
          />
          <p className="text-sm text-text-secondary leading-relaxed">Security properties of <Code>{"link.requested"}</Code>:</p>
          <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
            <li><strong className="text-text-primary">The link code is never pushed.</strong> It is the out-of-band proof that the person is looking at the new device. The approver must type the code that device shows, then look the session up with <Code>{"GET /keys/link-sessions/{code}/"}</Code>. Pushing the code would let anyone holding a stolen token open a session and get a prompt the user might approve blindly.</li>
            <li>Only the account&apos;s own authenticated sockets receive it.</li>
            <li><Code>{"label"}</Code> is chosen by the new device, so render it as plain text.</li>
            <li>At most one <Code>{"link.requested"}</Code> per user per 10 seconds.</li>
          </ul>
          <p className="text-sm font-medium text-text-primary mt-2">Key and device changes</p>
          <p className="text-sm text-text-secondary leading-relaxed"><Code>{"pollKeys"}</Code> needs no new events. React to the existing ones and refetch once after a reconnect or <Code>{"resynced"}</Code>:</p>
          <Table
            headers={["Event", "Refetch"]}
            rows={[
              [<><Code>{"key.committed"}</Code></>, <><Code>{"/dms/{id}/keys/"}</Code></>],
              [<><Code>{"key.rotated"}</Code>, <Code>{"device.added"}</Code>, <Code>{"envelope.available"}</Code></>, "Envelopes for that conversation"],
              [<><Code>{"devices.updated"}</Code>, <Code>{"identity.changed"}</Code></>, <><Code>{"/keys/users/{id}/"}</Code></>],
              [<><Code>{"todevice.available"}</Code></>, <>Drain <Code>{"/keys/to-device/"}</Code> (only if it names this device)</>],
              [<><Code>{"link.claimed"}</Code></>, "The linking flow's next step"],
              [<><Code>{"backup.updated"}</Code></>, <><Code>{"/keys/backup/"}</Code></>],
            ]}
          />
        </div>
      </Section>

      <Section title={"Configuration"}>
        <div className="space-y-3">
          <Table
            headers={["Setting / env", "Default", "Purpose"]}
            rows={[
              [<><Code>{"CHANNEL_REDIS_URL"}</Code></>, <><Code>{"redis://127.0.0.1:6379/2"}</Code></>, "Channels layer. Required for REST-triggered events to reach sockets"],
              [<><Code>{"USE_REDIS_CACHE"}</Code> / <Code>{"REDIS_CACHE_URL"}</Code></>, "off", "Shared cache, which makes tickets strictly single use"],
              [<><Code>{"CHAT_WS_ALLOW_QUERY_TOKEN"}</Code></>, <><Code>{"1"}</Code></>, "Accept the raw API token in the chat socket URL or auth frame"],
            ]}
          />
        </div>
      </Section>

      <Section title={"Where it lives"}>
        <div className="space-y-3">
          <Table
            headers={["File", "Role"]}
            rows={[
              [<><Code>{"juicewrld/notifications.py"}</Code></>, <>Notifications consumer, <Code>{"broadcast_notification"}</Code> and the admin broadcast endpoint</>],
              [<><Code>{"juicewrld/ws_routing.py"}</Code></>, "Socket routes"],
              [<><Code>{"chat/ws_auth.py"}</Code></>, "Ticket issue and redeem, token fingerprint"],
              [<><Code>{"chat/consumers.py"}</Code></>, <>Chat consumer: first-frame auth, re-check on <Code>{"resync"}</Code></>],
              [<><Code>{"chat/signals.py"}</Code></>, "Nudges sockets when a token, user or site ban changes"],
              [<><Code>{"chat/utils.py"}</Code></>, <><Code>{"broadcast_room_updated"}</Code>, <Code>{"notify_unread_changed"}</Code></>],
              [<><Code>{"chat/tests/test_ws_auth.py"}</Code></>, "Ticket and socket-closing tests"],
            ]}
          />
        </div>
      </Section>

    </div>
  )
}

export const TABS = [
  { id: 'overview',  label: 'Overview' },
  { id: 'songs',     label: 'Songs & Search' },
  { id: 'versions',  label: 'Versions' },
  { id: 'files',     label: 'Files & Stream' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'radio',     label: '999 FM' },
  { id: 'heardle',   label: 'Heardle' },
  { id: 'accounts',  label: 'Accounts' },
  { id: 'chat',      label: 'Staff Chat' },
  { id: 'editor',    label: 'Editor Workflow' },
  { id: 'admin',     label: 'Admin' },
  { id: 'feedback',  label: 'Feedback & Reports' },
  { id: 'news',      label: 'News' },
  { id: 'feeds',     label: 'Feeds & Media' },
  { id: 'patterns',  label: 'Code Patterns' },
  { id: 'cdn',       label: 'Distributed CDN' },
  { id: 'community', label: 'Community Uploads' },
  { id: 'lyrics',    label: 'Lyrics Generation' },
  { id: 'recognition', label: 'Song Recognition' },
  { id: 'expansion', label: 'Expansion Catalogue' },
  { id: 'tierlists', label: 'Tier Lists' },
  { id: 'sockets',   label: 'Realtime Sockets' },
] as const

export type TabId = typeof TABS[number]['id']

const TAB_CONTENT: Record<TabId, () => JSX.Element> = {
  overview:  OverviewTab,
  songs:     SongsTab,
  versions:  VersionsTab,
  files:     FilesTab,
  playlists: PlaylistsTab,
  radio:     RadioTab,
  heardle:   HeardleTab,
  accounts:  AccountsTab,
  chat:      ChatTab,
  editor:    EditorWorkflowTab,
  admin:     AdminTab,
  feedback:  FeedbackTab,
  news:      NewsTab,
  feeds:     FeedsMediaTab,
  patterns:  FetchPatternTab,
  cdn:       CdnTab,
  community: CoverArtTab,
  lyrics:    LyricsGenTab,
  recognition: RecognitionTab,
  expansion: ExpansionTab,
  tierlists: TierListsTab,
  sockets:   SocketsTab,
}

// One tab's worth of content. Kept mounted even when hidden so its Sections
// stay registered with the search index. `hidden` (not unmounting) is what
// makes cross-tab search possible without duplicating the content as data.
export function TabPanel({ tab, query, register, visible, showLabel }: {
  tab: typeof TABS[number]
  query: string
  register: DocsSearchValue['register']
  visible: boolean
  showLabel: boolean
}): JSX.Element {
  const ctx = useMemo(() => ({ query, tab: tab.id, register }), [query, tab.id, register])
  const Content = TAB_CONTENT[tab.id]
  return (
    <div id={`docs-panel-${tab.id}`} hidden={!visible}>
      <DocsSearchContext.Provider value={ctx}>
        {showLabel && (
          <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-3 mt-2">{tab.label}</p>
        )}
        <Content />
      </DocsSearchContext.Provider>
    </div>
  )
}
