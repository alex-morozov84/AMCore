import type { QueryClient } from '@tanstack/react-query'

import { readSessionChange } from '@/shared/api/portal-session-marker'

import 'client-only'

interface Episode {
  marker: ReturnType<typeof readSessionChange>
  until: number
  attempted: boolean
  page?: string
  mount?: symbol
  browser?: WeakRef<Error>
  manual?: boolean
  confirmation?: { response: Error; seconds?: number }
  onPage?: () => void
  onBrowser?: () => void
}

// A refusal can move from a page into its layout during refresh. Keep only the
// budget and refusal identity for that QueryClient, never a copy of user data.
const episodes = new WeakMap<QueryClient, Episode>()

export function endSessionWait(client: QueryClient, browserOnly = false) {
  const episode = episodes.get(client)
  if (browserOnly && episode?.page) {
    episode.confirmation = undefined
    return
  }
  episodes.delete(client)
}

export function startSessionWait(client: QueryClient, response: string | Error, seconds: number) {
  const marker = readSessionChange()
  const previous = episodes.get(client)
  const episode: Episode =
    previous && previous.marker === marker ? previous : { marker, until: 0, attempted: false }
  if (
    response !== episode.page &&
    response !== episode.browser?.deref() &&
    response !== episode.confirmation?.response
  ) {
    episode.manual ||= seconds > 5
    episode.until = Math.max(episode.until, Date.now() + Math.max(1, seconds) * 1000)
    if (typeof response === 'string') episode.page = response
    else episode.browser = new WeakRef(response)
  }
  episodes.set(client, episode)
  return {
    episode,
    current: () => episodes.get(client) === episode && marker === readSessionChange(),
  }
}

export function getSessionConfirmation(client: QueryClient) {
  const episode = episodes.get(client)
  return episode?.marker === readSessionChange() ? episode?.confirmation : undefined
}

export function rememberSessionConfirmation(
  client: QueryClient,
  seconds?: number,
  queryRefusal?: Error
) {
  const response = new Error('Session admission rate limited')
  const { episode } = startSessionWait(client, queryRefusal ?? response, seconds ?? 1)
  episode.confirmation = { response, seconds }
  return episode.confirmation
}
