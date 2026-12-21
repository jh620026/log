/**
 * 指定中奖「服务端校验」客户端
 * ------------------------------------------------------------------
 * 配置保存在 localStorage['designatedServerConfig']（随数据包导出）：
 *   { enabled: boolean, baseUrl: 'http://192.168.x.x:8787' }
 * 管理员 token 只保存在内存（刷新页面即失效，需重新输密码），不落盘。
 * 对应服务端见 designated-server/server.mjs。
 */
export const DESIGNATED_SERVER_CONFIG_KEY = 'designatedServerConfig'

export interface DesignatedServerConfig {
    enabled: boolean
    baseUrl: string
}

export class DesignatedServerError extends Error {
    code: number
    network: boolean

    constructor(message: string, code = 0, network = false) {
        super(message)
        this.name = 'DesignatedServerError'
        this.code = code
        this.network = network
    }
}

export function normalizeBaseUrl(raw: string): string {
    let url = String(raw || '').trim()
    if (!url) {
        return ''
    }
    if (!/^https?:\/\//i.test(url)) {
        url = `http://${url}`
    }
    return url.replace(/\/+$/, '')
}

export function getServerConfig(): DesignatedServerConfig {
    try {
        const raw = localStorage.getItem(DESIGNATED_SERVER_CONFIG_KEY)
        if (!raw) {
            return { enabled: false, baseUrl: '' }
        }
        const data = JSON.parse(raw)
        return {
            enabled: data?.enabled === true,
            baseUrl: normalizeBaseUrl(data?.baseUrl || ''),
        }
    }
    catch {
        return { enabled: false, baseUrl: '' }
    }
}

export function saveServerConfig(config: DesignatedServerConfig): DesignatedServerConfig {
    const normalized: DesignatedServerConfig = {
        enabled: config.enabled === true,
        baseUrl: normalizeBaseUrl(config.baseUrl),
    }
    localStorage.setItem(DESIGNATED_SERVER_CONFIG_KEY, JSON.stringify(normalized))
    return normalized
}

/** 是否启用了服务端校验（启用且填写了地址） */
export function isServerMode(): boolean {
    const config = getServerConfig()
    return config.enabled && !!config.baseUrl
}

let serverToken = ''

export function getServerToken(): string {
    return serverToken
}

export function setServerToken(token: string): void {
    serverToken = token || ''
}

export function clearServerToken(): void {
    serverToken = ''
}

export interface ServerState {
    hasPassword: boolean
    passwordUpdatedAt: string
    passwordAlgo: string
    designations: any[]
    auditLog: any[]
    updatedAt: string
    serverTime: string
}

export interface ServerHealth {
    service: string
    version: number
    hasPassword: boolean
    passwordUpdatedAt: string
    passwordAlgo?: string
    designationCount: number
    auditCount: number
    serverTime: string
}

export interface ServerSession {
    token: string
    expiresAt: number
    state: ServerState
}

export interface ServerProof {
    nonce: string
    issuedAt: number
    signature: string
}

export interface ServerResolveResult {
    applied: { designationId: string, personId: number | string }[]
    appliedIds: string[]
    personIds: (number | string)[]
    voided: { designationId: string, personId: number | string }[]
    proof: ServerProof | null
    state: ServerState
}

async function request<T>(
    path: string,
    options: { method?: 'GET' | 'POST', body?: any, auth?: boolean, timeoutMs?: number } = {},
): Promise<T> {
    const config = getServerConfig()
    if (!config.baseUrl) {
        throw new DesignatedServerError('尚未配置校验服务地址', 0, true)
    }
    const method = options.method || 'POST'
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000)
    const headers: Record<string, string> = {}
    if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json'
    }
    if (options.auth !== false && serverToken) {
        headers.Authorization = `Bearer ${serverToken}`
    }
    let response: Response
    try {
        const res = await fetch(`${config.baseUrl}${path}`, {
            method,
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: controller.signal,
        })
        response = res
    }
    catch (error: any) {
        const aborted = error?.name === 'AbortError'
        throw new DesignatedServerError(
            aborted ? '校验服务响应超时' : `无法连接校验服务（${config.baseUrl}）`,
            0,
            true,
        )
    }
    finally {
        clearTimeout(timer)
    }

    let payload: any = null
    try {
        payload = await response.json()
    }
    catch {
        // 非 JSON 响应
    }
    if (!response.ok || !payload?.success) {
        const msg = payload?.msg || `校验服务返回错误（HTTP ${response.status}）`
        throw new DesignatedServerError(msg, payload?.code ?? response.status, false)
    }
    return payload.data as T
}

export function apiHealth(): Promise<ServerHealth> {
    return request<ServerHealth>('/api/designated/health', { method: 'GET', auth: false, timeoutMs: 5000 })
}

export function apiState(): Promise<ServerState> {
    return request<ServerState>('/api/designated/state', { method: 'GET', auth: false })
}

export function apiSetup(password: string): Promise<ServerSession> {
    return request<ServerSession>('/api/designated/setup', { body: { password }, auth: false })
}

export function apiLogin(password: string): Promise<ServerSession> {
    return request<ServerSession>('/api/designated/login', { body: { password }, auth: false })
}

export function apiLogout(): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/api/designated/logout', { body: {} })
}

export function apiChangePassword(oldPassword: string, newPassword: string): Promise<{ state: ServerState }> {
    return request<{ state: ServerState }>('/api/designated/password', { body: { oldPassword, newPassword } })
}

export function apiReset(): Promise<{ state: ServerState }> {
    return request<{ state: ServerState }>('/api/designated/reset', { body: {}, auth: false })
}

export function apiDesignate(payload: {
    prizeId: string
    prizeName: string
    personId: number | string
    personName: string
    personUid: string
    note: string
    remainingSlots?: number
}): Promise<{ designation: any, state: ServerState }> {
    return request<{ designation: any, state: ServerState }>('/api/designated/designate', { body: payload })
}

export function apiRevoke(id: string): Promise<{ state: ServerState }> {
    return request<{ state: ServerState }>('/api/designated/revoke', { body: { id } })
}

export function apiClear(): Promise<{ state: ServerState }> {
    return request<{ state: ServerState }>('/api/designated/clear', { body: {} })
}

export function apiResolve(payload: {
    prizeId: string
    prizeName: string
    pool: (number | string)[]
    maxCount: number
}): Promise<ServerResolveResult> {
    return request<ServerResolveResult>('/api/designated/resolve', { body: payload, auth: false })
}

export function apiFulfill(payload: {
    prizeId: string
    winnerIds: (number | string)[]
    proof: ServerProof
}): Promise<{ fulfilled: number, state: ServerState }> {
    return request<{ fulfilled: number, state: ServerState }>('/api/designated/fulfill', { body: payload, auth: false })
}
