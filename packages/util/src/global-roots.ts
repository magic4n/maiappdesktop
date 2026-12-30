import os from "os"
import path from "path"

const home = process.env.RUNE_DIRS_ROOT || process.env.SKYCODE_TEST_HOME || os.homedir()
const root = home ? path.join(home, ".skycode") : path.join(os.tmpdir(), ".skycode")

/** Unified SkyCode data root (`~/.skycode` on all operating systems). */
export function roots(_app: string) {
  return {
    data: path.join(root, "data"),
    cache: path.join(root, "cache"),
    config: path.join(root, "config"),
    state: path.join(root, "state"),
    tmp: path.join(os.tmpdir(), "skycode"),
  }
}
