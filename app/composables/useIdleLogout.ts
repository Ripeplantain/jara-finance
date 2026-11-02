import { authClient } from '~/lib/auth-client'

/** Fifteen minutes: long enough not to punish reading a statement, short enough for a shared phone. */
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000

const STORAGE_KEY = 'jara-last-activity'
const CHECK_EVERY_MS = 15 * 1000
const WRITE_EVERY_MS = 5 * 1000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const

/**
 * Signs the user out after a stretch with no input.
 *
 * Mount it once, in the signed-in layout. The last-activity time is a
 * timestamp compared on an interval rather than one long `setTimeout`, because
 * browsers throttle timers in background tabs and a sleeping laptop never fires
 * them at all; the check also runs when the tab becomes visible again.
 *
 * The timestamp is mirrored to `localStorage` so activity in one tab keeps the
 * others alive; once it goes stale every tab signs itself out within one check
 * interval. This is a convenience for unattended devices, not a security
 * boundary: the session itself still lives for 30 days server-side until
 * `signOut` revokes it.
 */
export function useIdleLogout(timeoutMs = IDLE_TIMEOUT_MS) {
  const { refresh } = useCurrentUser()
  const route = useRoute()
  let lastActivity = Date.now()
  let lastWrite = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let signingOut = false

  function readShared() {
    try {
      return Number(localStorage.getItem(STORAGE_KEY)) || 0
    } catch {
      return 0
    }
  }

  function markActive() {
    const now = Date.now()
    // Input after a long gap (a laptop waking from sleep, with the tab still
    // visible) must not count as activity: the timeout already elapsed.
    if (now - Math.max(lastActivity, readShared()) >= timeoutMs) {
      void check()
      return
    }
    lastActivity = now
    // Scroll and pointer events are chatty; storage only needs coarse updates.
    if (now - lastWrite < WRITE_EVERY_MS) return
    lastWrite = now
    try {
      localStorage.setItem(STORAGE_KEY, String(now))
    } catch {
      // Private mode or blocked storage: this tab still tracks its own activity.
    }
  }

  async function check() {
    if (signingOut) return
    const latest = Math.max(lastActivity, readShared())
    if (Date.now() - latest < timeoutMs) return
    signingOut = true
    try {
      const { error } = await authClient.signOut()
      if (error) throw new Error(error.message)
    } catch {
      // The session is still live. Redirecting now would just bounce back to
      // the dashboard, so stay put and retry on the next check.
      signingOut = false
      return
    }
    await refresh().catch(() => undefined)
    await navigateTo({
      path: '/login',
      query: { reason: 'idle', redirect: route.fullPath === '/' ? undefined : route.fullPath }
    })
  }

  function onVisible() {
    if (document.visibilityState === 'visible') void check()
  }

  onMounted(() => {
    markActive()
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, markActive, { passive: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    timer = setInterval(check, CHECK_EVERY_MS)
  })

  onBeforeUnmount(() => {
    for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, markActive)
    document.removeEventListener('visibilitychange', onVisible)
    clearInterval(timer)
  })
}
