import request from 'supertest'
import app from '../app.js'
import sequelize from '../shared/database/database.js'
import User from '../users/model.js'

describe('Users API', () => {
    const data = { dni: '1234567890', name: 'Test' }

    beforeAll(() => {
        jest.spyOn(console, 'error').mockImplementation(jest.fn())
    })

    beforeEach(async () => {
        await sequelize.sync({ force: true })
    })

    afterEach(() => {
        jest.restoreAllMocks()
        jest.spyOn(console, 'error').mockImplementation(jest.fn())
    })

    afterAll(async () => {
        await sequelize.close()
    })

    describe('GET /api/users', () => {
        test('returns an empty list when there are no users', async () => {
            const response = await request(app).get('/api/users')

            expect(response.status).toBe(200)
            expect(response.body).toEqual([])
        })

        test('returns the stored users', async () => {
            await User.create(data)
            const response = await request(app).get('/api/users')

            expect(response.status).toBe(200)
            expect(response.body).toEqual([{ id: 1, ...data }])
        })

        test('returns 500 when the database fails', async () => {
            jest.spyOn(User, 'findAll').mockRejectedValue(new Error('db down'))
            const response = await request(app).get('/api/users')

            expect(response.status).toBe(500)
            expect(response.body).toEqual({ error: 'Internal Server Error' })
        })
    })

    describe('GET /api/users/:id', () => {
        test('returns the user', async () => {
            await User.create(data)
            const response = await request(app).get('/api/users/1')

            expect(response.status).toBe(200)
            expect(response.body).toEqual({ id: 1, ...data })
        })

        test('returns 404 when the user does not exist', async () => {
            const response = await request(app).get('/api/users/99')

            expect(response.status).toBe(404)
            expect(response.body).toEqual({ error: 'User not found: 99' })
        })

        test('returns 400 when the id is not a number', async () => {
            const response = await request(app).get('/api/users/abc')

            expect(response.status).toBe(400)
            expect(response.body.errors[0].path).toBe('params.id')
        })

        test('returns 500 when the database fails', async () => {
            jest.spyOn(User, 'findByPk').mockRejectedValue(new Error('db down'))
            const response = await request(app).get('/api/users/1')

            expect(response.status).toBe(500)
        })
    })

    describe('POST /api/users', () => {
        test('creates a user', async () => {
            const response = await request(app).post('/api/users').send(data)

            expect(response.status).toBe(201)
            expect(response.body).toEqual({ id: 1, ...data })
            expect(await User.count()).toBe(1)
        })

        test('ignores fields that are not part of the model', async () => {
            const response = await request(app).post('/api/users').send({ ...data, id: 500 })

            expect(response.status).toBe(201)
            expect(response.body.id).toBe(1)
        })

        test('returns 400 when the dni already exists', async () => {
            await User.create(data)
            const response = await request(app).post('/api/users').send(data)

            expect(response.status).toBe(400)
            expect(response.body).toEqual({ error: 'User already exists: ' + data.dni })
        })

        test('returns 400 when a concurrent insert violates the unique index', async () => {
            await User.create(data)
            jest.spyOn(User, 'findOne').mockResolvedValue(null)
            const response = await request(app).post('/api/users').send(data)

            expect(response.status).toBe(400)
            expect(response.body).toEqual({ error: 'User already exists: ' + data.dni })
        })

        test('returns 400 when required fields are missing', async () => {
            const response = await request(app).post('/api/users').send({})

            expect(response.status).toBe(400)
            const paths = response.body.errors.map((e) => e.path).sort()
            expect(paths).toEqual(['body.dni', 'body.name'])
        })

        test('returns 400 when the body is not valid JSON', async () => {
            const response = await request(app)
                .post('/api/users')
                .set('Content-Type', 'application/json')
                .send('{"dni": ')

            expect(response.status).toBe(400)
            expect(response.body).toEqual({ error: 'Invalid JSON body' })
        })

        test('returns 500 when the database fails', async () => {
            jest.spyOn(User, 'findOne').mockRejectedValue(new Error('db down'))
            const response = await request(app).post('/api/users').send(data)

            expect(response.status).toBe(500)
        })
    })
})
