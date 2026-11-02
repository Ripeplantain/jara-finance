import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
vi.mock('~/lib/auth-client', () => ({ authClient: { signOut } }))

const { useIdleLogout, IDLE_TIMEOUT_MS } = await import('../../app/composables/useIdleLogout')

const MINUTE = 60_000

function setup(fullPath = '/budgets') {
  const mounted: Array<() => void> = []
  const unmounted: Array<() => void> = []
  const refresh = vi.fn().mockResolvedValue(undefined)
  const navigateTo = vi.fn().mockResolvedValue(undefined)
  const store = new Map<string, string>()
  const windowEvents = new Target()
  const documentEvents = new Target()

  vi.stubGlobal('onMounted', (fn: () => void) => mounted.push(fn))
  vi.stubGlobal('onBeforeUnmount', (fn: () => void) => unmounted.push(fn))
  vi.stubGlobal('useCurrentUser', () => ({ refresh }))
  vi.stubGlobal('useRoute', () => ({ fullPath }))
  vi.stubGlobal('navigateTo', navigateTo)
  vi.stubGlobal('window', windowEvents)
  vi.stubGlobal('document', Object.assign(documentEvents, { visibilityState: 'visible' }))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value)
  })

  useIdleLogout()
  mounted.forEach(fn => fn())
  return {
    refresh,
    navigateTo,
    store,
    windowEvents,
    documentEvents,
    unmount: () => unmounted.forEach(fn => fn())
  }
}

class Target {
  listeners = new Map<string, Set<() => void>>()
  addEventListener(name: string, fn: () => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set())
    this.listeners.get(name)!.add(fn)
  }

  removeEventListener(name: string, fn: () => void) {
    this.listeners.get(name)?.delete(fn)
  }

  emit(name: string) {
    this.listeners.get(name)?.forEach(fn => fn())
  }

  count() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0)
  }
}

describe('useIdleLogout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    signOut.mockReset().mockResolvedValue({ error: null })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('leaves an active user alone', async () => {
    const { windowEvents, navigateTo } = setup()
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(10 * MINUTE)
      windowEvents.emit('pointerdown')
    }
    expect(signOut).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('signs out after the idle timeout and returns to the page they were on', async () => {
    const { refresh, navigateTo } = setup('/budgets')
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS + 15_000)
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalled()
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/login',
      query: { reason: 'idle', redirect: '/budgets' }
    })
  })

  it('omits the redirect when idle on the dashboard', async () => {
    const { navigateTo } = setup('/')
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS + 15_000)
    expect(navigateTo).toHaveBeenCalledWith({
      path: '/login',
      query: { reason: 'idle', redirect: undefined }
    })
  })

  it('keeps a tab alive when another tab reports newer activity', async () => {
    const { store } = setup()
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS - MINUTE)
    store.set('jara-last-activity', String(Date.now()))
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('does not count input after a long gap as activity', async () => {
    const { windowEvents, navigateTo } = setup()
    // Laptop sleep: the clock jumps without the interval ever ticking.
    vi.setSystemTime(Date.now() + 2 * IDLE_TIMEOUT_MS)
    windowEvents.emit('keydown')
    await vi.advanceTimersByTimeAsync(0)
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalled()
  })

  it('checks when the tab becomes visible again', async () => {
    const { documentEvents } = setup()
    vi.setSystemTime(Date.now() + 2 * IDLE_TIMEOUT_MS)
    documentEvents.emit('visibilitychange')
    await vi.advanceTimersByTimeAsync(0)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('stays put and retries when sign-out returns an error', async () => {
    signOut.mockResolvedValueOnce({ error: { message: 'boom' } })
    const { navigateTo } = setup()
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS)
    expect(navigateTo).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(signOut).toHaveBeenCalledTimes(2)
    expect(navigateTo).toHaveBeenCalledTimes(1)
  })

  it('stays put and retries when sign-out throws', async () => {
    signOut.mockRejectedValueOnce(new Error('offline'))
    const { navigateTo } = setup()
    await vi.advanceTimersByTimeAsync(IDLE_TIMEOUT_MS)
    expect(navigateTo).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(navigateTo).toHaveBeenCalledTimes(1)
  })

  it('still tracks activity when storage is blocked', async () => {
    const { windowEvents } = setup()
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') }
    })
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    windowEvents.emit('pointerdown')
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('removes its listeners and stops checking on unmount', async () => {
    const { windowEvents, documentEvents, unmount } = setup()
    expect(windowEvents.count()).toBeGreaterThan(0)
    unmount()
    expect(windowEvents.count()).toBe(0)
    expect(documentEvents.count()).toBe(0)
    await vi.advanceTimersByTimeAsync(2 * IDLE_TIMEOUT_MS)
    expect(signOut).not.toHaveBeenCalled()
  })
})
