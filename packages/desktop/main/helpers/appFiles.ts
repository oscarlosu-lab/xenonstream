import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Finds the file of the exported renderer that answers an app:// path.
 *
 * Next.js navigates to clean URLs such as /home or /stream/xcloud_1, but the export only has home.html and
 * stream/[serverid].html. Reloading the window (Ctrl+R / F5) asks for the clean URL, so it has to be mapped
 * back here: exact file, then `<path>.html`, then `<dir>/index.html`, then the dynamic route page
 * (`[param].html` or a `[param]` folder) at each level. Unknown pages fall back to the start page.
 *
 * Returns undefined when the path leaves the export folder or names a missing asset (a file with a
 * non-html extension), so the caller answers 404 instead of serving a page.
 */
export const APP_START_PAGE = 'home.html'

type Entry = { isFile: boolean; isDirectory: boolean }
export type AppFs = {
    stat(p: string): Promise<Entry | undefined>
    list(dir: string): Promise<string[]>
}

export const nodeAppFs: AppFs = {
    async stat(p) {
        try {
            const result = await fs.stat(p)
            return { isFile: result.isFile(), isDirectory: result.isDirectory() }
        } catch {
            return undefined
        }
    },
    async list(dir) {
        try {
            return await fs.readdir(dir)
        } catch {
            return []
        }
    },
}

const isDynamic = (name: string) => /^\[[^\]/\\]+\]$/.test(name)

export function isInside(root: string, target: string): boolean {
    const relative = path.relative(root, target)
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

async function asFile(fsys: AppFs, p: string): Promise<string | undefined> {
    return (await fsys.stat(p))?.isFile ? p : undefined
}

/** Walks the segments, swapping any missing one for the dynamic route entry of that folder. */
async function resolveDynamic(fsys: AppFs, root: string, segments: string[]): Promise<string | undefined> {
    let dir = root
    for (let i = 0; i < segments.length; i++) {
        const last = i === segments.length - 1
        const segment = segments[i]
        if (last) {
            const direct = await asFile(fsys, path.join(dir, segment + '.html'))
            if (direct) return direct
            const entries = await fsys.list(dir)
            const page = entries.find(name => name.endsWith('.html') && isDynamic(name.slice(0, -5)))
            return page ? asFile(fsys, path.join(dir, page)) : undefined
        }
        const next = path.join(dir, segment)
        if ((await fsys.stat(next))?.isDirectory) {
            dir = next
            continue
        }
        const entries = await fsys.list(dir)
        const folder = entries.find(isDynamic)
        if (!folder || !(await fsys.stat(path.join(dir, folder)))?.isDirectory) return undefined
        dir = path.join(dir, folder)
    }
    return undefined
}

export async function resolveAppFile(root: string, pathname: string, fsys: AppFs = nodeAppFs): Promise<string | undefined> {
    let decoded: string
    try {
        decoded = decodeURIComponent(pathname)
    } catch {
        return undefined
    }
    const target = path.join(root, decoded)
    if (!isInside(root, target)) return undefined

    const entry = await fsys.stat(target)
    if (entry?.isFile) return target
    if (entry?.isDirectory) {
        const index = await asFile(fsys, path.join(target, 'index.html'))
        if (index) return index
    }

    const extension = path.extname(target)
    if (extension && extension !== '.html') return undefined

    const withHtml = extension ? undefined : await asFile(fsys, target + '.html')
    if (withHtml) return withHtml

    const segments = path.relative(root, target).split(path.sep).filter(Boolean)
    if (extension === '.html' && segments.length > 0) {
        segments[segments.length - 1] = segments[segments.length - 1].slice(0, -5)
    }
    if (segments.length > 0) {
        const dynamic = await resolveDynamic(fsys, root, segments)
        if (dynamic) return dynamic
    }

    return asFile(fsys, path.join(root, APP_START_PAGE))
}
