/**
 * 自包含数据包（.lottery JSON）
 * ------------------------------------------------------------------
 * 把本程序所有分散存储的数据汇总为一个可整体复制的文件：
 *   - Dexie / IndexedDB：人员名单、中奖名单、弹幕消息、手机消息
 *   - localforage / IndexedDB：图片(imgStore)、音乐(audioStore) 二进制
 *   - localStorage：globalConfig / prizeConfig / serverConfig / theme
 *
 * 二进制统一编码为 dataURL 内联，因此复制这一个文件即可在别的电脑 /
 * 别的浏览器完整还原全部数据与头像，实现「复制给别人时一起带走」。
 */

import type { IPersonConfig } from '@/types/storeType'
import Dexie from 'dexie'
import localforage from 'localforage'

export const PACKAGE_FORMAT = 'log-lottery-package'
export const PACKAGE_VERSION = 1
export const PACKAGE_EXT = 'lottery'
export const DEFAULT_PACKAGE_NAME = 'lottery-data.lottery'

export interface LotteryPackage {
    format: string
    version: number
    exportedAt: string
    appVersion: string
    counts: {
        persons: number
        winners: number
        images: number
        audio: number
        messages: number
    }
    localStorage: Record<string, string | null>
    dexie: {
        person?: Record<string, any[]>
        msgList?: Record<string, any[]>
        userMsg?: Record<string, any[]>
    }
    localforage: {
        imgStore?: Record<string, { data: string, fileName?: string }>
        audioStore?: Record<string, { data: string, fileName?: string }>
    }
}

/** Blob / ArrayBuffer -> dataURL */
function blobToDataUrl(value: any): Promise<string> {
    return new Promise((resolve, reject) => {
        try {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(new Error('二进制数据读取失败'))
            if (value instanceof Blob) {
                reader.readAsDataURL(value)
            }
            else {
                reader.readAsDataURL(new Blob([value]))
            }
        }
        catch (err) {
            reject(err)
        }
    })
}

/** dataURL -> Blob */
export function dataUrlToBlob(dataUrl: string): Blob {
    const [head, body] = dataUrl.split(',')
    const mimeMatch = head.match(/data:([^;]+)/)
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream'
    if (head.includes(';base64')) {
        const binary = atob(body)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i)
        }
        return new Blob([bytes], { type: mime })
    }
    return new Blob([decodeURIComponent(body)], { type: mime })
}

/** 判断一个 Dexie 数据库是否存在表 */
async function dexieTableExists(db: Dexie, table: string): Promise<boolean> {
    try {
        await db.table(table).toArray()
        return true
    }
    catch {
        return false
    }
}

/** 读取一个 Dexie 库的所有表数据 */
async function dumpDexieDb(dbName: string, tables: string[]): Promise<Record<string, any[]> | undefined> {
    try {
        if (!(await Dexie.exists(dbName))) {
            return undefined
        }
        const db = new Dexie(dbName)
        const schema: Record<string, string> = {}
        for (const table of tables) {
            schema[table] = 'id,dateTime,type,uid,createTime'
        }
        db.version(1).stores(schema)
        const result: Record<string, any[]> = {}
        for (const table of tables) {
            if (await dexieTableExists(db, table)) {
                result[table] = await db.table(table).toArray()
            }
        }
        db.close()
        return result
    }
    catch (error) {
        console.warn(`[dataPackage] dump Dexie "${dbName}" failed:`, error)
        return undefined
    }
}

/** 读取一个 localforage store 的所有数据并转为 dataURL */
async function dumpLocalforage(storeName: string): Promise<Record<string, { data: string, fileName?: string }>> {
    const store = localforage.createInstance({ name: storeName })
    const result: Record<string, { data: string, fileName?: string }> = {}
    await store.iterate((value: any, key: string) => {
        const rawData = value?.data ?? value
        return blobToDataUrl(rawData).then((dataUrl) => {
            result[key] = {
                data: dataUrl,
                fileName: value?.fileName,
            }
        })
    })
    return result
}

/** 收集全部数据，构建数据包对象 */
export async function collectPackage(): Promise<LotteryPackage> {
    // designatedWinnerConfig 为「指定中奖」的指定名单与审计日志；管理员密码哈希不随数据包导出
    const lsKeys = ['globalConfig', 'prizeConfig', 'serverConfig', 'theme', 'designatedWinnerConfig', 'designatedServerConfig']
    const localStorageData: Record<string, string | null> = {}
    for (const key of lsKeys) {
        localStorageData[key] = localStorage.getItem(key)
    }

    const person = await dumpDexieDb('person', ['allPersonList', 'alreadyPersonList'])
    const msgList = await dumpDexieDb('msgList', ['msgList'])
    const userMsg = await dumpDexieDb('userMsg', ['userMsg'])

    const imgStore = await dumpLocalforage('imgStore')
    const audioStore = await dumpLocalforage('audioStore')

    const persons = person?.allPersonList || []
    const winners = person?.alreadyPersonList || []
    let messageCount = 0
    for (const table of Object.values(msgList || {})) {
        messageCount += table.length
    }
    for (const table of Object.values(userMsg || {})) {
        messageCount += table.length
    }

    return {
        format: PACKAGE_FORMAT,
        version: PACKAGE_VERSION,
        exportedAt: new Date().toISOString(),
        appVersion: '0.6.0-5',
        counts: {
            persons: persons.length,
            winners: winners.length,
            images: Object.keys(imgStore).length,
            audio: Object.keys(audioStore).length,
            messages: messageCount,
        },
        localStorage: localStorageData,
        dexie: { person, msgList, userMsg },
        localforage: { imgStore, audioStore },
    }
}

/** 收集并序列化为字符串 */
export async function buildPackageString(): Promise<{ text: string, pkg: LotteryPackage }> {
    const pkg = await collectPackage()
    return { text: JSON.stringify(pkg), pkg }
}

/** 校验数据包结构 */
export function validatePackage(data: any): { ok: boolean, reason?: string, pkg?: LotteryPackage } {
    if (!data || typeof data !== 'object') {
        return { ok: false, reason: '文件内容不是合法的 JSON 对象' }
    }
    if (data.format !== PACKAGE_FORMAT) {
        return { ok: false, reason: '这不是 log-lottery 数据包（format 不匹配）' }
    }
    if (typeof data.version !== 'number' || data.version > PACKAGE_VERSION) {
        return { ok: false, reason: `数据包版本不受支持（当前支持 <= ${PACKAGE_VERSION}）` }
    }
    if (!data.dexie || !data.localforage || !data.localStorage) {
        return { ok: false, reason: '数据包结构不完整' }
    }
    return { ok: true, pkg: data as LotteryPackage }
}

/** 恢复一个 Dexie 库的所有表 */
async function restoreDexieDb(dbName: string, dump: Record<string, any[]> | undefined): Promise<void> {
    if (!dump) {
        return
    }
    try {
        const db = new Dexie(dbName)
        const schema: Record<string, string> = {}
        for (const table of Object.keys(dump)) {
            schema[table] = 'id,dateTime,type,uid,createTime'
        }
        db.version(1).stores(schema)
        await db.open()
        for (const [table, rows] of Object.entries(dump)) {
            await db.table(table).clear()
            if (rows.length) {
                await db.table(table).bulkPut(rows)
            }
        }
        db.close()
    }
    catch (error) {
        console.warn(`[dataPackage] restore Dexie "${dbName}" failed:`, error)
    }
}

/** 恢复一个 localforage store */
async function restoreLocalforage(storeName: string, dump: Record<string, { data: string, fileName?: string }> | undefined): Promise<void> {
    if (!dump) {
        return
    }
    try {
        const store = localforage.createInstance({ name: storeName })
        await store.clear()
        for (const [key, item] of Object.entries(dump)) {
            await store.setItem(key, {
                data: dataUrlToBlob(item.data),
                fileName: item.fileName,
            })
        }
    }
    catch (error) {
        console.warn(`[dataPackage] restore localforage "${storeName}" failed:`, error)
    }
}

/** 应用数据包，完整还原所有存储。成功调用方应 reload 页面。 */
export async function applyPackage(pkg: LotteryPackage): Promise<void> {
    // 1. Dexie
    await restoreDexieDb('person', pkg.dexie.person)
    await restoreDexieDb('msgList', pkg.dexie.msgList)
    await restoreDexieDb('userMsg', pkg.dexie.userMsg)

    // 2. localforage
    await restoreLocalforage('imgStore', pkg.localforage.imgStore)
    await restoreLocalforage('audioStore', pkg.localforage.audioStore)

    // 3. localStorage（配置）
    for (const [key, value] of Object.entries(pkg.localStorage)) {
        if (value === null) {
            localStorage.removeItem(key)
        }
        else {
            localStorage.setItem(key, value)
        }
    }
}

/** 统计当前人员头像本地化情况 */
export function countLocalAvatars(persons: IPersonConfig[]): { local: number, remote: number, empty: number } {
    let local = 0
    let remote = 0
    let empty = 0
    for (const p of persons) {
        const avatar = p.avatar
        if (!avatar || !avatar.trim()) {
            empty++
        }
        else if (/^data:image\//i.test(avatar.trim())) {
            local++
        }
        else {
            remote++
        }
    }
    return { local, remote, empty }
}
