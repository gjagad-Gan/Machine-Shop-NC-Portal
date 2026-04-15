const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function initDB() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS machines (
        id          SERIAL PRIMARY KEY,
        machine_no  VARCHAR(50) UNIQUE NOT NULL,
        machine_name VARCHAR(100),
        machine_type VARCHAR(50) NOT NULL,
        location    VARCHAR(100),
        created_at  TIMESTAMP DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id          SERIAL PRIMARY KEY,
        part_name   VARCHAR(200) NOT NULL,
        drawing_no  VARCHAR(100) NOT NULL,
        customer    VARCHAR(200),
        material    VARCHAR(100),
        created_at  TIMESTAMP DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS operations (
        id          SERIAL PRIMARY KEY,
        product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        op_no       VARCHAR(20) NOT NULL,
        op_name     VARCHAR(200) NOT NULL,
        machine_id  INTEGER NOT NULL REFERENCES machines(id) ON DELETE RESTRICT,
        setup_time  INTEGER,
        cycle_time  DECIMAL(10,2),
        created_at  TIMESTAMP DEFAULT NOW(),
        UNIQUE(product_id, op_no)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS rejection_reasons (
        id                  SERIAL PRIMARY KEY,
        code                VARCHAR(20) UNIQUE NOT NULL,
        name                VARCHAR(200) NOT NULL,
        category            VARCHAR(100) NOT NULL,
        applicable_machine  VARCHAR(100) DEFAULT 'All',
        created_at          TIMESTAMP DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS nc_records (
        id               SERIAL PRIMARY KEY,
        nc_number        VARCHAR(50) UNIQUE NOT NULL,
        date             DATE NOT NULL,
        product_id       INTEGER REFERENCES products(id),
        operation_id     INTEGER REFERENCES operations(id),
        customer         VARCHAR(200),
        total_qty        INTEGER NOT NULL,
        nc_qty           INTEGER NOT NULL,
        nc_pct           DECIMAL(5,2),
        reasons          JSONB DEFAULT '[]',
        notes            TEXT,
        raiser           VARCHAR(100) NOT NULL,
        department       VARCHAR(100),
        email            VARCHAR(200),
        followup_days    INTEGER DEFAULT 7,
        status           VARCHAR(50) DEFAULT 'Raised',
        stage            INTEGER DEFAULT 1,
        corrective_action TEXT,
        raised_at        TIMESTAMP DEFAULT NOW(),
        approved_at      TIMESTAMP,
        assigned_at      TIMESTAMP,
        closed_at        TIMESTAMP
      )
    `);

    await client.query('COMMIT');
    console.log('✅ Database schema ready');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, initDB };
