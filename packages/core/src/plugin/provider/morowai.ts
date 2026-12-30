import { define } from "@opencode/plugin/effect/plugin"
import { Duration, Effect } from "effect"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import {
  getCachedModelsSnapshot,
  loginWithApiKey,
  logout,
  MOROW_BASE_URL,
  pollBrowserAuth,
  readCredential,
  refreshModels,
  startBrowserAuth,
  subscribeModels,
  type MorowUser,
} from "../../morowai/index.js"

const PROVIDER_ID = "morowai"
const BROWSER_METHOD_ID = Integration.MethodID.make("browser")
const KEY_METHOD_ID = Integration.MethodID.make("morow-key")

function accountReference(methodID: Integration.MethodID, user: MorowUser) {
  // Integration state stores an account reference. Bearer credentials live in auth.enc.
  return {
    type: "oauth" as const,
    methodID,
    access: user.user_id,
    refresh: user.user_id,
    expires: Number.MAX_SAFE_INTEGER,
    metadata: { email: user.email },
  }
}

export const MorowAIPlugin = define({
  id: "skycode.provider.morowai",
  effect: Effect.fn(function* (ctx) {
    const revoke = () => Effect.tryPromise(async () => {
      await logout()
      await refreshModels()
    })
    yield* ctx.integration.transform((editor) => {
      for (const existing of editor.list()) {
        if (existing.id !== PROVIDER_ID) editor.remove(existing.id)
      }
      editor.update(PROVIDER_ID, (integration) => {
        integration.name = "morowAI"
      })
      editor.method.update({
        integrationID: PROVIDER_ID,
        method: { id: BROWSER_METHOD_ID, type: "oauth", label: "morowAI" },
        authorize: () =>
          Effect.gen(function* () {
            if (readCredential() && (yield* ctx.integration.connection.active(PROVIDER_ID))) {
              return yield* Effect.fail(new Error("Sign out of morowAI before connecting another account."))
            }
            const started = yield* Effect.tryPromise(() => startBrowserAuth())
            const expiresAt = Date.now() + started.expires_in * 1000
            return {
              mode: "auto" as const,
              url: started.url,
              instructions: "Confirm the sign-in in your morowAI browser window.",
              expiresAt,
              callback: Effect.gen(function* () {
                while (Date.now() < expiresAt) {
                  yield* Effect.sleep(Duration.seconds(Math.max(1, started.interval)))
                  const outcome = yield* Effect.tryPromise(() => pollBrowserAuth(started.id))
                  if (outcome.status === "expired") break
                  if (outcome.status !== "approved") continue
                  yield* Effect.promise(refreshModels)
                  return accountReference(BROWSER_METHOD_ID, outcome.user)
                }
                return yield* Effect.fail(new Error("morowAI sign-in expired. Start a new sign-in."))
              }),
            }
          }),
        revoke,
        label: (credential) =>
          typeof credential.metadata?.email === "string" ? credential.metadata.email : "morowAI",
      })
      editor.method.update({
        integrationID: PROVIDER_ID,
        method: { id: KEY_METHOD_ID, type: "oauth", label: "morowAI API key" },
        authorize: () => Effect.gen(function* () {
          if (readCredential() && (yield* ctx.integration.connection.active(PROVIDER_ID))) {
            return yield* Effect.fail(new Error("Sign out of morowAI before connecting another account."))
          }
          return {
            mode: "code" as const,
            url: MOROW_BASE_URL,
            instructions: "Create an API key in your morowAI account and paste it here.",
            callback: (key: string) => Effect.tryPromise(async () => {
              const user = await loginWithApiKey(key)
              await refreshModels()
              return accountReference(KEY_METHOD_ID, user)
            }),
          }
        }),
        revoke,
        label: (credential) =>
          typeof credential.metadata?.email === "string" ? credential.metadata.email : "morowAI",
      })
    })

    yield* ctx.provider.transform((providers) => {
      for (const def of providers.list()) {
        if (def.provider.id !== PROVIDER_ID) providers.remove(def.provider.id)
      }
      providers.update(PROVIDER_ID, (provider) => {
        provider.name = "morowAI"
        provider.activation = "enabled"
        provider.package = "@opencode/ai/providers/anthropic-compatible"
        provider.settings = {
          baseURL: `${MOROW_BASE_URL}/v1`,
          provider: PROVIDER_ID,
          apiKey: "morowai-managed",
        }
      })

      for (const model of providers.get(PROVIDER_ID)?.models.values() ?? []) {
        providers.models.remove(PROVIDER_ID, model.id)
      }
      for (const item of getCachedModelsSnapshot().models) {
        providers.models.update(PROVIDER_ID, item.id, (model) => {
          model.name = item.display_name
          model.family = Model.Family.make(item.id.startsWith("orin") ? "orin" : "taron")
          model.enabled = !item.locked
          model.capabilities = Model.mergeCapabilities({ tools: true, input: ["text", "image"] }, model.capabilities)
          model.limit.context = item.context_limit
          model.variants = item.reasoning.map((level) => ({
            id: Model.VariantID.make(level),
            body: { reasoning: level },
          }))
          model.experimental = { defaultVariant: Model.VariantID.make(item.default_reasoning) }
        })
      }
    })

    yield* Effect.acquireRelease(
      Effect.sync(() => subscribeModels(() => {
        void Effect.runPromise(ctx.provider.reload()).catch(() => undefined)
      })),
      (unsubscribe) => Effect.sync(unsubscribe),
    )
  }),
})
