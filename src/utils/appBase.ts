/**
 * 应用基础路径（路由前缀）解析工具。
 *
 * 背景：
 * - Web 端由 `vite.config.ts` 的 `base` 决定资源前缀，默认 `/log-lottery/`，
 *   部署到 GitHub Pages 项目站点时可通过 `VITE_BASE=/log/` 覆盖。
 * - 桌面端（Tauri）与 `mode === 'file'` 构建时 `base` 为 `'./'`，此时
 *   `import.meta.env.BASE_URL` 为 `'./'`，不能直接作为路由前缀使用，
 *   需要回退到历史固定值 `/log-lottery`（`createWebHistory()` / `createWebHashHistory()`
 *   下路由表均以 `/log-lottery/...` 注册）。
 */

/** 默认路由基础路径（原项目部署路径，也是 Tauri / file 模式的固定路径）。 */
export const DEFAULT_ROUTE_BASE = '/log-lottery'

/**
 * 将 Vite 的 `import.meta.env.BASE_URL` 归一化为可直接拼接路由前缀的绝对子路径。
 *
 * 规则：
 * 1. 只有以 `/` 开头且不是纯 `/` 的值才被视为真正的绝对子路径（如 `/log/` → `/log`）；
 * 2. 其余情况（`'./'`、`'.'`、`'/'`、`''`、`undefined`、相对路径等）一律回退到
 *    `DEFAULT_ROUTE_BASE`，以保持 Tauri / file 模式的原始行为；
 * 3. 返回值始终以 `/` 开头且不带尾部斜杠。
 *
 * @param baseUrl Vite 注入的 `import.meta.env.BASE_URL`，允许为空
 * @returns 归一化后的路由基础路径，例如 `/log`、`/log-lottery`
 */
export function resolveRouteBase(baseUrl?: string): string {
    if (typeof baseUrl !== 'string') {
        return DEFAULT_ROUTE_BASE
    }
    const trimmed = baseUrl.trim()
    // 必须是绝对子路径：以 `/` 开头（`./`、`.`、`file://` 等相对形式全部回退）
    if (!trimmed.startsWith('/')) {
        return DEFAULT_ROUTE_BASE
    }
    // 折叠重复斜杠并去掉尾部斜杠，例如 `//log//` → `/log`
    const normalized = trimmed.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
    // 纯 `/`（或折叠后为空）视为根路径，回退到默认子路径
    if (!normalized) {
        return DEFAULT_ROUTE_BASE
    }
    return normalized
}

/**
 * 当前构建实际使用的路由基础路径。
 * 全应用统一引用该常量，避免各处重复实现导致行为不一致。
 */
export const ROUTE_BASE: string = resolveRouteBase(import.meta.env.BASE_URL)
