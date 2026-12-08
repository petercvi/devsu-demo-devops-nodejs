const loadConfig = (env) => {
    const saved = { ...process.env }
    Object.assign(process.env, env)
    let config
    jest.isolateModules(() => {
        config = require('../shared/config.js').default
    })
    process.env = saved
    return config
}

describe('config', () => {
    test('uses safe defaults', () => {
        const config = loadConfig({ PORT: '', DATABASE_SYNC_FORCE: undefined })

        expect(config.port).toBe(8000)
        expect(config.database.syncForce).toBe(false)
    })

    test('reads values from the environment', () => {
        const config = loadConfig({
            PORT: '9090',
            DATABASE_DIALECT: 'postgres',
            DATABASE_PORT: '6543',
            DATABASE_SYNC_FORCE: 'true',
        })

        expect(config.port).toBe(9090)
        expect(config.database.dialect).toBe('postgres')
        expect(config.database.port).toBe(6543)
        expect(config.database.syncForce).toBe(true)
    })

    test('falls back to defaults on invalid values', () => {
        const config = loadConfig({
            PORT: 'not-a-number',
            NODE_ENV: '',
            DATABASE_DIALECT: '',
            DATABASE_NAME: '',
            DATABASE_HOST: '',
            DATABASE_LOGGING: 'false',
        })

        expect(config.port).toBe(8000)
        expect(config.env).toBe('development')
        expect(config.database.dialect).toBe('sqlite')
        expect(config.database.name).toBe('./dev.sqlite')
        expect(config.database.host).toBe('localhost')
        expect(config.database.logging).toBe(false)
    })

    test('enables SQL logging when requested', () => {
        const saved = { ...process.env }
        Object.assign(process.env, { DATABASE_LOGGING: 'yes' })
        let sequelize
        jest.isolateModules(() => {
            sequelize = require('../shared/database/database.js').default
        })
        process.env = saved

        expect(sequelize.options.logging).toBe(console.log)
    })

    test('builds a postgres connection when the dialect is postgres', () => {
        const saved = { ...process.env }
        Object.assign(process.env, {
            DATABASE_DIALECT: 'postgres',
            DATABASE_NAME: 'users',
            DATABASE_HOST: 'db.example',
        })
        let sequelize
        jest.isolateModules(() => {
            sequelize = require('../shared/database/database.js').default
        })
        process.env = saved

        expect(sequelize.getDialect()).toBe('postgres')
        expect(sequelize.config.host).toBe('db.example')
        expect(sequelize.config.database).toBe('users')
    })
})
