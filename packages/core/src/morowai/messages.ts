import { fetchAuthorized, MorowAuthError } from "./auth.js"
import { MOROW_BASE_URL, morowHeaders } from "./config.js"
import { getCachedModelsSnapshot } from "./models.js"

const SYSTEM_TAG_OPEN = "<skycode_system_instructions>"
const SYSTEM_TAG_CLOSE = "</skycode_system_instructions>"

function extractSystemText(system: unknown): string {
  if (typeof system === "string") return system.trim()
  if (!Array.isArray(system)) return ""
  return system
    .map((block) => {
      if (typeof block === "string") return block
      if (block && typeof block === "object" && "text" in block && typeof block.text === "string") {
        return block.text
      }
      return ""
    })
    .filter(Boolean)
    .join("\n\n")
    .trim()
}

/**
 * morowAI's backend (`/v1/messages`) overwrites the top-level `system` field with its server prompt.
 * To preserve SkyCode's agent instructions while keeping native `tools` and `tool_choice`, prepend
 * the instructions into the first `user` message as a structured Anthropic text block.
 */
export function injectSystemIntoFirstUserMessage(rawBody: Record<string, unknown>): Record<string, unknown> {
  const systemText = extractSystemText(rawBody.system)
  const { system: _dropped, ...rest } = rawBody
  if (!systemText) return rest

  const instructionBlock = {
    type: "text",
    text: `${SYSTEM_TAG_OPEN}\n${systemText}\n${SYSTEM_TAG_CLOSE}`,
  }

  const messages = Array.isArray(rest.messages) ? [...rest.messages] : []
  const firstUserIdx = messages.findIndex(
    (msg) => msg && typeof msg === "object" && (msg as { role?: unknown }).role === "user",
  )

  if (firstUserIdx === -1) {
    messages.unshift({ role: "user", content: [instructionBlock] })
    return { ...rest, messages }
  }

  const target = messages[firstUserIdx] as Record<string, unknown>
  const content = target.content
  const alreadyInjected =
    Array.isArray(content) &&
    content.some(
      (b) =>
        b &&
        typeof b === "object" &&
        typeof (b as { text?: unknown }).text === "string" &&
        (b as { text: string }).text.includes(SYSTEM_TAG_OPEN),
    )
  if (alreadyInjected) return { ...rest, messages }

  const nextContent =
    typeof content === "string"
      ? [instructionBlock, { type: "text", text: content }]
      : Array.isArray(content)
        ? [instructionBlock, ...content]
        : [instructionBlock]

  messages[firstUserIdx] = { ...target, content: nextContent }
  return { ...rest, messages }
}

export function resolveAllowedReasoning(modelID: string, requested?: string): string {
  const model = getCachedModelsSnapshot().models.find((m) => m.id === modelID)
  if (!model) return requested ?? "off"
  if (requested && model.reasoning.includes(requested)) return requested
  return model.default_reasoning
}

export function mapMorowError(status: number, bodyText: string): string {
  let code = ""
  let message = ""
  try {
    const parsed = JSON.parse(bodyText) as { error?: { type?: string; code?: string; message?: string } }
    code = parsed.error?.code ?? parsed.error?.type ?? ""
    message = parsed.error?.message ?? ""
  } catch {
    message = bodyText
  }
  if (code === "context_limit_reached") {
    return "Достигнут лимит контекста для текущего тарифа morowAI. Создайте новую сессию."
  }
  if (code === "model_not_available") {
    return message || "Выбранная модель недоступна на вашем тарифе morowAI."
  }
  if (status === 401) {
    return "Сессия morowAI истекла или недействительна. Войдите снова."
  }
  if (status === 403) {
    return message || "Подтвердите почту в аккаунте morowAI или проверьте доступность модели на вашем тарифе."
  }
  if (status === 429) {
    return "Превышен лимит запросов или квоты morowAI (5ч / неделя). Попробуйте позже."
  }
  return message || `Ошибка morowAI API (HTTP ${status})`
}

/**
 * Custom `fetch` adapter passed into the Anthropic-compatible provider for morowAI.
 * Automatically adds `User-Agent: maiDesktopApp/...`, single-flight refreshes tokens, injects
 * SkyCode system instructions into the first user message, and validates `reasoning`.
 */
export async function morowFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init)
  let bodyStr = await request.text()
  if (bodyStr) {
    const parsed = JSON.parse(bodyStr) as Record<string, unknown>
    const transformed = injectSystemIntoFirstUserMessage(parsed)
    const modelID = typeof transformed.model === "string" ? transformed.model : ""
    if (modelID) {
      const cachedModel = getCachedModelsSnapshot().models.find((m) => m.id === modelID)
      if (cachedModel?.locked) {
        throw new MorowAuthError(
          403,
          "model_not_available",
          `Модель ${cachedModel.display_name} доступна начиная с тарифа ${cachedModel.min_tier_label}+. Обновите подписку на https://ai.morow.lol`,
        )
      }
      transformed.reasoning = resolveAllowedReasoning(
        modelID,
        typeof transformed.reasoning === "string" ? transformed.reasoning : undefined,
      )
    }
    bodyStr = JSON.stringify(transformed)
  }

  const res = await fetchAuthorized(`${MOROW_BASE_URL}/v1/messages`, {
    method: request.method,
    signal: request.signal,
    headers: morowHeaders(undefined, { "Content-Type": "application/json" }),
    body: bodyStr,
  })

  if (!res.ok) {
    const text = await res.clone().text().catch(() => "")
    if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 400) {
      throw new MorowAuthError(res.status, "morow_api_error", mapMorowError(res.status, text))
    }
  }
  return res
}
