import * as dotenv from 'dotenv'

// Loads a local .env file when present (development). In containers/Kubernetes
// the values come from real environment variables (ConfigMap / Secret).
dotenv.config({ quiet: true })

const toInt = (value, fallback) => {
    const parsed = Number.parseInt(value, 10)
    return Number.isNaN(parsed) ? fallback : parsed
}

const toBool = (value, fallback = false) =>
    value === undefined ? fallback : ['1', 'true', 'yes'].includes(String(value).toLowerCase())

const config = {
    env: process.env.NODE_ENV || 'development',
    port: toInt(process.env.PORT, 8000),
    shutdownTimeoutMs: toInt(process.env.SHUTDOWN_TIMEOUT_MS, 10000),
    database: {
        // sqlite (default, local/dev) | postgres (Kubernetes / production)
        dialect: process.env.DATABASE_DIALECT || 'sqlite',
        // sqlite: path of the database file. postgres: database name.
        name: process.env.DATABASE_NAME || './dev.sqlite',
        host: process.env.DATABASE_HOST || 'localhost',
        port: toInt(process.env.DATABASE_PORT, 5432),
        user: process.env.DATABASE_USER,
        password: process.env.DATABASE_PASSWORD,
        // The original app dropped every table on start (force: true).
        // Now it is opt-in, so data survives restarts and rolling updates.
        syncForce: toBool(process.env.DATABASE_SYNC_FORCE, false),
        logging: toBool(process.env.DATABASE_LOGGING, false),
        connectRetries: toInt(process.env.DATABASE_CONNECT_RETRIES, 30),
        connectRetryDelayMs: toInt(process.env.DATABASE_CONNECT_RETRY_DELAY_MS, 2000),
    },
}

export default config
