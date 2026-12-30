export const available = true

export async function resolveBinary() {
  return process.env.SKYCODE_PTY_BIN || "opencode-pty"
}
