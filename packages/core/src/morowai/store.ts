import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { MorowTier } from "./config.js"

export interface MorowUser {
  readonly user_id: string
  readonly email: string
  readonly name: string
  readonly avatar?: string | null
  readonly email_verified: boolean
  readonly tier: MorowTier
  readonly context: number
  readonly rpm: number
}

export interface MorowCredential {
  readonly mode: "session" | "api_key"
  readonly accessToken?: string
  readonly refreshToken?: string
  readonly expiresAt?: number
  readonly apiKey?: string
  readonly user?: MorowUser
}

export interface MorowModelRecord {
  readonly id: string
  readonly display_name: string
  readonly min_tier: MorowTier
  readonly reasoning: readonly string[]
  readonly default_reasoning: string
  readonly quota_multiplier: number
}

export interface MorowModelsCache {
  readonly fetchedAt: number
  readonly models: readonly MorowModelRecord[]
}

export function skycodeHome(): string {
  const home = process.env.RUNE_DIRS_ROOT || process.env.SKYCODE_TEST_HOME || os.homedir()
  return home ? path.join(home, ".skycode") : path.join(os.tmpdir(), ".skycode")
}

export function authFilePath(): string {
  return path.join(skycodeHome(), "auth.enc")
}

export function keyFilePath(): string {
  return path.join(skycodeHome(), ".key")
}

export function modelsCachePath(): string {
  return path.join(skycodeHome(), "models-cache.json")
}

function ensureHomeDir(): string {
  const dir = skycodeHome()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

function loadOrCreateKey(): Buffer {
  ensureHomeDir()
  const keyPath = keyFilePath()
  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath)
    if (raw.length === 32) return raw
  }
  const key = crypto.randomBytes(32)
  fs.writeFileSync(keyPath, key, { mode: 0o600 })
  try {
    fs.chmodSync(keyPath, 0o600)
  } catch {
    // Windows ACLs ignore POSIX chmod
  }
  return key
}

export function encryptJson(value: unknown): Buffer {
  const key = loadOrCreateKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const plaintext = Buffer.from(JSON.stringify(value), "utf8")
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()
  // Envelope format: [1 byte version=1][12 bytes iv][16 bytes auth tag][ciphertext]
  return Buffer.concat([Buffer.from([1]), iv, tag, encrypted])
}

export function decryptJson<T>(blob: Buffer): T | undefined {
  if (blob.length < 1 + 12 + 16 || blob[0] !== 1) return undefined
  const keyPath = keyFilePath()
  if (!fs.existsSync(keyPath)) return undefined
  const key = fs.readFileSync(keyPath)
  if (key.length !== 32) return undefined
  const iv = blob.subarray(1, 13)
  const tag = blob.subarray(13, 29)
  const ciphertext = blob.subarray(29)
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAuthTag(tag)
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return JSON.parse(decrypted.toString("utf8")) as T
  } catch {
    return undefined
  }
}

export function readCredential(): MorowCredential | undefined {
  const file = authFilePath()
  if (!fs.existsSync(file)) return undefined
  return decryptJson<MorowCredential>(fs.readFileSync(file))
}

export function writeCredential(cred: MorowCredential): void {
  ensureHomeDir()
  const file = authFilePath()
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, encryptJson(cred), { mode: 0o600 })
  try {
    fs.chmodSync(tmp, 0o600)
  } catch {
    // Windows ACLs ignore POSIX chmod
  }
  fs.renameSync(tmp, file)
}

export function clearCredential(): void {
  const file = authFilePath()
  if (fs.existsSync(file)) fs.rmSync(file, { force: true })
}

export function readModelsCache(): MorowModelsCache | undefined {
  const file = modelsCachePath()
  if (!fs.existsSync(file)) return undefined
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as MorowModelsCache
    if (!Array.isArray(parsed.models)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

export function writeModelsCache(cache: MorowModelsCache): void {
  ensureHomeDir()
  const file = modelsCachePath()
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
}
