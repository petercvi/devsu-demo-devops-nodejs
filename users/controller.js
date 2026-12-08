import { UniqueConstraintError } from 'sequelize'
import User from './model.js'

export const listUsers = async (req, res) => {
    try {
        const users = await User.findAll()

        res.status(200).json(users)
    } catch (error) {
        console.error('listUsers() -> unknown', { error })
        res.status(500).json({ error: 'Internal Server Error' })
    }
}

export const getUser = async (req, res) => {
    try {
        const { id } = req.params
        const user = await User.findByPk(id)

        if (user == null) {
            return res.status(404).json({ error: 'User not found: ' + id })
        }

        return res.status(200).json(user)
    } catch (error) {
        console.error('getUser() -> unknown', { error })
        res.status(500).json({ error: 'Internal Server Error' })
    }
}

export const createUser = async (req, res) => {
    try {
        const { dni, name } = req.body
        const userExist = await User.findOne({ where: { dni } })

        if (userExist != null) {
            return res.status(400).json({ error: 'User already exists: ' + dni })
        }

        // Only the known fields are stored (no mass assignment of id, etc.).
        const user = await User.create({ dni, name })

        return res.status(201).json(user)
    } catch (error) {
        // Two replicas can receive the same DNI at the same time: the unique
        // index in the database is the final guard.
        if (error instanceof UniqueConstraintError) {
            return res.status(400).json({ error: 'User already exists: ' + req.body.dni })
        }
        console.error('createUser() -> unknown', { error })
        res.status(500).json({ error: 'Internal Server Error' })
    }
}
