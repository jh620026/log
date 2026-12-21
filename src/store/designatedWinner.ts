/**
 * 指定中奖（公开管理功能）
 * ------------------------------------------------------------------
 * 设计原则：这是主办方公开使用的「指定名额」能力，不是隐蔽后门。
 *   - 指定记录在抽奖界面以「已指定」标识展示；
 *   - 任何新增 / 撤销 / 清空 / 兑现 / 失效都写入审计日志，只增不删；
 *   - 抽奖时指定人员若已不在可抽取名单中（已中奖或被移除），该指定
 *     会被标记为「已失效」并记入日志，而不是偷偷顶替随机结果。
 *
 * 数据持久化在 localStorage['designatedWinnerConfig']，并随数据包导出。
 */
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import type { ServerProof, ServerState } from '@/utils/designatedServer'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { apiFulfill, apiResolve } from '@/utils/designatedServer'

export const DESIGNATED_STORAGE_KEY = 'designatedWinnerConfig'

export type DesignationStatus = 'pending' | 'fulfilled' | 'void'

export type AuditAction = 'designate' | 'revoke' | 'fulfill' | 'void' | 'clear' | 'resetAdmin' | 'changePassword'

export interface DesignatedWinner {
    id: string
    prizeId: string
    prizeName: string
    personId: number
    personName: string
    personUid: string
    note: string
    status: DesignationStatus
    createdAt: string
    createdBy: string
    fulfilledAt?: string
    statusReason?: string
}

export interface DesignationAuditEntry {
    id: string
    time: string
    action: AuditAction
    prizeId?: string
    prizeName?: string
    personId?: number
    personName?: string
    detail?: string
}

interface PersistedDesignated {
    version: number
    designations: DesignatedWinner[]
    auditLog: DesignationAuditEntry[]
}

function now(): string {
    return dayjs().format('YYYY-MM-DD HH:mm:ss')
}

function newId(prefix: string): string {
    const rand = Math.random().toString(36).slice(2, 8)
    return `${prefix}_${Date.now().toString(36)}_${rand}`
}

function loadPersisted(): PersistedDesignated {
    try {
        const raw = localStorage.getItem(DESIGNATED_STORAGE_KEY)
        if (!raw) {
            return { version: 1, designations: [], auditLog: [] }
        }
        const data = JSON.parse(raw)
        return {
            version: 1,
            designations: Array.isArray(data?.designations) ? data.designations : [],
            auditLog: Array.isArray(data?.auditLog) ? data.auditLog : [],
        }
    }
    catch {
        return { version: 1, designations: [], auditLog: [] }
    }
}

export const useDesignatedWinner = defineStore('designatedWinner', () => {
    const persisted = loadPersisted()
    const designations = ref<DesignatedWinner[]>(persisted.designations)
    const auditLog = ref<DesignationAuditEntry[]>(persisted.auditLog)
    /** 服务端模式：resolve 签发的一次性抽奖凭证（按奖品），仅存内存 */
    const pendingDrawProofs = new Map<string, ServerProof>()

    const pendingList = computed(() => designations.value.filter(d => d.status === 'pending'))

    function persist() {
        try {
            localStorage.setItem(DESIGNATED_STORAGE_KEY, JSON.stringify({
                version: 1,
                designations: designations.value,
                auditLog: auditLog.value,
            }))
        }
        catch (error) {
            console.warn('[designatedWinner] 持久化失败:', error)
        }
    }

    function appendAudit(entry: Omit<DesignationAuditEntry, 'id' | 'time'>) {
        auditLog.value.push({
            ...entry,
            id: newId('log'),
            time: now(),
        })
    }

    // ---------- 查询 ----------

    /** 某个奖品当前待兑现的指定数量 */
    function pendingCountForPrize(prizeId: string | number): number {
        const id = String(prizeId)
        return pendingList.value.filter(d => d.prizeId === id).length
    }

    /** 某个奖品下是否已对某人有待兑现的指定 */
    function hasPending(prizeId: string | number, personId: number | string): boolean {
        const id = String(prizeId)
        return pendingList.value.some(d => d.prizeId === id && String(d.personId) === String(personId))
    }

    // ---------- 管理操作 ----------

    function addDesignation(input: { prize: IPrizeConfig, person: IPersonConfig, note?: string, operator?: string }): DesignatedWinner {
        const entry: DesignatedWinner = {
            id: newId('dsg'),
            prizeId: String(input.prize.id),
            prizeName: input.prize.name,
            personId: input.person.id,
            personName: input.person.name,
            personUid: input.person.uid || '',
            note: (input.note || '').trim(),
            status: 'pending',
            createdAt: now(),
            createdBy: input.operator || '管理员',
        }
        designations.value.push(entry)
        appendAudit({
            action: 'designate',
            prizeId: entry.prizeId,
            prizeName: entry.prizeName,
            personId: entry.personId,
            personName: entry.personName,
            detail: entry.note || undefined,
        })
        persist()
        return entry
    }

    /** 撤销一条待兑现的指定（记录保留，状态变为已失效） */
    function revokeDesignation(id: string, detail = '管理员撤销'): boolean {
        const target = designations.value.find(d => d.id === id)
        if (!target || target.status !== 'pending') {
            return false
        }
        target.status = 'void'
        target.statusReason = detail
        appendAudit({
            action: 'revoke',
            prizeId: target.prizeId,
            prizeName: target.prizeName,
            personId: target.personId,
            personName: target.personName,
            detail,
        })
        persist()
        return true
    }

    /** 清空全部指定记录（审计日志保留） */
    function clearAll(): void {
        const count = designations.value.length
        const pendingCount = pendingList.value.length
        designations.value = []
        appendAudit({
            action: 'clear',
            detail: `清空全部官方需求记录：共 ${count} 条（其中待兑现 ${pendingCount} 条）`,
        })
        persist()
    }

    /** 重置管理员密码时调用：清空指定记录并留痕 */
    function resetForAdminReset(): void {
        const count = designations.value.length
        designations.value = []
        appendAudit({
            action: 'resetAdmin',
            detail: `重置进入密码，同时清空 ${count} 条官方需求记录（审计日志保留）`,
        })
        persist()
    }

    /** 记录一次密码修改 */
    function recordPasswordChanged(): void {
        appendAudit({ action: 'changePassword', detail: '修改了进入密码' })
        persist()
    }

    /**
     * 服务端模式：用服务端返回的权威状态覆盖本地缓存（指定名单 + 审计日志）。
     * 本地缓存只用于离线展示/导出，不再是判定依据。
     */
    function applyServerState(state: Pick<ServerState, 'designations' | 'auditLog'>): void {
        designations.value = Array.isArray(state.designations) ? (state.designations as DesignatedWinner[]) : []
        auditLog.value = Array.isArray(state.auditLog) ? (state.auditLog as DesignationAuditEntry[]) : []
        persist()
    }

    // ---------- 抽奖流程（服务端模式） ----------

    /**
     * 服务端模式下的指定名额解析：由服务端从权威名单中选出本轮必中人员并签发 proof。
     * 服务端不可达时抛错，调用方应放弃应用本地指定（不得用未校验的本地数据）。
     */
    async function resolveForDrawServer(
        prize: IPrizeConfig,
        pool: IPersonConfig[],
        maxCount: number,
    ): Promise<{ persons: IPersonConfig[], designationIds: string[], proofIssued: boolean }> {
        const key = String(prize.id)
        const res = await apiResolve({
            prizeId: key,
            prizeName: prize.name,
            pool: pool.map(p => p.id),
            maxCount,
        })
        applyServerState(res.state)
        if (res.proof) {
            pendingDrawProofs.set(key, res.proof)
        }
        else {
            pendingDrawProofs.delete(key)
        }
        const poolById = new Map(pool.map(p => [String(p.id), p]))
        const persons = res.personIds
            .map(id => poolById.get(String(id)))
            .filter((p): p is IPersonConfig => !!p)
        return { persons, designationIds: res.appliedIds, proofIssued: !!res.proof }
    }

    /**
     * 服务端模式下的指定兑现：必须携带 resolve 签发的 proof，服务端验签后才标记已兑现。
     * 本轮没有指定名额（无 proof）时直接返回，不请求服务端。
     */
    async function fulfillForWinnersServer(
        prize: IPrizeConfig,
        winners: IPersonConfig[],
    ): Promise<{ requested: boolean, fulfilled: number }> {
        const key = String(prize.id)
        const proof = pendingDrawProofs.get(key)
        if (!proof) {
            return { requested: false, fulfilled: 0 }
        }
        const res = await apiFulfill({
            prizeId: key,
            winnerIds: winners.map(w => w.id),
            proof,
        })
        pendingDrawProofs.delete(key)
        applyServerState(res.state)
        return { requested: true, fulfilled: res.fulfilled }
    }

    /** 清空内存中的抽奖凭证（放弃/取消抽奖、切换模式时调用） */
    function clearDrawProofs(): void {
        pendingDrawProofs.clear()
    }

    function hasDrawProof(prizeId: string | number): boolean {
        return pendingDrawProofs.has(String(prizeId))
    }

    // ---------- 抽奖流程 ----------

    /**
     * 抽奖开始时解析当前奖品的指定名额：
     *   - 待兑现、但人员已不在可抽取池中的 → 标记失效并记审计；
     *   - 仍在池中的按创建先后取前 maxCount 个，返回为「本轮必中」。
     * 返回的人员不改变随机结果的数量：总中奖人数仍等于 maxCount。
     */
    function resolveForDraw(prize: IPrizeConfig, pool: IPersonConfig[], maxCount: number): { persons: IPersonConfig[], designationIds: string[] } {
        const prizeId = String(prize.id)
        const pending = designations.value.filter(d => d.prizeId === prizeId && d.status === 'pending')
        if (!pending.length) {
            return { persons: [], designationIds: [] }
        }
        const poolById = new Map(pool.map(p => [String(p.id), p]))
        const picked: IPersonConfig[] = []
        const pickedIds: string[] = []
        let changed = false
        for (const item of pending) {
            const person = poolById.get(String(item.personId))
            if (!person) {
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
                changed = true
                continue
            }
            if (picked.length >= maxCount) {
                // 本轮名额已满，剩余指定留待下一轮
                continue
            }
            picked.push(person)
            pickedIds.push(item.id)
        }
        if (changed) {
            persist()
        }
        return { persons: picked, designationIds: pickedIds }
    }

    /** 本轮抽奖结果确认入账后调用：把其中的指定名额标记为已兑现 */
    function fulfillForWinners(prize: IPrizeConfig, winners: IPersonConfig[]): void {
        const prizeId = String(prize.id)
        const winnerIds = new Set(winners.map(w => String(w.id)))
        let changed = false
        for (const item of designations.value) {
            if (item.prizeId === prizeId && item.status === 'pending' && winnerIds.has(String(item.personId))) {
                item.status = 'fulfilled'
                item.fulfilledAt = now()
                appendAudit({
                    action: 'fulfill',
                    prizeId: item.prizeId,
                    prizeName: item.prizeName,
                    personId: item.personId,
                    personName: item.personName,
                    detail: '抽奖结果已确认，官方需求名额兑现',
                })
                changed = true
            }
        }
        if (changed) {
            persist()
        }
    }

    return {
        designations,
        auditLog,
        pendingList,
        pendingCountForPrize,
        hasPending,
        addDesignation,
        revokeDesignation,
        clearAll,
        resetForAdminReset,
        recordPasswordChanged,
        resolveForDraw,
        fulfillForWinners,
        applyServerState,
        resolveForDrawServer,
        fulfillForWinnersServer,
        clearDrawProofs,
        hasDrawProof,
    }
})
