import app from './app.js'
import config from './shared/config.js'
import sequelize from './shared/database/database.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The database may start after the API (e.g. both pods created at once in
// Kubernetes). Retry instead of crashing into CrashLoopBackOff.
const connectWithRetry = async () => {
    const { connectRetries, connectRetryDelayMs } = config.database
    for (let attempt = 1; ; attempt++) {
        try {
            await sequelize.sync({ force: config.database.syncForce })
            return
        } catch (error) {
            if (attempt >= connectRetries) throw error
            console.warn(`database not available (attempt ${attempt}/${connectRetries}): ${error.message}`)
            await sleep(connectRetryDelayMs)
        }
    }
}

const start = async () => {
    await connectWithRetry()
    console.log('db is ready', { dialect: config.database.dialect })

    const server = app.listen(config.port, () => {
        console.log('Server running on port', config.port)
    })

    // Kubernetes sends SIGTERM before killing a pod: stop accepting new
    // connections, let in-flight requests finish, then close the DB pool.
    const shutdown = (signal) => {
        console.log(`${signal} received, shutting down`)
        const timer = setTimeout(() => {
            console.error('forced shutdown after timeout')
            process.exit(1)
        }, config.shutdownTimeoutMs)
        timer.unref()

        server.close(async () => {
            await sequelize.close()
            console.log('shutdown complete')
            process.exit(0)
        })
    }

    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
}

start().catch((error) => {
    console.error('failed to start', { error: error.message })
    process.exit(1)
})
