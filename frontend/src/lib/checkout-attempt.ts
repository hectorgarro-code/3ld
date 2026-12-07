const STORAGE_KEY = '3ld_checkout_intentos'
const MAX_AGE = 24 * 60 * 60 * 1000

interface Attempt { key: string; createdAt: number }
const attempts: Record<string, Attempt> = {}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function readAttempts(): Record<string, Attempt> {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {} } catch { return {} }
}

function saveAttempts(saved: Record<string, Attempt>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)) } catch { /* In-memory retries stay available. */ }
}

export async function getCheckoutKey(draft: object) {
  const input = JSON.stringify(draft)
  const canPersist = !!crypto.subtle
  // Keep a fingerprint, without persisting the form fields.
  const signature = canPersist ? hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)))) : input
  const getOrCreate = () => {
    const stored = canPersist ? readAttempts() : {}
    const existing = stored[signature] || attempts[signature]
    const now = Date.now()
    if (existing && now - existing.createdAt < MAX_AGE && /^[a-f0-9]{64}$/.test(existing.key)) {
      return existing.key
    }
    const attempt = { key: hex(crypto.getRandomValues(new Uint8Array(32))), createdAt: now }
    attempts[signature] = attempt
    if (canPersist) {
      const recent = Object.fromEntries(Object.entries(stored).filter(([, saved]) => saved && now - saved.createdAt < MAX_AGE))
      saveAttempts({ ...recent, [signature]: attempt })
    }
    return attempt.key
  }
  // Coordinate two tabs starting the same checkout at the same time.
  return navigator.locks ? navigator.locks.request(STORAGE_KEY, getOrCreate) : getOrCreate()
}

export function finishCheckout(key?: string) {
  if (!key) return
  const forget = () => {
    for (const [signature, attempt] of Object.entries(attempts)) {
      if (attempt.key === key) delete attempts[signature]
    }
    saveAttempts(Object.fromEntries(Object.entries(readAttempts()).filter(([, attempt]) => attempt?.key !== key)))
  }
  if (navigator.locks) void navigator.locks.request(STORAGE_KEY, forget)
  else forget()
}
