import * as express from 'express'
import sequelize from '../database/database.js'

const healthRouter = express.Router()

// Liveness: the process is up and serving HTTP. It does not touch the
// database, so a database outage does not make Kubernetes restart every pod.
healthRouter.get('/health', (req, res) => {
    res.status(200).json({ status: 'UP' })
})

// Readiness: the pod can serve traffic only when the database answers.
healthRouter.get('/ready', async (req, res) => {
    try {
        await sequelize.authenticate()
        res.status(200).json({ status: 'READY', database: 'UP' })
    } catch (error) {
        console.error('readiness check failed', { error: error.message })
        res.status(503).json({ status: 'NOT_READY', database: 'DOWN' })
    }
})

export { healthRouter }
