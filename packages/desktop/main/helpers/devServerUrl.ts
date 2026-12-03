const DEV_SERVER_PORT_PATTERN = /^\d{1,5}$/
const MIN_DEV_SERVER_PORT = 1
const MAX_DEV_SERVER_PORT = 65535
const DEFAULT_DEV_SERVER_PORT = 3000

/**
 * Parses the renderer dev-server port that nextron hands to the main process
 * as a command line argument (`electron . <port> [options]`).
 */
export function parseDevServerPort(rawPort: string | undefined): number {
    if (rawPort === undefined || rawPort === '') {
        return DEFAULT_DEV_SERVER_PORT
    }

    const port = Number.parseInt(rawPort, 10)

    if (!DEV_SERVER_PORT_PATTERN.test(rawPort) || !Number.isInteger(port) || port < MIN_DEV_SERVER_PORT || port > MAX_DEV_SERVER_PORT) {
        throw new Error(`Invalid renderer dev-server port: ${rawPort}`)
    }

    return port
}
