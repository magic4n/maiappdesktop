export const MOROW_BASE_URL = "https://ai.morow.lol"
export const MOROW_VERSION = process.env.SKYCODE_VERSION ?? "1.0.0"

export type MorowTier = "free" | "light" | "plus" | "pro" | "ultra"

const TIER_RANK: Record<MorowTier, number> = {
  free: 0,
  light: 1,
  plus: 2,
  pro: 3,
  ultra: 4,
}

export function normalizeTier(raw: string | undefined | null): MorowTier {
  const value = (raw ?? "free").toLowerCase()
  if (value === "light" || value === "plus" || value === "pro" || value === "ultra") return value
  return "free"
}

export function tierRank(tier: MorowTier | string | undefined | null): number {
  return TIER_RANK[normalizeTier(tier)]
}

export function isModelAvailableForTier(userTier: string | undefined | null, minTier: string | undefined | null): boolean {
  return tierRank(userTier) >= tierRank(minTier)
}

export function tierLabel(tier: string | undefined | null): string {
  switch (normalizeTier(tier)) {
    case "light":
      return "Light"
    case "plus":
      return "Plus"
    case "pro":
      return "Pro"
    case "ultra":
      return "Ultra"
    default:
      return "Free"
  }
}

export function userAgent(): string {
  const osName =
    process.platform === "darwin" ? "macOS" : process.platform === "win32" ? "Windows" : "Linux"
  return `maiDesktopApp/${MOROW_VERSION} (SkyCode; ${osName} ${process.arch})`
}

export function morowHeaders(token?: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": userAgent(),
    Accept: "application/json",
    ...extra,
  }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

export const MOROW_CACHE_REFRESH_MS = 15 * 60 * 1000
export const MOROW_TOKEN_REFRESH_SKEW_MS = 60 * 1000
