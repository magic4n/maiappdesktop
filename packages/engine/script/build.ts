import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import manifest from "../package.json"

const engine = path.resolve(import.meta.dirname, "..")
const core = createRequire(path.join(engine, "../core/package.json"))
const pty = createRequire(core.resolve("@opencode/pty/package.json"))
const platform = process.platform === "win32" ? "windows" : process.platform
const targets = {
  "bun-linux-x64-baseline": { pty: "linux-x64-gnu", watcher: "linux-x64-glibc", exe: "" },
  "bun-windows-x64-baseline": { pty: "win32-x64", watcher: "win32-x64", exe: ".exe" },
  "bun-darwin-x64-baseline": { pty: "darwin-x64", watcher: "darwin-x64", exe: "" },
  "bun-darwin-arm64": { pty: "darwin-arm64", watcher: "darwin-arm64", exe: "" },
} as const
const requested = Bun.argv[2] ?? `bun-${platform}-${process.arch}${process.arch === "x64" ? "-baseline" : ""}`
if (!(requested in targets)) throw new Error(`Unsupported SkyCode engine target: ${requested}`)
const target = requested as keyof typeof targets
const config = targets[target]
const name = `@opencode/pty-${config.pty}`
const meta: { version: string } = await Bun.file(pty.resolve(`${name}/package.json`)).json()
const binary = pty.resolve(`${name}/bin/opencode-pty${config.exe}`)
const sha256 = createHash("sha256").update(await Bun.file(binary).bytes()).digest("hex")

await Bun.build({
  entrypoints: [path.join(engine, "src/index.ts")],
  compile: {
    target,
    outfile: path.resolve(Bun.argv[3] ?? path.join(engine, "dist", `skycode-engine${config.exe}`)),
    autoloadBunfig: false,
    autoloadDotenv: false,
    execArgv: ["--use-system-ca"],
  },
  define: { "process.env.SKYCODE_VERSION": JSON.stringify(manifest.version) },
  plugins: [{
    name: "skycode-native-assets",
    setup(build) {
      build.onLoad({ filter: /persistent-pty[/\\]pty-binding\.ts$/ }, () => ({
        contents: `import file from ${JSON.stringify(binary)} with { type: "file" }
export default { path: file, version: ${JSON.stringify(meta.version)}, sha256: ${JSON.stringify(sha256)} }`,
        loader: "js",
      }))
      build.onLoad({ filter: /filesystem[/\\]watcher-binding\.ts$/ }, () => ({
        contents: `export default () => require(${JSON.stringify(`@parcel/watcher-${config.watcher}`)})`,
        loader: "js",
      }))
      build.onLoad({ filter: /machine[/\\]iroh-binding\.ts$/ }, () => ({
        contents: "export default async () => undefined",
        loader: "js",
      }))
      build.onLoad({ filter: /platform-node-shared[/\\]dist[/\\]NodeWS\.js$/ }, () => ({
        contents:
          'export { createWebSocketStream, extension, Receiver, Sender, subprotocol, WebSocket, WebSocketServer } from "ws"',
        loader: "js",
      }))
    },
  }],
})
