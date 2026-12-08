// Facts about a song that live outside its /songs/ row, for the Tracker's
// `is:liked` and `has:groupbuy` (trackerSearch.ts). The store and the group
// buys loader fill these in, so the search code asks without importing
// either (the same arrangement as grailsApi's lookups). No imports.

let likedIds: ReadonlySet<number> = new Set()
let groupBuyIds: ReadonlySet<number> | null = null

/** Song ids you've liked (the store calls this when `likedTrackIds` changes). */
export function setLikedSongIds(ids: ReadonlySet<number>): void { likedIds = ids }
export const isSongLiked = (songId: number): boolean => likedIds.has(songId)

/** Song ids that have a group buy, or null until they've been loaded. */
export function setGroupBuySongIds(ids: ReadonlySet<number> | null): void { groupBuyIds = ids }
export const groupBuySongIdsLoaded = (): boolean => groupBuyIds != null
export const songHasGroupBuy = (songId: number): boolean => groupBuyIds?.has(songId) ?? false
