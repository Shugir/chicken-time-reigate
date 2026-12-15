/**
 * Holds Chrome/Edge's `beforeinstallprompt` event so an "Install App" button rendered
 * later (a footer link, a sidebar button) can still trigger the one-tap install.
 * Attached once from the root layout, before any page decides to show the button.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
let attached = false
const listeners = new Set<() => void>()

const emit = () => listeners.forEach((l) => l())

export function listenForInstallPrompt(win: Window = window): void {
  if (attached) return
  attached = true
  win.addEventListener('beforeinstallprompt', (e) => {
    // Keep Chrome's own mini-infobar quiet; our button offers the same prompt.
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  win.addEventListener('appinstalled', () => {
    deferred = null
    emit()
  })
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function hasInstallPrompt(): boolean {
  return deferred !== null
}

/** Shows the browser's install dialog. The event is single-use, so it is dropped after. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferred
  if (!event) return 'unavailable'
  deferred = null
  emit()
  try {
    await event.prompt()
    return (await event.userChoice).outcome
  } catch {
    return 'unavailable'
  }
}
