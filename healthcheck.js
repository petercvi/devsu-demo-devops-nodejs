// Used by the Docker HEALTHCHECK. Plain Node so the image needs no curl/wget.
import http from 'node:http'

const port = process.env.PORT || 8000

const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 2000 }, (res) => {
    process.exit(res.statusCode === 200 ? 0 : 1)
})
req.on('error', () => process.exit(1))
req.on('timeout', () => {
    req.destroy()
    process.exit(1)
})
