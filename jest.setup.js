// Every test run uses a throw-away in-memory SQLite database.
process.env.DATABASE_DIALECT = 'sqlite'
process.env.DATABASE_NAME = ':memory:'
