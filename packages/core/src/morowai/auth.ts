import {
  MOROW_BASE_URL,
  MOROW_TOKEN_REFRESH_SKEW_MS,
  morowHeaders,
  normalizeTier,
} from "./config.js"
import {
  clearCredential,
  readCredential,
  writeCredential,
  type MorowCredential,
  type MorowUser,
} from "./store.js"

export interface MorowQuotaWindow {
  readonly limit: number
  readonly used: number
  readonly remaining: number
  readonly reset_at: number
}

/** Strict SkyCode account quota payload: ONLY 5-hour and weekly windows. */
export interface MorowAccountView {
  readonly authenticated: boolean
  readonly mode?: "session" | "api_key"
  readonly user?: MorowUser
  readonly quota?: {
    readonly five_hour: MorowQuotaWindow
    readonly week: MorowQuotaWindow
  }
}

let refreshInFlight: Promise<MorowCredential | undefined> | undefined

export class MorowAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "MorowAuthError"
  }
}

export async function startBrowserAuth(deviceName = "SkyCode Desktop"): Promise<{
  id: string
  url: string
  expires_in: number
  interval: number
}> {
  const platform =
    process.platform === "darwin" ? "macOS" : process.platform === "win32" ? "Windows" : "Linux"
  const res = await fetch(`${MOROW_BASE_URL}/cli/auth/start`, {
    method: "POST",
    headers: morowHeaders(undefined, { "Content-Type": "application/json" }),
    body: JSON.stringify({ platform: `${platform} (${process.arch})`, device_name: deviceName }),
  })
  if (!res.ok) {
    throw new MorowAuthError(res.status, "auth_start_failed", `Failed to start morowAI login (HTTP ${res.status})`)
  }
  return (await res.json()) as { id: string; url: string; expires_in: number; interval: number }
}

export async function pollBrowserAuth(id: string): Promise<
  | { status: "pending" }
  | { status: "expired" }
  | { status: "approved"; user: MorowUser }
> {
  const res = await fetch(`${MOROW_BASE_URL}/cli/auth/poll`, {
    method: "POST",
    headers: morowHeaders(undefined, { "Content-Type": "application/json" }),
    body: JSON.stringify({ id }),
  })
  if (!res.ok) {
    throw new MorowAuthError(res.status, "auth_poll_failed", `Failed to poll morowAI login (HTTP ${res.status})`)
  }
  const data = (await res.json()) as {
    status: string
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
  }
  if (data.status === "pending") return { status: "pending" }
  if (data.status !== "approved" || !data.access_token || !data.refresh_token) {
    return { status: "expired" }
  }
  const expiresAt = Date.now() + (data.expires_in ?? 900) * 1000
  const cred: MorowCredential = {
    mode: "session",
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
  }
  writeCredential(cred)
  const user = await fetchMeWithToken(data.access_token)
  writeCredential({ ...cred, user })
  return { status: "approved", user }
}

export async function loginWithApiKey(rawKey: string): Promise<MorowUser> {
  const apiKey = rawKey.trim()
  if (!apiKey.startsWith("sk-morow-")) {
    throw new MorowAuthError(400, "invalid_api_key", "API-ключ morowAI должен начинаться с sk-morow-")
  }
  const user = await fetchMeWithToken(apiKey)
  writeCredential({ mode: "api_key", apiKey, user })
  return user
}

export async function fetchMeWithToken(token: string): Promise<MorowUser> {
  const res = await fetch(`${MOROW_BASE_URL}/me`, {
    headers: morowHeaders(token),
    signal: AbortSignal.timeout(10_000),
  })
  if (res.status === 401) {
    throw new MorowAuthError(401, "unauthorized", "Сессия или API-ключ morowAI недействительны")
  }
  if (!res.ok) {
    throw new MorowAuthError(res.status, "me_failed", `Ошибка получения профиля morowAI (HTTP ${res.status})`)
  }
  const data = (await res.json()) as Record<string, unknown>
  return {
    user_id: String(data.user_id ?? ""),
    email: String(data.email ?? ""),
    name: String(data.name ?? ""),
    avatar: typeof data.avatar === "string" ? data.avatar : null,
    email_verified: Boolean(data.email_verified),
    tier: normalizeTier(typeof data.tier === "string" ? data.tier : "free"),
    context: typeof data.context === "number" ? data.context : 128_000,
    rpm: typeof data.rpm === "number" ? data.rpm : 20,
  }
}

/** Single-flight refresh: morowAI rotates refresh_token atomically on every call. */
export async function refreshSessionToken(): Promise<MorowCredential | undefined> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = (async () => {
    const current = readCredential()
    if (!current || current.mode !== "session" || !current.refreshToken) return undefined
    const res = await fetch(`${MOROW_BASE_URL}/cli/auth/refresh`, {
      method: "POST",
      headers: morowHeaders(undefined, { "Content-Type": "application/json" }),
      body: JSON.stringify({ refresh_token: current.refreshToken }),
    })
    if (!res.ok) return undefined
    const data = (await res.json()) as {
      ok?: boolean
      access_token?: string
      refresh_token?: string
      expires_in?: number
    }
    if (!data.access_token || !data.refresh_token) {
      clearCredential()
      return undefined
    }
    const updated: MorowCredential = {
      ...current,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
    }
    writeCredential(updated)
    return updated
  })().finally(() => {
    refreshInFlight = undefined
  })
  return refreshInFlight
}

export async function getValidBearerToken(forceRefresh = false): Promise<string | undefined> {
  const cred = readCredential()
  if (!cred) return undefined
  if (cred.mode === "api_key") return cred.apiKey
  const expiresAt = cred.expiresAt ?? 0
  if (forceRefresh || !cred.accessToken || Date.now() >= expiresAt - MOROW_TOKEN_REFRESH_SKEW_MS) {
    const refreshed = await refreshSessionToken()
    return refreshed?.accessToken
  }
  return cred.accessToken
}

export async function fetchAuthorized(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getValidBearerToken(false)
  if (!token) throw new MorowAuthError(401, "not_authenticated", "Выполните вход в morowAI")
  const mergeHeaders = (bearer: string) => {
    const headers = new Headers(init.headers)
    const defaults = morowHeaders(bearer)
    for (const [k, v] of Object.entries(defaults)) {
      if (k === "Authorization" || !headers.has(k)) headers.set(k, v)
    }
    return headers
  }
  const first = await fetch(url, { ...init, headers: mergeHeaders(token) })
  if (first.status !== 401) return first
  const cred = readCredential()
  if (cred?.mode !== "session") return first
  const refreshed = await getValidBearerToken(true)
  if (!refreshed) return first
  return fetch(url, { ...init, headers: mergeHeaders(refreshed) })
}

export async function getAccountView(): Promise<MorowAccountView> {
  const cred = readCredential()
  if (!cred) return { authenticated: false }
  const token = await getValidBearerToken(false)
  if (!token) return { authenticated: false }
  try {
    const user = await fetchMeWithToken(token)
    const latest = readCredential()
    if (latest) writeCredential({ ...latest, user })
    const quotaRes = await fetchAuthorized(`${MOROW_BASE_URL}/me/quota`, { signal: AbortSignal.timeout(10_000) })
    if (!quotaRes.ok) {
      return { authenticated: true, mode: cred.mode, user }
    }
    const q = (await quotaRes.json()) as {
      windows?: { five_hour?: MorowQuotaWindow; week?: MorowQuotaWindow }
    }
    const empty: MorowQuotaWindow = { limit: 0, used: 0, remaining: 0, reset_at: 0 }
    // Intentionally return ONLY five_hour and week windows (never 30-day month window).
    return {
      authenticated: true,
      mode: cred.mode,
      user,
      quota: {
        five_hour: q.windows?.five_hour ?? empty,
        week: q.windows?.week ?? empty,
      },
    }
  } catch (err) {
    if (err instanceof MorowAuthError && err.status === 401) return { authenticated: false }
    return { authenticated: true, mode: cred.mode, user: cred.user }
  }
}

export async function logout(): Promise<void> {
  const cred = readCredential()
  if (cred?.mode === "session") {
    try {
      const listRes = await fetchAuthorized(`${MOROW_BASE_URL}/me/sessions`)
      if (listRes.ok) {
        const data = (await listRes.json()) as { sessions?: Array<{ id: string; current?: boolean }> }
        const current = data.sessions?.find((s) => s.current)
        if (current?.id) {
          await fetchAuthorized(`${MOROW_BASE_URL}/me/sessions/${encodeURIComponent(current.id)}`, {
            method: "DELETE",
          })
        }
      }
    } catch {
      // Best-effort remote session revoke; always clear local credentials below.
    }
  }
  clearCredential()
}
