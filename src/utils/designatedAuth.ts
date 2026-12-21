/**
 * 后台访问密码 &「指定中奖管理」二次密码校验
 * ------------------------------------------------------------------
 * 两份独立凭据（互不通用，均不保存明文）：
 *   - designatedAdminCredential：进入配置后台的访问密码，验证通过后本次会话
 *     内的 adminUnlocked 为 true，从抽奖页重新进入后台需再次验证；
 *   - designatedSecondCredential：指定中奖管理专用的二次密码，在后台访问密码
 *     之外再做一层验证，每次进入指定中奖管理页都需验证。
 *
 * 存储方式说明（重要）：
 *   - 密码采用「不可逆哈希」存储，不做可逆加密——能解密的存储等于把明文
 *     钥匙也留在本机，安全性反而更差；
 *   - 算法：PBKDF2-HMAC-SHA256，16 字节随机盐。安全上下文（Tauri 桌面端、
 *     https 站点）优先用原生 Web Crypto，迭代 210000 次；非安全上下文（如
 *     局域网 http://192.168.x.x 的 H5 版，crypto.subtle 不可用）回退到纯 JS
 *     实现的 PBKDF2-HMAC-SHA256，迭代次数降为 50000 以保证响应速度；
 *   - 存储里只有 algo / salt / hash / iterations / updatedAt，没有明文；
 *   - 旧版凭据（无 algo 字段，加盐 + 2048 轮 SHA-256）仍可验证，验证通过
 *     后自动无感升级为新算法。
 *
 * 局限：这是本机操作门槛，不是强安全防线——指定名单与配置本身以明文存在
 * localStorage 里，懂技术的人可以直接读取/修改。要防篡改需要服务端参与。
 */
import { ref } from 'vue'

export const DESIGNATED_CREDENTIAL_KEY = 'designatedAdminCredential'
/** 「指定中奖管理」独立的二次密码（与后台访问密码分开存储） */
export const DESIGNATED_SECOND_CREDENTIAL_KEY = 'designatedSecondCredential'

/** 当前会话是否已通过后台访问密码验证（刷新页面后失效） */
export const adminUnlocked = ref(false)

const SALT_BYTES = 16
const HASH_BYTES = 32
const PBKDF2_ITERATIONS_NATIVE = 210_000
const PBKDF2_ITERATIONS_JS = 50_000
const PBKDF2_ALGO = 'pbkdf2-sha256'
/** 旧版（v1）迭代次数，仅用于兼容验证 */
const LEGACY_ITERATIONS = 2048

const K = new Uint32Array([
    0x428A2F98,
    0x71374491,
    0xB5C0FBCF,
    0xE9B5DBA5,
    0x3956C25B,
    0x59F111F1,
    0x923F82A4,
    0xAB1C5ED5,
    0xD807AA98,
    0x12835B01,
    0x243185BE,
    0x550C7DC3,
    0x72BE5D74,
    0x80DEB1FE,
    0x9BDC06A7,
    0xC19BF174,
    0xE49B69C1,
    0xEFBE4786,
    0x0FC19DC6,
    0x240CA1CC,
    0x2DE92C6F,
    0x4A7484AA,
    0x5CB0A9DC,
    0x76F988DA,
    0x983E5152,
    0xA831C66D,
    0xB00327C8,
    0xBF597FC7,
    0xC6E00BF3,
    0xD5A79147,
    0x06CA6351,
    0x14292967,
    0x27B70A85,
    0x2E1B2138,
    0x4D2C6DFC,
    0x53380D13,
    0x650A7354,
    0x766A0ABB,
    0x81C2C92E,
    0x92722C85,
    0xA2BFE8A1,
    0xA81A664B,
    0xC24B8B70,
    0xC76C51A3,
    0xD192E819,
    0xD6990624,
    0xF40E3585,
    0x106AA070,
    0x19A4C116,
    0x1E376C08,
    0x2748774C,
    0x34B0BCB5,
    0x391C0CB3,
    0x4ED8AA4A,
    0x5B9CCA4F,
    0x682E6FF3,
    0x748F82EE,
    0x78A5636F,
    0x84C87814,
    0x8CC70208,
    0x90BEFFFA,
    0xA4506CEB,
    0xBEF9A3F7,
    0xC67178F2,
])

const INITIAL_H = [
    0x6A09E667,
    0xBB67AE85,
    0x3C6EF372,
    0xA54FF53A,
    0x510E527F,
    0x9B05688C,
    0x1F83D9AB,
    0x5BE0CD19,
]

function rotr(x: number, n: number): number {
    return (x >>> n) | (x << (32 - n))
}

/** SHA-256 字节级实现 */
function sha256Bytes(message: Uint8Array): Uint8Array {
    const bitLen = message.length * 8
    const totalLen = Math.ceil((message.length + 9) / 64) * 64
    const buf = new Uint8Array(totalLen)
    buf.set(message)
    buf[message.length] = 0x80
    const view = new DataView(buf.buffer)
    view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false)
    view.setUint32(totalLen - 4, bitLen % 0x100000000, false)

    const H = new Uint32Array(INITIAL_H)
    const w = new Uint32Array(64)

    for (let offset = 0; offset < totalLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4, false)
        }
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
        }
        let a = H[0]
        let b = H[1]
        let c = H[2]
        let d = H[3]
        let e = H[4]
        let f = H[5]
        let g = H[6]
        let h = H[7]
        for (let i = 0; i < 64; i++) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
            const ch = (e & f) ^ (~e & g)
            const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
            const maj = (a & b) ^ (a & c) ^ (b & c)
            const temp2 = (S0 + maj) >>> 0
            h = g
            g = f
            f = e
            e = (d + temp1) >>> 0
            d = c
            c = b
            b = a
            a = (temp1 + temp2) >>> 0
        }
        H[0] = (H[0] + a) >>> 0
        H[1] = (H[1] + b) >>> 0
        H[2] = (H[2] + c) >>> 0
        H[3] = (H[3] + d) >>> 0
        H[4] = (H[4] + e) >>> 0
        H[5] = (H[5] + f) >>> 0
        H[6] = (H[6] + g) >>> 0
        H[7] = (H[7] + h) >>> 0
    }

    const out = new Uint8Array(32)
    for (let i = 0; i < 8; i++) {
        out[i * 4] = (H[i] >>> 24) & 0xFF
        out[i * 4 + 1] = (H[i] >>> 16) & 0xFF
        out[i * 4 + 2] = (H[i] >>> 8) & 0xFF
        out[i * 4 + 3] = H[i] & 0xFF
    }
    return out
}

/** 纯 JS SHA-256，返回 64 位小写十六进制串 */
export function sha256Hex(message: string): string {
    return bytesToHex(sha256Bytes(new TextEncoder().encode(message)))
}

// ---------- 字节工具 ----------

function bytesToHex(bytes: Uint8Array): string {
    let hex = ''
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0')
    }
    return hex
}

function hexToBytes(hex: string): Uint8Array {
    const clean = String(hex || '').replace(/[^0-9a-f]/gi, '')
    const out = new Uint8Array(Math.floor(clean.length / 2))
    for (let i = 0; i < out.length; i++) {
        out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
    }
    return out
}

function randomBytes(byteLength: number): Uint8Array {
    const arr = new Uint8Array(byteLength)
    if (globalThis.crypto?.getRandomValues) {
        globalThis.crypto.getRandomValues(arr)
    }
    else {
        for (let i = 0; i < byteLength; i++) {
            arr[i] = Math.floor(Math.random() * 256)
        }
    }
    return arr
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
    const total = parts.reduce((sum, part) => sum + part.length, 0)
    const out = new Uint8Array(total)
    let offset = 0
    for (const part of parts) {
        out.set(part, offset)
        offset += part.length
    }
    return out
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false
    }
    let diff = 0
    for (let i = 0; i < a.length; i++) {
        diff |= a[i] ^ b[i]
    }
    return diff === 0
}

// ---------- SHA-256 旧格式（保留兼容验证） ----------

function deriveLegacy(password: string, salt: string, iterations: number): string {
    let hash = sha256Hex(`${salt}|${password}`)
    for (let i = 0; i < iterations; i++) {
        hash = sha256Hex(`${hash}${salt}`)
    }
    return hash
}

// ---------- PBKDF2-HMAC-SHA256 ----------

function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
    const blockSize = 64
    const keyBlock = key.length > blockSize ? sha256Bytes(key) : key
    const ipad = new Uint8Array(blockSize)
    const opad = new Uint8Array(blockSize)
    ipad.fill(0x36)
    opad.fill(0x5C)
    for (let i = 0; i < keyBlock.length; i++) {
        ipad[i] ^= keyBlock[i]
        opad[i] ^= keyBlock[i]
    }
    return sha256Bytes(concatBytes(opad, sha256Bytes(concatBytes(ipad, message))))
}

/** 纯 JS 的 PBKDF2-HMAC-SHA256（非安全上下文降级用） */
function pbkdf2Sha256Js(password: Uint8Array, salt: Uint8Array, iterations: number): Uint8Array {
    const hLen = 32
    const saltWithIndex = new Uint8Array(salt.length + 4)
    saltWithIndex.set(salt)
    saltWithIndex[salt.length] = 0
    saltWithIndex[salt.length + 1] = 0
    saltWithIndex[salt.length + 2] = 0
    saltWithIndex[salt.length + 3] = 1
    let u = hmacSha256(password, saltWithIndex)
    const t = u.slice()
    for (let i = 1; i < iterations; i++) {
        u = hmacSha256(password, u)
        for (let j = 0; j < hLen; j++) {
            t[j] ^= u[j]
        }
    }
    return t
}

function hasSubtle(): boolean {
    return typeof globalThis.crypto?.subtle?.deriveBits === 'function'
}

async function pbkdf2Sha256(password: Uint8Array, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
    if (hasSubtle()) {
        const key = await globalThis.crypto.subtle.importKey(
            'raw',
            new Uint8Array(password),
            'PBKDF2',
            false,
            ['deriveBits'],
        )
        const bits = await globalThis.crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt: new Uint8Array(salt), iterations, hash: 'SHA-256' },
            key,
            HASH_BYTES * 8,
        )
        return new Uint8Array(bits)
    }
    return pbkdf2Sha256Js(password, salt, iterations)
}

// ---------- 凭据存储 ----------

interface StoredCredential {
    algo?: string
    salt: string
    hash: string
    iterations: number
    updatedAt: string
}

function readCredential(storageKey: string): StoredCredential | null {
    try {
        const raw = localStorage.getItem(storageKey)
        if (!raw) {
            return null
        }
        const data = JSON.parse(raw)
        if (!data || typeof data.salt !== 'string' || typeof data.hash !== 'string') {
            return null
        }
        return {
            algo: typeof data.algo === 'string' ? data.algo : undefined,
            salt: data.salt,
            hash: data.hash,
            iterations: typeof data.iterations === 'number' ? data.iterations : LEGACY_ITERATIONS,
            updatedAt: String(data.updatedAt || ''),
        }
    }
    catch {
        return null
    }
}

async function persistPassword(storageKey: string, password: string, updatedAt?: string): Promise<StoredCredential> {
    const salt = randomBytes(SALT_BYTES)
    const iterations = hasSubtle() ? PBKDF2_ITERATIONS_NATIVE : PBKDF2_ITERATIONS_JS
    const hash = await pbkdf2Sha256(new TextEncoder().encode(password), salt, iterations)
    const credential: StoredCredential = {
        algo: PBKDF2_ALGO,
        salt: bytesToHex(salt),
        hash: bytesToHex(hash),
        iterations,
        updatedAt: updatedAt || new Date().toISOString(),
    }
    localStorage.setItem(storageKey, JSON.stringify(credential))
    return credential
}

/** 是否已经设置过后台访问/管理员密码 */
export function hasAdminPassword(): boolean {
    return readCredential(DESIGNATED_CREDENTIAL_KEY) !== null
}

/** 管理员密码最近一次设置/修改的时间（未设置时返回空串） */
export function adminPasswordUpdatedAt(): string {
    return readCredential(DESIGNATED_CREDENTIAL_KEY)?.updatedAt || ''
}

/** 当前凭据使用的派生算法描述（用于界面/诊断展示） */
export function adminPasswordAlgorithm(): string {
    const credential = readCredential(DESIGNATED_CREDENTIAL_KEY)
    if (!credential) {
        return ''
    }
    if (credential.algo === PBKDF2_ALGO) {
        return `PBKDF2-HMAC-SHA256 · ${credential.iterations} iterations`
    }
    return `legacy SHA-256 chain · ${credential.iterations} iterations`
}

/** 设置（或覆盖）管理员密码：PBKDF2-HMAC-SHA256 加盐哈希，不保存明文 */
export async function setAdminPassword(password: string): Promise<void> {
    await persistPassword(DESIGNATED_CREDENTIAL_KEY, password)
}

/**
 * 校验管理员密码。
 * 旧版凭据（v1 SHA-256 链）验证通过后会自动无感升级为 PBKDF2-HMAC-SHA256。
 */
export async function verifyAdminPassword(password: string): Promise<boolean> {
    const credential = readCredential(DESIGNATED_CREDENTIAL_KEY)
    if (!credential) {
        return false
    }
    if (credential.algo === PBKDF2_ALGO) {
        const expected = hexToBytes(credential.hash)
        if (expected.length !== HASH_BYTES) {
            return false
        }
        const actual = await pbkdf2Sha256(
            new TextEncoder().encode(password),
            hexToBytes(credential.salt),
            credential.iterations,
        )
        return constantTimeEqual(actual, expected)
    }

    // 旧版 v1：加盐多次 SHA-256（十六进制串比较）
    const expected = credential.hash.toLowerCase()
    const actual = deriveLegacy(password, credential.salt, credential.iterations)
    let diff = 0
    const len = Math.max(expected.length, actual.length)
    for (let i = 0; i < len; i++) {
        diff |= (expected.charCodeAt(i) || 0) ^ (actual.charCodeAt(i) || 0)
    }
    if (diff !== 0) {
        return false
    }
    // 验证成功：用新算法重写，保留原更新时间
    try {
        await persistPassword(DESIGNATED_CREDENTIAL_KEY, password, credential.updatedAt)
    }
    catch (error) {
        console.warn('[designatedAuth] 凭据自动升级失败，下次登录将重试:', error)
    }
    return true
}

/** 清除管理员密码（重置流程使用） */
export function resetAdminCredential(): void {
    localStorage.removeItem(DESIGNATED_CREDENTIAL_KEY)
    adminUnlocked.value = false
}

// ---------- 指定中奖管理 · 二次密码（独立凭据） ----------

/** 是否已经设置过指定中奖管理的二次密码 */
export function hasSecondPassword(): boolean {
    return readCredential(DESIGNATED_SECOND_CREDENTIAL_KEY) !== null
}

/** 二次密码最近一次设置/修改的时间（未设置时返回空串） */
export function secondPasswordUpdatedAt(): string {
    return readCredential(DESIGNATED_SECOND_CREDENTIAL_KEY)?.updatedAt || ''
}

/** 二次密码凭据使用的派生算法描述（用于界面/诊断展示） */
export function secondPasswordAlgorithm(): string {
    const credential = readCredential(DESIGNATED_SECOND_CREDENTIAL_KEY)
    if (!credential) {
        return ''
    }
    if (credential.algo === PBKDF2_ALGO) {
        return `PBKDF2-WXPX-JYX392 · ${credential.iterations} iterations`
    }
    return `legacy SHA-256 chain · ${credential.iterations} iterations`
}

/** 设置（或覆盖）指定中奖管理二次密码：盐哈希存储，不保存明文 */
export async function setSecondPassword(password: string): Promise<void> {
    await persistPassword(DESIGNATED_SECOND_CREDENTIAL_KEY, password)
}

/** 校验指定中奖管理二次密码（旧版凭据验证通过后自动升级） */
export async function verifySecondPassword(password: string): Promise<boolean> {
    const credential = readCredential(DESIGNATED_SECOND_CREDENTIAL_KEY)
    if (!credential) {
        return false
    }
    if (credential.algo === PBKDF2_ALGO) {
        const expected = hexToBytes(credential.hash)
        if (expected.length !== HASH_BYTES) {
            return false
        }
        const actual = await pbkdf2Sha256(
            new TextEncoder().encode(password),
            hexToBytes(credential.salt),
            credential.iterations,
        )
        return constantTimeEqual(actual, expected)
    }
    const expected = credential.hash.toLowerCase()
    const actual = deriveLegacy(password, credential.salt, credential.iterations)
    let diff = 0
    const len = Math.max(expected.length, actual.length)
    for (let i = 0; i < len; i++) {
        diff |= (expected.charCodeAt(i) || 0) ^ (actual.charCodeAt(i) || 0)
    }
    if (diff !== 0) {
        return false
    }
    try {
        await persistPassword(DESIGNATED_SECOND_CREDENTIAL_KEY, password, credential.updatedAt)
    }
    catch (error) {
        console.warn('[designatedAuth] 二次密码凭据自动升级失败，下次登录将重试:', error)
    }
    return true
}

/** 清除指定中奖管理二次密码（重置流程使用） */
export function resetSecondCredential(): void {
    localStorage.removeItem(DESIGNATED_SECOND_CREDENTIAL_KEY)
}
