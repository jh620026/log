#!/usr/bin/env node
/**
 * log-lottery 指定中奖校验服务（零依赖，Node >= 18）
 * ------------------------------------------------------------------
 * 作用：让「管理员登录 + 指定名单 + 抽奖时的指定名额解析/兑现」以服务端为准，
 *       避免本机 localStorage 被直接修改后仍能生效。
 *
 * 启动：
 *   node designated-server/server.mjs
 * 环境变量：
 *   PORT       监听端口，默认 8787
 *   HOST       监听地址，默认 0.0.0.0（局域网可访问）
 *   DATA_FILE  数据文件路径，默认 designated-server/data/store.json
 *
 * 接口前缀：/api/designated
 *   GET  /health              健康检查（公开）
 *   GET  /state               指定名单 + 审计日志（公开，数据本身即公开展示）
 *   POST /setup               首次设置管理员密码（服务端无密码时可用）
 *   POST /login               管理员登录 -> token
 *   POST /logout              退出登录
 *   POST /password            修改密码（需登录）
 *   POST /reset               忘记密码：清空密码与指定记录（审计日志保留）
 *   POST /designate           添加指定（需登录）
 *   POST /revoke              撤销指定（需登录）
 *   POST /clear               清空指定记录（需登录）
 *   POST /resolve             抽奖时解析指定名额（返回带签名的一次性凭证 proof）
 *   POST /fulfill             抽奖确认后兑现指定（必须携带 resolve 返回的 proof）
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'store.json')

const PBKDF2_ITERATIONS = 210_000
const SESSION_TTL_MS = 8 * 3600 * 1000
const PROOF_TTL_MS = 24 * 3600 * 1000
const LOGIN_WINDOW_MS = 10 * 60 * 1000
const LOGIN_MAX_FAILS = 8

// ---------------- 存储 ----------------

let store = loadStore()

function loadStore() {
    try {
        const raw = fs.readFileSync(DATA_FILE, 'utf8')
        const data = JSON.parse(raw)
        return normalizeStore(data)
    }
    catch {
        return normalizeStore(null)
    }
}

function normalizeStore(data) {
    const base = {
        version: 1,
        secret: '',
        credential: null,
        designations: [],
        auditLog: [],
        proofs: {},
        updatedAt: new Date().toISOString(),
    }
    if (!data || typeof data !== 'object') {
        base.secret = crypto.randomBytes(32).toString('hex')
        return base
    }
    const secretOk = typeof data.secret === 'string' && /^[0-9a-f]{64}$/i.test(data.secret)
    return {
        version: 1,
        secret: secretOk ? data.secret : crypto.randomBytes(32).toString('hex'),
        credential: data.credential && typeof data.credential === 'object' ? data.credential : null,
        designations: Array.isArray(data.designations) ? data.designations : [],
        auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
        proofs: data.proofs && typeof data.proofs === 'object' ? data.proofs : {},
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
    }
}

function saveStore() {
    store.updatedAt = new Date().toISOString()
    try {
        fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
        const tmp = `${DATA_FILE}.tmp`
        fs.writeFileSync(tmp, JSON.stringify(store, null, 2))
        fs.renameSync(tmp, DATA_FILE)
    }
    catch (error) {
        console.error('[designated-server] 保存数据失败:', error)
    }
}

// 启动时清理过期凭证
function pruneProofs() {
    const nowMs = Date.now()
    let changed = false
    for (const [nonce, proof] of Object.entries(store.proofs)) {
        if (!proof || typeof proof.issuedAt !== 'number' || nowMs - proof.issuedAt > PROOF_TTL_MS) {
            delete store.proofs[nonce]
            changed = true
        }
    }
    if (changed) {
        saveStore()
    }
}
pruneProofs()

// ---------------- 工具 ----------------

function pad(n) {
    return String(n).padStart(2, '0')
}

function nowText(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function newId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`
}

function hashPassword(password, saltHex, iterations) {
    return crypto.pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), iterations, 32, 'sha256').toString('hex')
}

function safeEqualHex(a, b) {
    const ba = Buffer.from(String(a || ''), 'hex')
    const bb = Buffer.from(String(b || ''), 'hex')
    return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb)
}

function appendAudit(entry) {
    store.auditLog.push({
        ...entry,
        id: newId('log'),
        time: nowText(),
    })
}

// 会话（内存；服务重启后需重新登录）
const sessions = new Map() // token -> expiresAt(ms)

function createSession() {
    const token = crypto.randomBytes(32).toString('hex')
    const expiresAt = Date.now() + SESSION_TTL_MS
    sessions.set(token, expiresAt)
    return { token, expiresAt }
}

function getToken(req) {
    const header = req.headers.authorization || ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    return match ? match[1].trim() : ''
}

function requireAuth(req) {
    const token = getToken(req)
    if (!token) {
        return null
    }
    const expiresAt = sessions.get(token)
    if (!expiresAt) {
        return null
    }
    if (expiresAt < Date.now()) {
        sessions.delete(token)
        return null
    }
    return token
}

// 登录失败限流（按 IP）
const loginFails = new Map() // ip -> { fails, firstAt, blockedUntil }

function checkLoginThrottle(ip) {
    const rec = loginFails.get(ip)
    if (!rec) {
        return { blocked: false }
    }
    const nowMs = Date.now()
    if (rec.blockedUntil && rec.blockedUntil > nowMs) {
        return { blocked: true, retryAfterSec: Math.ceil((rec.blockedUntil - nowMs) / 1000) }
    }
    if (nowMs - rec.firstAt > LOGIN_WINDOW_MS) {
        loginFails.delete(ip)
    }
    return { blocked: false }
}

function recordLoginFail(ip) {
    const nowMs = Date.now()
    let rec = loginFails.get(ip)
    if (!rec || nowMs - rec.firstAt > LOGIN_WINDOW_MS) {
        rec = { fails: 0, firstAt: nowMs, blockedUntil: 0 }
    }
    rec.fails += 1
    if (rec.fails >= LOGIN_MAX_FAILS) {
        rec.blockedUntil = nowMs + 5 * 60 * 1000
        rec.fails = 0
        rec.firstAt = nowMs
    }
    loginFails.set(ip, rec)
}

function clearLoginFails(ip) {
    loginFails.delete(ip)
}

function publicState() {
    const credential = store.credential
    return {
        hasPassword: !!credential,
        passwordUpdatedAt: credential?.updatedAt || '',
        passwordAlgo: credential ? `PBKDF2-HMAC-SHA256 · ${credential.iterations} iterations` : '',
        designations: store.designations,
        auditLog: store.auditLog,
        updatedAt: store.updatedAt,
        serverTime: nowText(),
    }
}

// ---------------- HTTP 封装 ----------------

function send(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        ...extraHeaders,
    })
    res.end(body)
}

function ok(res, data, msg = 'ok') {
    send(res, 200, { code: 200, success: true, msg, data })
}

function fail(res, status, msg) {
    send(res, status, { code: status, success: false, msg, data: null })
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0
        const chunks = []
        req.on('data', (chunk) => {
            size += chunk.length
            if (size > 1_048_576) {
                reject(new Error('请求体过大'))
                req.destroy()
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => {
            if (!chunks.length) {
                resolve({})
                return
            }
            try {
                const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
                resolve(parsed && typeof parsed === 'object' ? parsed : {})
            }
            catch {
                reject(new Error('请求体不是合法 JSON'))
            }
        })
        req.on('error', reject)
    })
}

function signProof(proof) {
    const payload = JSON.stringify({
        nonce: proof.nonce,
        prizeId: String(proof.prizeId),
        applied: proof.applied.map(a => [a.designationId, String(a.personId)]),
        issuedAt: proof.issuedAt,
    })
    return crypto.createHmac('sha256', Buffer.from(store.secret, 'hex')).update(payload).digest('hex')
}

// ---------------- 业务处理 ----------------

function validatePassword(password) {
    return typeof password === 'string' && password.length >= 4
}

function setCredential(password) {
    const salt = crypto.randomBytes(16).toString('hex')
    store.credential = {
        algo: 'pbkdf2-sha256',
        salt,
        hash: hashPassword(password, salt, PBKDF2_ITERATIONS),
        iterations: PBKDF2_ITERATIONS,
        updatedAt: new Date().toISOString(),
    }
}

function invalidateAllSessions() {
    sessions.clear()
}

function handleHealth(res) {
    ok(res, {
        service: 'log-lottery-designated',
        version: 1,
        hasPassword: !!store.credential,
        passwordUpdatedAt: store.credential?.updatedAt || '',
        passwordAlgo: store.credential ? `PBKDF2-HMAC-SHA256 · ${store.credential.iterations} iterations` : '',
        designationCount: store.designations.length,
        auditCount: store.auditLog.length,
        serverTime: nowText(),
    })
}

function handleState(res) {
    ok(res, publicState())
}

async function handleSetup(req, res) {
    const body = await readBody(req)
    if (store.credential) {
        fail(res, 409, '已设置管理员密码，不能重复初始化')
        return
    }
    if (!validatePassword(body.password)) {
        fail(res, 400, '管理员密码至少 4 位')
        return
    }
    setCredential(body.password)
    saveStore()
    const session = createSession()
    ok(res, { ...session, state: publicState() }, '管理员密码已设置')
}

async function handleLogin(req, res, ip) {
    const throttle = checkLoginThrottle(ip)
    if (throttle.blocked) {
        fail(res, 429, `密码错误次数过多，请 ${throttle.retryAfterSec} 秒后重试`)
        return
    }
    const body = await readBody(req)
    const credential = store.credential
    if (!credential) {
        fail(res, 409, '尚未设置管理员密码')
        return
    }
    if (typeof body.password !== 'string' || !body.password) {
        fail(res, 400, '请输入管理员密码')
        return
    }
    const hash = hashPassword(body.password, credential.salt, credential.iterations)
    if (!safeEqualHex(hash, credential.hash)) {
        recordLoginFail(ip)
        fail(res, 401, '密码错误')
        return
    }
    clearLoginFails(ip)
    const session = createSession()
    ok(res, { ...session, state: publicState() }, '验证通过')
}

function handleLogout(req, res) {
    const token = getToken(req)
    if (token) {
        sessions.delete(token)
    }
    ok(res, { ok: true }, '已退出')
}

async function handleChangePassword(req, res, token) {
    const body = await readBody(req)
    const credential = store.credential
    if (!credential) {
        fail(res, 409, '尚未设置管理员密码')
        return
    }
    const oldHash = hashPassword(String(body.oldPassword || ''), credential.salt, credential.iterations)
    if (!safeEqualHex(oldHash, credential.hash)) {
        fail(res, 400, '原密码错误')
        return
    }
    if (!validatePassword(body.newPassword)) {
        fail(res, 400, '新密码至少 4 位')
        return
    }
    setCredential(body.newPassword)
    appendAudit({ action: 'changePassword', detail: '管理员修改了管理密码' })
    saveStore()
    // 只保留当前会话，其他登录失效
    for (const key of [...sessions.keys()]) {
        if (key !== token) {
            sessions.delete(key)
        }
    }
    ok(res, { state: publicState() }, '密码已更新')
}

function handleReset(res) {
    const count = store.designations.length
    const pendingCount = store.designations.filter(d => d.status === 'pending').length
    store.credential = null
    store.designations = []
    appendAudit({
        action: 'resetAdmin',
        detail: `重置管理员密码，同时清空 ${count} 条指定记录（其中待兑现 ${pendingCount} 条；审计日志保留）`,
    })
    saveStore()
    invalidateAllSessions()
    ok(res, { state: publicState() }, '已重置管理员密码并清空指定记录')
}

async function handleDesignate(req, res) {
    const body = await readBody(req)
    const prizeId = body.prizeId === undefined || body.prizeId === null ? '' : String(body.prizeId)
    const personId = body.personId
    if (!prizeId || personId === undefined || personId === null || personId === '') {
        fail(res, 400, '缺少奖品或人员信息')
        return
    }
    const prizeName = String(body.prizeName || '')
    const personName = String(body.personName || '')
    const personUid = String(body.personUid || '')
    const note = String(body.note || '').trim()

    const pending = store.designations.filter(d => d.prizeId === prizeId && d.status === 'pending')
    if (pending.some(d => String(d.personId) === String(personId))) {
        fail(res, 400, '该人员在此奖项下已有待兑现的指定')
        return
    }
    const remainingSlots = Number(body.remainingSlots)
    if (Number.isFinite(remainingSlots) && remainingSlots >= 0 && pending.length >= remainingSlots) {
        fail(res, 400, '该奖品的待兑现指定名额已满')
        return
    }

    const entry = {
        id: newId('dsg'),
        prizeId,
        prizeName,
        personId: typeof personId === 'number' ? personId : (Number.isFinite(Number(personId)) ? Number(personId) : String(personId)),
        personName,
        personUid,
        note,
        status: 'pending',
        createdAt: nowText(),
        createdBy: String(body.createdBy || '管理员'),
    }
    store.designations.push(entry)
    appendAudit({
        action: 'designate',
        prizeId: entry.prizeId,
        prizeName: entry.prizeName,
        personId: entry.personId,
        personName: entry.personName,
        detail: entry.note || undefined,
    })
    saveStore()
    ok(res, { designation: entry, state: publicState() }, '已添加指定')
}

async function handleRevoke(req, res) {
    const body = await readBody(req)
    const target = store.designations.find(d => d.id === String(body.id || ''))
    if (!target || target.status !== 'pending') {
        fail(res, 400, '该指定不存在或已不可撤销')
        return
    }
    target.status = 'void'
    target.statusReason = '管理员撤销'
    appendAudit({
        action: 'revoke',
        prizeId: target.prizeId,
        prizeName: target.prizeName,
        personId: target.personId,
        personName: target.personName,
        detail: target.statusReason,
    })
    saveStore()
    ok(res, { state: publicState() }, '指定已撤销')
}

function handleClear(res) {
    if (!store.designations.length) {
        fail(res, 400, '当前没有指定记录')
        return
    }
    const count = store.designations.length
    const pendingCount = store.designations.filter(d => d.status === 'pending').length
    store.designations = []
    appendAudit({ action: 'clear', detail: `清空全部指定记录：共 ${count} 条（其中待兑现 ${pendingCount} 条）` })
    saveStore()
    ok(res, { state: publicState() }, '已清空指定记录')
}

async function handleResolve(req, res) {
    const body = await readBody(req)
    const prizeId = String(body.prizeId ?? '')
    const prizeName = String(body.prizeName || '')
    const maxCount = Math.max(0, Number(body.maxCount) || 0)
    const poolIds = new Set((Array.isArray(body.pool) ? body.pool : []).map(id => String(id)))

    const pending = store.designations.filter(d => d.prizeId === prizeId && d.status === 'pending')
    const applied = []
    const voided = []
    let changed = false

    for (const item of pending) {
        if (!poolIds.has(String(item.personId))) {
            item.status = 'void'
            item.statusReason = '抽奖时该人员不在可抽取名单中（已中奖或已被移除）'
            appendAudit({
                action: 'void',
                prizeId: item.prizeId,
                prizeName: item.prizeName,
                personId: item.personId,
                personName: item.personName,
                detail: item.statusReason,
            })
            voided.push({ designationId: item.id, personId: item.personId })
            changed = true
            continue
        }
        if (applied.length >= maxCount) {
            continue
        }
        applied.push({ designationId: item.id, personId: item.personId })
    }

    let proof = null
    if (applied.length > 0) {
        pruneProofs()
        const issuedAt = Date.now()
        const nonce = crypto.randomBytes(16).toString('hex')
        const record = { nonce, prizeId, prizeName, applied, issuedAt }
        record.signature = signProof(record)
        store.proofs[nonce] = record
        proof = { nonce: record.nonce, issuedAt: record.issuedAt, signature: record.signature }
        changed = true
    }
    if (changed) {
        saveStore()
    }
    ok(res, {
        applied,
        appliedIds: applied.map(a => a.designationId),
        personIds: applied.map(a => a.personId),
        voided,
        proof,
        state: publicState(),
    }, applied.length ? `解析到 ${applied.length} 个指定名额（服务端签发抽奖凭证）` : '本轮无指定名额')
}

async function handleFulfill(req, res) {
    const body = await readBody(req)
    const prizeId = String(body.prizeId ?? '')
    const proofIn = body.proof
    if (!proofIn || typeof proofIn !== 'object' || typeof proofIn.nonce !== 'string') {
        fail(res, 400, '缺少服务端抽奖凭证')
        return
    }
    const record = store.proofs[proofIn.nonce]
    if (!record || String(record.prizeId) !== prizeId) {
        fail(res, 403, '抽奖凭证无效或已过期')
        return
    }
    if (Date.now() - record.issuedAt > PROOF_TTL_MS) {
        delete store.proofs[proofIn.nonce]
        saveStore()
        fail(res, 403, '抽奖凭证已过期')
        return
    }
    if (String(proofIn.signature || '') !== record.signature || !safeEqualHex(signProof(record), record.signature)) {
        fail(res, 403, '抽奖凭证签名校验失败')
        return
    }

    const winnerIds = new Set((Array.isArray(body.winnerIds) ? body.winnerIds : []).map(id => String(id)))
    let fulfilled = 0
    for (const applied of record.applied) {
        if (!winnerIds.has(String(applied.personId))) {
            continue
        }
        const target = store.designations.find(d => d.id === applied.designationId)
        if (!target || target.status !== 'pending') {
            continue
        }
        target.status = 'fulfilled'
        target.fulfilledAt = nowText()
        appendAudit({
            action: 'fulfill',
            prizeId: target.prizeId,
            prizeName: target.prizeName,
            personId: target.personId,
            personName: target.personName,
            detail: '抽奖结果已确认，指定名额兑现',
        })
        fulfilled += 1
    }
    if (fulfilled > 0) {
        saveStore()
    }
    ok(res, { fulfilled, state: publicState() }, fulfilled ? `已兑现 ${fulfilled} 个指定名额` : '没有需要兑现的指定名额')
}

// ---------------- 路由 ----------------

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', 'http://localhost')
        const pathname = url.pathname.replace(/\/+$/, '') || '/'
        const method = (req.method || 'GET').toUpperCase()

        if (method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type, Authorization',
                'Access-Control-Max-Age': '86400',
            })
            res.end()
            return
        }

        const ip = req.socket.remoteAddress || 'unknown'

        if (pathname === '/api/designated/health' && method === 'GET') {
            handleHealth(res)
            return
        }
        if (pathname === '/api/designated/state' && method === 'GET') {
            handleState(res)
            return
        }
        if (pathname === '/api/designated/setup' && method === 'POST') {
            await handleSetup(req, res)
            return
        }
        if (pathname === '/api/designated/login' && method === 'POST') {
            await handleLogin(req, res, ip)
            return
        }
        if (pathname === '/api/designated/reset' && method === 'POST') {
            handleReset(res)
            return
        }
        if (pathname === '/api/designated/resolve' && method === 'POST') {
            await handleResolve(req, res)
            return
        }
        if (pathname === '/api/designated/fulfill' && method === 'POST') {
            await handleFulfill(req, res)
            return
        }
        if (pathname === '/api/designated/logout' && method === 'POST') {
            handleLogout(req, res)
            return
        }

        // 以下接口需要管理员会话
        const authRoutes = new Set([
            '/api/designated/password',
            '/api/designated/designate',
            '/api/designated/revoke',
            '/api/designated/clear',
        ])
        if (authRoutes.has(pathname) && method === 'POST') {
            const token = requireAuth(req)
            if (!token) {
                fail(res, 401, '未登录或会话已过期')
                return
            }
            if (pathname === '/api/designated/password') {
                await handleChangePassword(req, res, token)
                return
            }
            if (pathname === '/api/designated/designate') {
                await handleDesignate(req, res)
                return
            }
            if (pathname === '/api/designated/revoke') {
                await handleRevoke(req, res)
                return
            }
            if (pathname === '/api/designated/clear') {
                handleClear(res)
                return
            }
        }

        fail(res, 404, '接口不存在')
    }
    catch (error) {
        console.error('[designated-server] 请求处理异常:', error)
        fail(res, 400, error?.message || '请求处理失败')
    }
})

server.listen(PORT, HOST, () => {
    console.log(`[designated-server] listening on http://${HOST}:${PORT}`)
    console.log(`[designated-server] data file: ${DATA_FILE}`)
})
