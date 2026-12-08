import request from 'supertest'
import app from '../app.js'
import sequelize from '../shared/database/database.js'

describe('Health endpoints', () => {
    afterEach(() => jest.restoreAllMocks())
    afterAll(async () => sequelize.close())

    test('GET /health returns UP', async () => {
        const response = await request(app).get('/health')

        expect(response.status).toBe(200)
        expect(response.body).toEqual({ status: 'UP' })
    })

    test('GET /ready returns READY when the database answers', async () => {
        const response = await request(app).get('/ready')

        expect(response.status).toBe(200)
        expect(response.body).toEqual({ status: 'READY', database: 'UP' })
    })

    test('GET /ready returns 503 when the database is down', async () => {
        jest.spyOn(console, 'error').mockImplementation(jest.fn())
        jest.spyOn(sequelize, 'authenticate').mockRejectedValue(new Error('down'))
        const response = await request(app).get('/ready')

        expect(response.status).toBe(503)
        expect(response.body).toEqual({ status: 'NOT_READY', database: 'DOWN' })
    })

    test('unknown routes return 404 JSON', async () => {
        const response = await request(app).get('/does-not-exist')

        expect(response.status).toBe(404)
        expect(response.body).toEqual({ error: 'Not found' })
    })

    test('does not expose the X-Powered-By header', async () => {
        const response = await request(app).get('/health')

        expect(response.headers['x-powered-by']).toBeUndefined()
    })
})

describe('Error handling', () => {
    test('rejects bodies larger than the limit with 413', async () => {
        const response = await request(app)
            .post('/api/users')
            .send({ dni: '1', name: 'x'.repeat(200 * 1024) })

        expect(response.status).toBe(413)
    })
})
