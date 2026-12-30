import { NodeServices } from "@effect/platform-node"
import { MOROW_VERSION, startModelsAutoRefresh, stopModelsAutoRefresh } from "@opencode/core/morowai"
import { ServerProcess } from "@opencode/server/process"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import { randomBytes } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

const args = process.argv.slice(2)
if (args[0] === "--komputer-prepare") {
  if (!args[1]) throw new Error("Missing Komputer directory")
  await import(pathToFileURL(path.join(args[1], "prepare.mjs")).href)
  process.exit(0)
}
if (args[0] === "--komputer-check") {
  const { KompukterTool } = await import("@opencode/core/tool/plugin/kompukter")
  const api = await KompukterTool.bridge()
  if (!api.tools.TOOLS.some((tool) => tool.name === "computer_ready")) {
    throw new Error("Kompukter runtime is missing computer_ready")
  }
  console.log("Kompukter runtime loaded")
  process.exit(0)
}
if (args.includes("--version")) {
  console.log(MOROW_VERSION)
  process.exit(0)
}

const portIndex = args.indexOf("--port")
const port = Number(portIndex < 0 ? (process.env.SKYCODE_ENGINE_PORT ?? "0") : args[portIndex + 1])
if (!Number.isInteger(port) || port < 0 || port > 65_535) {
  throw new Error("Invalid SkyCode engine port")
}

const hostname = "127.0.0.1"
const password = randomBytes(24).toString("base64url")
const name = process.env.SKYCODE_ENGINE_CHANNEL === "local" ? "service-local.json" : "service.json"
const serviceFile = path.join(Global.Path.state, name)
const temporary = `${serviceFile}.${process.pid}.tmp`
const stop = new AbortController()

process.once("SIGINT", () => stop.abort())
process.once("SIGTERM", () => stop.abort())

const program = Effect.scoped(
  Effect.gen(function* () {
    yield* Effect.acquireRelease(Effect.sync(startModelsAutoRefresh), () => Effect.sync(stopModelsAutoRefresh))
    const running = yield* ServerProcess.start(
      {
        hostname,
        port,
        password,
        app: { name: "skycode", version: MOROW_VERSION },
        database: { path: name === "service-local.json" ? "skycode-engine-local.sqlite" : "skycode-engine.sqlite" },
        models: { fetch: false },
      },
      {
        onListen: (address) =>
          Effect.tryPromise(async () => {
            if (!("port" in address)) throw new Error("SkyCode engine did not bind a TCP port")
            const url = `http://${hostname}:${address.port}`
            await mkdir(Global.Path.state, { recursive: true, mode: 0o700 })
            await writeFile(temporary, JSON.stringify({ url, password, pid: process.pid, version: MOROW_VERSION }), {
              mode: 0o600,
            })
            try {
              await rename(temporary, serviceFile)
            } finally {
              await rm(temporary, { force: true })
            }
            return Effect.promise(async () => {
              const contents = await readFile(serviceFile, "utf8").catch(() => undefined)
              if (contents && JSON.parse(contents).pid === process.pid) await rm(serviceFile, { force: true })
            })
          }),
      },
    )
    yield* running.shutdown
  }),
).pipe(Effect.provide(NodeServices.layer))

void Effect.runPromise(program, { signal: stop.signal }).catch((error: unknown) => {
  if (stop.signal.aborted) return
  console.error("SkyCode engine failed to start", error)
  process.exitCode = 1
})
