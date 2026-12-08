import express from 'express'
import { usersRouter } from './users/router.js'
import { healthRouter } from './shared/health/router.js'

const app = express()

app.disable('x-powered-by')
app.use(express.json({ limit: '100kb' }))

app.use('/', healthRouter)
app.use('/api/users', usersRouter)

app.use((req, res) => {
    res.status(404).json({ error: 'Not found' })
})

// Malformed or oversized bodies and any other unhandled error.
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Invalid JSON body' })
    }
    if (err.status >= 400 && err.status < 500) {
        return res.status(err.status).json({ error: err.message })
    }
    console.error('unhandled error', { error: err.message })
    return res.status(500).json({ error: 'Internal Server Error' })
})

export default app
