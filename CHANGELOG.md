# Changelog

All notable changes to the web player are documented here.

> Live at [player.juicewrldapi.com](https://player.juicewrldapi.com) · Source on [GitHub](https://github.com/Juice-WRLD-API/Unreleased/tree/web)

Releases before 1.20.9 were built from the same code as the desktop app. Their notes are in the [`app` branch's changelog](https://github.com/Juice-WRLD-API/Unreleased/blob/app/CHANGELOG.md).

---

## [Unreleased]

- **Improve** Reviewing is faster: approve or reject a cover, song edit, remix, comp file or any other submission and the next one opens at once (on phones, you're back at the list), instead of after the site has answered. It's sent in the background, and if it's refused it comes back with the reason
- **Fix** **App gradients** off now turns the gradients off on the WRLD skin too, which is the one most people have. The blurred cover and the visualizer behind the pages go with it
- **Fix** Files you link to session songs no longer come undone: they stay when you switch comps, they're kept with your account so your phone and computer share them, and a link follows its file when it's moved in Files
- **Fix** A session with nothing in the comp you're on plays from the main one, instead of saying none was found
- **Fix** A cover you picked that no longer exists shows the song's own art, not an empty square. One that was only moved in Files is found again
- **Fix** Being blocked by the site, or an older sign-in running out, no longer throws away a sign-in you just made
- **Fix** iPhone: music comes back by itself after a phone call or Siri, in the car too
- **Fix** A shared playlist opens without an account. On a computer the link asked you to log in first; now a playlist that's private or deleted says so
- **Fix** WRLD's listening party and comments cards take clicks again, the X included, in every layout
- **Improve** If your network is blocked from the site, the banner and the Status page show your IP and the block's number, to copy and send when you ask to be let back in. On phones the banner's text no longer gets squeezed by its buttons
- **Fix** Downloading a playlist as a ZIP or exporting it as M3U finds its session songs a few at a time and waits when the site asks it to. Asking for them all at once left songs out, and could get a network blocked
- **Improve** Synced lyrics: adlibs you tap are timed along in the later repeats of the same line, even when the other adlibs there differ
- **Improve** JWA Lyrics: **Word effects** on Subtle no longer leaves a word plain just because one a line before acted
- **Improve** Sharing what you're playing uses far less data
- **New** **Quick open** (Ctrl+K, the search button on Home): find any song, album, person, playlist, page or setting, or run an action, by typing a few letters of it
- **New** **Start a mix** in a song's menu builds a queue of songs that go with it, by era, producers, tempo and key. Home has a Mixes row, and the terminal has `mix` and `mixes`
- **New** **Autoplay**, a switch at the end of the queue: similar songs follow when yours run out. Off until you turn it on
- **New** **Back and Forward** go through everything you opened, songs, albums and people included, not only the pages: the mouse's side buttons and every page's own arrow. Pages come back scrolled to where you left them, with their search, filters and order
- **New** **Saved searches** in Discography keep a search with its filters and order, and what's listed can be played, shuffled or queued at once
- **New** Songs can be dragged from any list onto a playlist or the queue, or up next. Arrow keys walk the lists, and a bar with what you can do shows while songs are selected
- **New** **Stop after this song**, and clearing the queue can be undone
- **New** A sheet with every shortcut (press ?)
- **New** The tier list works from the keyboard: 1 to 9 put the picked song in a tier and pick the next one. A bar lets you hear a song before you rank it
- **New** **Studio** opens the engineer's own Pro Tools arrangement, every clip where they left it. Sessions also open from a zip or folder on your computer
- **New** Studio has a full mixer: buses, sends, 25 effects, automation on every control and loudness meters. **Auto mix** sets one up for you, in five sounds or like the original
- **New** Studio exports the mix, the vocals and beat, folders or every track as WAV, AIFF or MP3, at the loudness you pick
- **New** Studio has Cut, Slip, Mute, Erase and Draw tools, sections, crossfades, swells and echoes, versions and templates, and a list of every step you can undo. It finds the tempo and key, and says which takes are empty, copies or false starts
- **New** On an iPad, press and hold opens the same menus as a right-click
- **Improve** Pages show their last answer at once and the fresh one when it comes. When the site is slow or down, Discography, Home and the other pages keep working from what this device has, and the player waits and carries on by itself once the site is back
- **Improve** Dialogs work from the keyboard: they take the focus, Tab stays inside, and closing goes back to where you were. Moving with Tab outlines the button you're on
- **Improve** The player fits small windows: the player bar no longer runs off the edge beside a docked menu, and Files, Group buys, Statistics and the games' tabs lay themselves out for it
- **Improve** First visits show placeholders where the songs will be instead of a spinner
- **Improve** Questions such as "Delete this playlist?" are asked in the player's own dialog instead of the browser's
- **Improve** Sliders, date fields, checkboxes and lists of choices have the app's look, and volume sliders show how far they're up
- **Improve** Your profile, Statistics, games and the Files toolbar are tidier
- **Improve** Light skins: colored text is darker and readable, and text on the accent color picks black or white by itself
- **Improve** Studio stays smooth with sessions that are hours long, and has a new first page, a guide and a searchable list of its keys
- **Improve** Songs taken out of a playlist, deleted folders and deleted skins can be brought back with Undo. Clearing the 999 FM chat asks first
- **Improve** Menus: clicking a row no longer closes the submenu that hovering opened, and Enter goes into it
- **Improve** Playlists without a cover show four different covers, or one, never the same one four times
- **Improve** The song web, Juice Lore and Contribute come back the way you left them.
- **New** The terminal has `desktop lens` and `desktop effects`
- **Improve** The Fisheye lyric style is now called **JWA Lyrics**. If you use it, it stays picked, with the font you chose
- **Improve** JWA Lyrics is the default lyric style. If you were on Karaoke, the old default, you're moved over once: pick Karaoke again and it stays
- **Improve** JWA Lyrics: the lens follows the song. Quiet parts are flat, loud ones bulge, and when the song drops the words on screen swell out into the lens. **Lens** (Settings → Desktop, or Customize lyrics in WRLD) keeps it flat or always round
- **Improve** JWA Lyrics: phrases are laid out in more ways than one centered stack: lined up on one side, one large word with the rest small around it, rows of equal width, or a word or two filling the space. A hook looks the same every time
- **Improve** JWA Lyrics: fewer words act out what they say, with time between them. **Word effects** brings them all back, or turns them off
- **Improve** Synced lyrics: a repeated chorus no longer needs a stamp of its own. Where a part is sung again and already has rough times, it's timed along as you time the first one, and tapping goes on after it. Stamp its start if it comes in earlier or later. A part with no times yet still needs that one stamp
- **Fix** Deleting or leaving a playlist asks first
- **Fix** The song web's names no longer lie on top of each other
- **Fix** Studio: a take from a recording that was cut short no longer shows as hours long, an imported file that went missing can be imported again, and shortcuts no longer type into a track's name
- **Fix** Long lists of choices stay inside the window
- **Fix** Liked Songs opened from Playlists has one back arrow instead of two
- **Fix** Reviewing edits: only the words that changed are marked, an empty field no longer looks crossed out, and a queue that didn't load no longer says there is nothing to review
- **Fix** Discography's song counts no longer stay a gray bar when the site can't be reached
- **Fix** A news article or a folder opened from far down a list no longer opens far down too
- **Fix** Resetting a song's personal cover or name is no longer undone by the next sync
- **Fix** Now Playing takes its colors from the cover for songs with an era's cover, which is most of them
- **Improve** Long grids of covers, snippets and people scroll more smoothly
- **New** **Vocals** in the equalizer: play just the beat (vocals taken out) or just the vocals (beat taken out), with a strength slider. It works on what is mixed to the centre of a stereo song, so mono files can't be split. The terminal has `eq vocals [off|remove|only] [strength]`, `set vocals` and `set vocals-strength`
- **New** **999 FM chat**: a live chat beside the radio. In WRLD, a 999 FM card joins the widgets while the radio is on, showing how many people are listening, with a Radio side (vote to skip or queue, suggest the next song, up next) and a Chat side; drag it anywhere, fold it to its header, or turn it off in Settings → Lyrics & WRLD. The old WRLD style's 999 FM panel gets a Chat tab. No account needed: pick a name and talk. Signed in, your lines carry your username and a verified mark. Admins can turn the whole chat off in one click, or just guests (people without an account) so signed-in listeners keep talking, and can clear it, delete lines and ban people. The terminal has `fmchat` and, for admins, `fmmod`
- **Improve** 999 FM votes: when a vote ends, listeners get a short note saying whether it passed, with the tally. On WRLD the vote card now pops up whenever the 999 FM card isn't showing the vote (folded, on Chat, or turned off); before, WRLD's default layout showed no vote at all
- **Fix** A song set to play a preferred version (its session, say) starts as that version, instead of playing the playlist's copy for a few seconds and then switching
- **Fix** Switching to Playlists with a big playlist open no longer freezes the app for a second or two in the compact and grid layouts, which now only draw the rows on screen, like the list layout
- **New** **Desktop**, in Settings → Desktop: the lyric styles, an Edge light and the widgets for the WRLD tab, following what you play. Everything starts off
  - **Widgets in WRLD**: the player, playlist and clock inside the WRLD tab, over the visualizer, from the toolbar's Widgets button or Layout → Widgets in the visualizer settings. Drag them about the tab; each can be left out in Settings → Desktop
  - **Lyric styles** for the WRLD tab: JWA Lyrics, Spread, Karaoke, Typewriter, Neon, Echo, Glitch and Cinema, sung word by word, each in a font of your choice, with a note through instrumental breaks
  - An **Edge light** for the WRLD tab: any of the 22 lights round its edges, over the visualizer or on its own with the visualizer off, in your colors or the cover's
  - Browse every light and every lyric style playing live before picking one; hotkeys and a `desktop` terminal command reach all of it
- **New** Browse every WRLD visualizer, classic and shader, playing live before picking one, from the visualizer settings
- **New** An Edge light can play round the edges on top of any classic or shader WRLD visualizer: Edge on top in the visualizer settings, or `set viz-edge` in the terminal
- **Change** WRLD's Cover Flow layout is gone: its queue cards, clock and controls are the player and clock widgets now, in WRLD's Widgets layout. A saved Cover Flow opens as Aurora
- **New** **Chat message search** across DMs and servers (encrypted DMs are searched on your device), with filters like `from:`, `mentions:`, `in:`, `has:`, `before:`/`after:`, negation and exact phrases. Ctrl+F opens it from any room, and the terminal can `grep` chat history
- **New** **Beta admin tab**: admins can manage beta access codes and publish, toggle or delete beta builds (also via the terminal's `beta` command)
- **New** Chat attachments upload with a progress bar and can be cancelled from the Transfers panel
- **New** The admin Feedback tab can hide duplicate crash reports
- **New** **Notifications**: a notification area that keeps the chat messages, news posts, announcements, device alerts and app notices that popped up, grouped by day, with a badge for new ones. Click one to go to its chat room or post. Opens from the Notifications button in the side menu (it can be moved or hidden like the others), the bell on mobile Home, or the terminal's `notifications` command. Kept on this device for 30 days; signing out clears the chat ones
- **Improve** Tracker fields are reordered by dragging instead of up/down buttons
- **Improve** Profiles show their cached copy straight away while fresh data loads in the background
- **Improve** Song lists skip fields they don't show (like lyrics), so they load faster
- **Improve** Larger cover art on track pages
- **Fix** Running a browser page translator over the site no longer crashes views
- **Fix** Playback no longer stops by itself after a dead spot in the connection, a stalled radio pick, or the browser resuming audio after a call; songs that keep failing are skipped instead of stopping the queue, and pressing play after a "Couldn't play" retries properly
- **Fix** On phones, the next song starts with the screen off or the app in the background: it loads during the last 30 seconds of the current song and takes over the moment that one ends, instead of downloading only after the music has stopped. Playback that stalls on a bad connection also resumes on its own again, instead of waiting until the app is opened
- **Fix** Synced lyrics: a chorus you timed before closing the dialog still fills in its repeats when you open it again
- **Fix** Synced lyrics: nudging the start of a filled in chorus takes the rest of it along. Only the first word used to move, so a chorus stamped a little late stayed late. One that's already off moves into place once you've timed words on both sides of it
- **Fix** Synced lyrics: **Fill repeats** fills in a repeated chorus when you only corrected some of the words the first time round. It used to need every word stamped. A repeat whose first word you had already stamped fills in too when you stamp it again

---

## [2.3.2] — 2026-10-11

- **New** **Customisable Tracker**: choose which fields appear in the song list and the detail panel, and in what order
- **New** **API keys**: create and revoke personal API keys in Settings or from the terminal
- **New** **Embed lyrics and cover in downloads**: a setting that writes the song's lyrics (plain and synced) and your personal cover into downloaded MP3s
- **New** Comp proposals can be marked as a **new leak**, with a badge in review queues and a toggle on pending proposals
- **New** **Feedback tab** in the admin console
- **New** Admins can approve or deny proposals directly from the proposal cards on a user's profile
- **New** Admin CDN nodes tab: upload node binaries with a progress bar, plus a world map of nodes, country chips and node locations
- **New** The Download page lists CDN node binaries
- **New** Drag the pill nav to any edge of the window
- **New** Group chats show stacked member avatars in the chat rail
- **New** A Copy link button on news articles
- **New** Transfers in the mobile More sheet, so staged proposals are reachable on phones
- **New** ZIP downloads show a progress bar on mobile, including a byte-based one for folders in Files
- **Improve** Previous now works in radio/shuffle mode, stepping back through what the radio played
- **Improve** Playback recovers more reliably when a stream stalls, and every menu now uses one shared design
- **Improve** API server settings moved to their own Developer section
- **Improve** Auto-report and feedback settings moved, and nav settings sync across devices
- **Improve** The Home page uses the full window width
- **Improve** The Games switcher sits below the top pill, and the pill nav is hidden on phones
- **Improve** Settings and staff-only tabs preload in the background
- **Change** Credits moved from Settings → About to the Thank you page
- **Change** The Pill nav style keeps auto-hide turned off
- **Fix** Downloads on mobile Chrome are no longer blocked as pop-ups
- **Fix** Opening a submenu no longer blanks the screen
- **Fix** Copy link on news posts
- **Fix** Broken CDN node binary download links
- **Fix** Fewer duplicate requests on the profile page and when switching channels
- **Fix** Display names missing from the terminal's user search

---

## [2.1.0] — 2026-10-08

The biggest update yet: everything built on the `web-dev` branch over six weeks.

**Chat**
- End-to-end encrypted servers, channels and DMs, with roles, permissions, public servers you can browse and join, and moderation (timeouts, bans, site-wide restrictions)
- Reorder servers, DMs and channels by dragging; pin, mute and delete chats
- Discord-style replies, right-click message options, and Up arrow to edit your last message
- GIF picker with favourites synced across devices, link preview cards in channels (never in DMs), `@` mentions and `@everyone`
- Desktop notifications, an in-app banner and a choice of sounds
- Opt-in "now playing" on your profile and in chat, with switches to hide your presence and read receipts
- Mute a person in shared channels
- Share songs, playlists, news, lyric cards and themes into chat, and forward messages
- Slash commands with autocomplete and hints, including `/song`, `/search`, `/np`, `/seen`, `/changelog`, `/broadcast`, `/theme`, `/sharetheme`, `/feedback`, `/info`, `/kick`, `/mute`, and `/promote` / `/demote` / `/role` / `/allow` / `/disallow`. Command results show as cards, and `-s` posts them to the room
- Chat keys shared across your own devices, with passphrase-protected export and import

**Terminal**
- A Linux-style terminal page (Ctrl+`, or the `>_` button in a chat header) that runs every chat command and drives the rest of the app: playback and the queue, playlists, any setting, opening pages, and the admin review queues
- `cd`/`ls` through channels, DMs and the Files tree, with `cat`, `head`, `tail`, `grep`, `tree`, `du`, `get` (downloads a file, or a folder as a ZIP), and a `nano` editor
- Pipes, history search (Ctrl+R), aliases, `!!`, tab completion, "did you mean", `watch`, `source`, themes, and toys like `neofetch`, `cowsay`, `matrix` and `karaoke`
- A standalone command-line version, available on npm and apt

**Accounts and profiles**
- Create an account with a username and password, with two-factor auth as its own step and sign-in approval from another device
- All app settings sync across devices
- Public profiles with a bio, privacy settings, donor status and custom avatars
- Tier lists saved to your account: several lists, album and era pools, and public sharing on your profile
- Donor cloud storage: My files, donor playlists, in-app playback, and managing your own CDN nodes

**Player, lyrics and WRLD**
- Audio-reactive visualizers in WRLD (corona, ripples, lightning), smoother dragging, a theme-background toggle, and changing the cover by right-clicking the art
- Shareable lyrics image cards: pick lines, font, colour and your own background, then copy it
- Lyrics size, alignment, blur and colour options on desktop, and lyric phrase highlighting
- Exclude versions of a song from shuffle, search the queue, and double-click to play in the Tracker
- Queue reshuffle, full era names, and a lyrics panel that collapses when there are none (Shift+L toggles it)

**Home, library and sharing**
- Desktop Home is a landing page with recent tracks, a news rail, your playlists, albums, catalogue totals and 999 FM quick-tune. Phones get their own Home tab and a More menu, and you choose which sections show
- Track pages with social preview cards (including playable video embeds), plus previews for profiles, playlists and news
- Shareable playlist and news links, and playlist export to JSON or M3U
- Drag playlists onto each other to make a folder, and press-and-hold to select several songs
- Statistics page with catalogue breakdowns, site-wide play stats and an era timeline, linking into the Tracker

**Files**
- Drag and drop to reorganise (staged as one batch), drag files or folders in from your computer to upload, and right-click empty space to refresh, upload or make a folder
- Your pending proposals show as placeholder entries
- Large comp uploads are sent in chunks
- Multi-file, folder, playlist and Tracker downloads arrive as one ZIP built in the browser
- Optional distributed CDN downloads (off by default)

**Staff tools**
- Song editor: BPM and Key fields, a date picker, and a lyrics sync tool
- Session-edit links on recording-session Tracker entries, with a manual override
- Albums and Eras admin tabs
- Cancel all pending comp uploads, video previews on comp proposals, and review actions that update the list immediately

**Interface**
- Settings is a full page with a separate Preferences tab
- Auto-hiding nav; hidden tabs stay reachable from a More menu, and Games is hidden by default
- Playlist hero backdrop toggle, with a version for light skins
- Song modals on phones are full-height bottom sheets you can swipe away
- Thank You page for donors and a dismissible donation notice
- Terms and Privacy updated for settings sync and the GIF picker

---

## [2.0.9] — 2026-08-21

- **New** **Docked modals**: dialogs dock into a pill at the top of the window, where they can stack, lock and resize, and reopen without losing what you typed
- **New** Playlist folders sync to your account
- **Improve** Multi-select (with Ctrl+A) works the same way in Files and the Tracker
- **Improve** Menus always fit on screen, including their submenus
- **Improve** News shows the last loaded posts instantly when you switch channels
- **Improve** Song preferences, listening history and folders sync in one request instead of three

---

## [2.0.8] — 2026-08-20

- Documentation only

---

## [2.0.7] — 2026-08-20

- Release tooling only

---

## [2.0.6] — 2026-08-20

- **New** **Channels**: Files can switch between file channels, with per-channel editor, contributor and manager roles, and a Channels admin tab
- **New** **Era covers**: replace the API's shared placeholder cover for an entire era with one of your own
- **New** **Volume boost** up to 200% in the equalizer
- **New** Search in the queue and play history
- **New** A separate News role, so non-admins can post and edit their own news
- **New** A search box in Settings that jumps to the matching option, and a channel switcher on the staff profile
- **Improve** Redesigned changes feed, grouped by day
- **Fix** Settings on phones opens as a full page

---

## [2.0.5] — 2026-08-19

- **Improve** Playlist quick view: opening one closes any open folder, and its tracks have the full right-click menu

---

## [2.0.3] — 2026-08-18

- Release tooling only

---

## [2.0.2] — 2026-08-18

- **New** Previews of the proposed file on comp proposals

---

## [2.0.1] — 2026-08-17

- **Fix** Playlist grid quick view, equalizer and tier list fixes

---

## [2.0.0] — 2026-08-17

- **New** **Tier List**: rank songs into tiers by dragging them into rows
- **New** **A-B loop**: set two points in a track and loop between them
- **New** Link several songs into one version group in one click from bulk edit

---

## [1.21.4] — 2026-08-17

- **New** Clicking a playlist in the grid opens a quick view underneath it instead of a new page

---

## [1.21.3] — 2026-08-16

- **Improve** Last.fm no longer scrobbles folder names as album titles for file-browser tracks
- **Fix** A menu loop that could freeze the Playlists page

---

## [1.21.2] — 2026-08-15

- **Improve** WRLD follows your skin's colours on the theme background, including light skins
- **Fix** Server-graded Heardle rounds could pick an answer you couldn't type in
- **Fix** Editing songs from a playlist loads their full details first

---

## [1.21.1] — 2026-08-14

- **Fix** The editor and Song Info now use a song's real title instead of sometimes showing an alias
- **Fix** A proposal can't be submitted twice by accident

---

## [1.21.0] — 2026-08-14

- **New** Set a version title for several songs at once in bulk edit
- **Change** Opening a playlist folder expands it in place instead of navigating away

---

## [1.20.17] — 2026-08-14

- **New** Field search in the Tracker, such as `artists:"Juice WRLD"`, with a syntax help popover
- **New** Autocomplete for album, credits, recording location and leak type in the song editor
- **New** Ctrl+A selects every visible song in the Tracker

---

## [1.20.16] — 2026-08-13

- **New** Drag a playlist onto a folder to move it in; folders show a mosaic of their playlists
- **Change** Released songs keep their official artwork instead of rotating suggested covers

---

## [1.20.15] — 2026-08-13

- **New** The Download page offers the Android app
- **Fix** Heardle reveal cards show the song's cover again
- **Fix** Compact playlist view numbering and sorting

---

## [1.20.14] — 2026-08-12

- **New** Play button on grouped rows in compact view
- **Improve** A playlist's sort is remembered when you switch tabs

---

## [1.20.13] — 2026-08-12

- **New** On-screen keyboard for Wordle that tracks which letters are ruled out
- **Improve** Daily and practice rounds of Heardle and Wordle are saved separately, and the Games tab reopens on the last game you played

---

## [1.20.12] — 2026-08-12

- **New** **Wordle**, alongside Heardle in a new **Games** tab

---

## [1.20.11] — 2026-08-12

- **New** Era and Category columns in playlists

---

## [1.20.10] — 2026-08-12

- **Improve** Shuffling a compact playlist picks by song, so songs with several versions aren't over-represented

---

## [1.20.9] — 2026-08-11

- **Improve** Retitling a song that shares a version group splits it into its own group instead of renaming every linked song
- **Improve** Ad-libs in lyrics are shown dimmer
- **Fix** The previous song's cover staying on screen after a track change
- **Fix** A tab left open across a site update reloads instead of erroring
