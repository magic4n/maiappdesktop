import { getAccountView } from "./auth.js"
import {
  isModelAvailableForTier,
  MOROW_BASE_URL,
  MOROW_CACHE_REFRESH_MS,
  morowHeaders,
  normalizeTier,
  tierLabel,
  type MorowTier,
} from "./config.js"
import {
  readCredential,
  readModelsCache,
  writeModelsCache,
  type MorowModelRecord,
} from "./store.js"

export interface MorowCatalogModel extends MorowModelRecord {
  readonly locked: boolean
  readonly min_tier_label: string
  readonly context_limit: number
}

export interface MorowCatalogSnapshot {
  readonly fetchedAt: number
  readonly offline: boolean
  readonly userTier: MorowTier
  readonly contextLimit: number
  readonly models: readonly MorowCatalogModel[]
}

let refreshTimer: ReturnType<typeof setInterval> | undefined
let lastSnapshot: MorowCatalogSnapshot | undefined
const listeners = new Set<() => void>()

function publish(snapshot: MorowCatalogSnapshot) {
  lastSnapshot = snapshot
  for (const listener of listeners) listener()
  return snapshot
}

export function subscribeModels(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function parseModelsPayload(payload: unknown): MorowModelRecord[] {
  const data = (payload as { data?: unknown })?.data
  if (!Array.isArray(data)) return []
  return data.flatMap((item): MorowModelRecord[] => {
    if (!item || typeof item !== "object") return []
    const row = item as Record<string, unknown>
    const id = typeof row.id === "string" ? row.id.trim() : ""
    if (!id) return []
    const reasoning = Array.isArray(row.reasoning)
      ? row.reasoning.filter((v): v is string => typeof v === "string" && v.length > 0)
      : ["off"]
    const defaultReasoning =
      typeof row.default_reasoning === "string" && reasoning.includes(row.default_reasoning)
        ? row.default_reasoning
        : (reasoning[0] ?? "off")
    return [
      {
        id,
        display_name: typeof row.display_name === "string" ? row.display_name : id,
        min_tier: normalizeTier(typeof row.min_tier === "string" ? row.min_tier : "free"),
        reasoning,
        default_reasoning: defaultReasoning,
        quota_multiplier: typeof row.quota_multiplier === "number" ? row.quota_multiplier : 1.0,
      },
    ]
  })
}

function buildSnapshot(
  records: readonly MorowModelRecord[],
  fetchedAt: number,
  offline: boolean,
  userTier: MorowTier,
  contextLimit: number,
): MorowCatalogSnapshot {
  return {
    fetchedAt,
    offline,
    userTier,
    contextLimit,
    models: records.map((m) => ({
      ...m,
      locked: !isModelAvailableForTier(userTier, m.min_tier),
      min_tier_label: tierLabel(m.min_tier),
      context_limit: contextLimit,
    })),
  }
}

export async function refreshModels(): Promise<MorowCatalogSnapshot> {
  const cred = readCredential()
  const cachedUser = cred?.user
  let userTier: MorowTier = cachedUser?.tier ?? "free"
  let contextLimit = cachedUser?.context ?? 128_000

  if (cred) {
    const account = await getAccountView()
    if (account.user) {
      userTier = account.user.tier
      contextLimit = account.user.context
    }
  }

  try {
    const res = await fetch(`${MOROW_BASE_URL}/v1/models`, {
      headers: morowHeaders(),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const records = parseModelsPayload(await res.json())
    const fetchedAt = Date.now()
    if (records.length > 0) writeModelsCache({ fetchedAt, models: records })
    const snapshot = buildSnapshot(records, fetchedAt, false, userTier, contextLimit)
    return publish(snapshot)
  } catch {
    const cached = readModelsCache()
    const snapshot = buildSnapshot(
      cached?.models ?? [],
      cached?.fetchedAt ?? 0,
      true,
      userTier,
      contextLimit,
    )
    return publish(snapshot)
  }
}

export function getCachedModelsSnapshot(): MorowCatalogSnapshot {
  if (lastSnapshot) return lastSnapshot
  const cached = readModelsCache()
  const user = readCredential()?.user
  return buildSnapshot(
    cached?.models ?? [],
    cached?.fetchedAt ?? 0,
    true,
    user?.tier ?? "free",
    user?.context ?? 128_000,
  )
}

export function startModelsAutoRefresh(): void {
  if (refreshTimer) return
  const refresh = () => {
    void refreshModels().catch((error: unknown) => console.warn("morowAI model refresh failed", error))
  }
  refresh()
  refreshTimer = setInterval(refresh, MOROW_CACHE_REFRESH_MS)
  if (typeof refreshTimer.unref === "function") refreshTimer.unref()
}

export function stopModelsAutoRefresh(): void {
  if (!refreshTimer) return
  clearInterval(refreshTimer)
  refreshTimer = undefined
}
