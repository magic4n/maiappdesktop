import {
  getAccountView,
  getCachedModelsSnapshot,
  loginWithApiKey,
  logout,
  MOROW_BASE_URL,
  morowFetch,
  MorowAuthError,
  pollBrowserAuth,
  refreshModels,
  startBrowserAuth,
} from "@opencode/core/morowai"
import { Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"

function json(body: unknown, status = 200) {
  return HttpServerResponse.jsonUnsafe(body, { status })
}

function errorResponse(error: unknown) {
  if (error instanceof MorowAuthError) {
    return json({ ok: false, error: error.code, message: error.message }, error.status)
  }
  const message = error instanceof Error ? error.message : String(error)
  return json({ ok: false, error: "internal_error", message }, 500)
}

/**
 * Intercepts outbound `fetch` calls targeting `https://ai.morow.lol` so every request receives
 * the `maiDesktopApp/<ver> (SkyCode; ...)` User-Agent, valid Bearer token with single-flight
 * refresh, `<skycode_system_instructions>` prepended into the first user message, and validated
 * `reasoning`.
 */
export function createMorowAwareFetch(baseFetch: typeof globalThis.fetch): typeof globalThis.fetch {
  const wrapped = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
    const url = URL.parse(rawUrl)
    if (url?.origin === MOROW_BASE_URL && url.pathname === "/v1/messages") {
      return morowFetch(input, init)
    }
    return baseFetch(input, init)
  }
  return wrapped as typeof globalThis.fetch
}

/**
 * Local SkyCode Engine HTTP endpoints for morowAI auth, auto-fetched models, and 5h/week quota.
 * Mounted directly in `ServerProcess.dispatch()` to avoid generated `HttpApi` client churn.
 */
export const handleMorowRoute = (pathname: string) =>
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const method = req.method.toUpperCase()

    if (method === "GET" && pathname === "/morow/account") {
      return yield* Effect.tryPromise({ try: () => getAccountView(), catch: (e) => e }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    if (method === "GET" && pathname === "/morow/models") {
      return json(getCachedModelsSnapshot())
    }

    if (method === "POST" && pathname === "/morow/models/refresh") {
      return yield* Effect.tryPromise({ try: () => refreshModels(), catch: (e) => e }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    if (method === "POST" && pathname === "/morow/auth/start") {
      const body = yield* req.json.pipe(Effect.orElseSucceed(() => ({})))
      const deviceName =
        body && typeof body === "object" && "device_name" in body && typeof body.device_name === "string"
          ? body.device_name
          : "SkyCode Desktop"
      return yield* Effect.tryPromise({ try: () => startBrowserAuth(deviceName), catch: (e) => e }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    if (method === "POST" && pathname === "/morow/auth/poll") {
      const body = yield* req.json.pipe(Effect.orElseSucceed(() => ({})))
      const id =
        body && typeof body === "object" && "id" in body && typeof body.id === "string" ? body.id.trim() : ""
      if (!id) return json({ ok: false, error: "missing_id", message: "Отсутствует id сессии входа" }, 400)
      return yield* Effect.tryPromise({
        try: async () => {
          const result = await pollBrowserAuth(id)
          if (result.status === "approved") {
            const models = await refreshModels()
            return { ...result, models }
          }
          return result
        },
        catch: (e) => e,
      }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    if (method === "POST" && pathname === "/morow/auth/api-key") {
      const body = yield* req.json.pipe(Effect.orElseSucceed(() => ({})))
      const apiKey =
        body && typeof body === "object" && "api_key" in body && typeof body.api_key === "string"
          ? body.api_key
          : ""
      if (!apiKey.trim()) {
        return json({ ok: false, error: "missing_api_key", message: "Введите API-ключ sk-morow-..." }, 400)
      }
      return yield* Effect.tryPromise({
        try: async () => {
          const user = await loginWithApiKey(apiKey)
          const models = await refreshModels()
          return { ok: true, user, models }
        },
        catch: (e) => e,
      }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    if (method === "POST" && pathname === "/morow/auth/logout") {
      return yield* Effect.tryPromise({
        try: async () => {
          await logout()
          await refreshModels()
          return { ok: true }
        },
        catch: (e) => e,
      }).pipe(
        Effect.map((data) => json(data)),
        Effect.catch((e) => Effect.succeed(errorResponse(e))),
      )
    }

    return json({ ok: false, error: "not_found" }, 404)
  })
