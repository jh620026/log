import { describe, expect, it } from 'vitest'
import { DEFAULT_ROUTE_BASE, resolveRouteBase } from '@/utils/appBase'

describe('resolveRouteBase', () => {
    it('keeps a valid absolute sub path and strips the trailing slash', () => {
        expect(resolveRouteBase('/log/')).toBe('/log')
        expect(resolveRouteBase('/log-lottery/')).toBe('/log-lottery')
    })

    it('works without trailing slash', () => {
        expect(resolveRouteBase('/log')).toBe('/log')
        expect(resolveRouteBase('/log-lottery')).toBe('/log-lottery')
    })

    it('supports nested sub paths', () => {
        expect(resolveRouteBase('/a/b/c/')).toBe('/a/b/c')
        expect(resolveRouteBase('/a/b/c')).toBe('/a/b/c')
    })

    it('falls back to the default base for tauri / file mode relative bases', () => {
        expect(resolveRouteBase('./')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase('.')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase('../')).toBe(DEFAULT_ROUTE_BASE)
    })

    it('falls back to the default base for the root path', () => {
        expect(resolveRouteBase('/')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase('///')).toBe(DEFAULT_ROUTE_BASE)
    })

    it('falls back to the default base for empty or missing values', () => {
        expect(resolveRouteBase('')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase('   ')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase()).toBe(DEFAULT_ROUTE_BASE)
    })

    it('falls back to the default base for absolute urls without a leading slash', () => {
        expect(resolveRouteBase('log/')).toBe(DEFAULT_ROUTE_BASE)
        expect(resolveRouteBase('https://example.com/log/')).toBe(DEFAULT_ROUTE_BASE)
    })

    it('normalizes duplicated slashes', () => {
        expect(resolveRouteBase('//log//')).toBe('/log')
        expect(resolveRouteBase('/log//lottery/')).toBe('/log/lottery')
    })

    it('trims surrounding whitespace', () => {
        expect(resolveRouteBase('  /log/  ')).toBe('/log')
    })

    it('always returns a value starting with a slash and never ending with one', () => {
        const inputs: (string | undefined)[] = [
            '/log/',
            '/log-lottery/',
            './',
            '.',
            '/',
            '',
            undefined,
            '//a//b//',
        ]
        inputs.forEach((input) => {
            const result = resolveRouteBase(input)
            expect(result.startsWith('/')).toBe(true)
            expect(result.length).toBeGreaterThan(1)
            expect(result.endsWith('/')).toBe(false)
        })
    })

    it('exposes the historical default base', () => {
        expect(DEFAULT_ROUTE_BASE).toBe('/log-lottery')
    })
})
