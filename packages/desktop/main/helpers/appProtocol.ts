import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, net, protocol, session } from 'electron'
import { resolveAppFile } from './appFiles'

export const APP_SCHEME = 'app'

/**
 * Serves the exported renderer from `<app path>/<directory>` on app://, so a reload of any page
 * (including dynamic routes) finds its file, see appFiles.ts. Must be called before the app is ready.
 */
export function serveAppDirectory(directory: string): void {
    const root = path.resolve(app.getAppPath(), directory)

    protocol.registerSchemesAsPrivileged([{
        scheme: APP_SCHEME,
        privileges: {
            standard: true,
            secure: true,
            allowServiceWorkers: true,
            supportFetchAPI: true,
            corsEnabled: true,
            stream: true,
            codeCache: true,
        },
    }])

    app.on('ready', () => {
        session.defaultSession.protocol.handle(APP_SCHEME, async (request) => {
            const file = await resolveAppFile(root, new URL(request.url).pathname)
            if (!file) {
                return new Response(null, { status: 404, statusText: 'Not Found' })
            }

            const response = await net.fetch(pathToFileURL(file).toString())
            if (!file.endsWith('.map')) {
                return response
            }

            // DevTools only reads source maps served as JSON.
            return new Response(await response.arrayBuffer(), {
                status: response.status,
                statusText: response.statusText,
                headers: { ...Object.fromEntries(response.headers.entries()), 'content-type': 'application/json' },
            })
        })
    })
}
