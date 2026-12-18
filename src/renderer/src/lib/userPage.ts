import { useStore } from '../store/useStore'

/** Opens someone's public profile (/u/<id>). */
export function openUserPage(userId: number): void {
  if (!(userId > 0)) return
  useStore.getState().openPublicProfile(userId)
}
