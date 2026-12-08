import { Sequelize } from 'sequelize'
import config from '../config.js'

const { database: db } = config

const common = {
    dialect: db.dialect,
    logging: db.logging ? console.log : false,
}

// The original code passed the sqlite path as `host`, which Sequelize ignores
// for sqlite (the data ended up in memory). `storage` is the correct option.
const sequelize = db.dialect === 'sqlite'
    ? new Sequelize({ ...common, storage: db.name })
    : new Sequelize(db.name, db.user, db.password, {
        ...common,
        host: db.host,
        port: db.port,
        pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
    })

export default sequelize
