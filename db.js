const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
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
      CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        username      VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(200) NOT NULL,
        role          VARCHAR(50) NOT NULL,
        full_name     VARCHAR(100) NOT NULL,
        created_at    TIMESTAMP DEFAULT NOW()
      )
    `);

    // Seed default users only if table is empty
    const { rows: uc } = await client.query('SELECT COUNT(*) FROM users');
    if (parseInt(uc[0].count) === 0) {
      const defaults = [
        { username: 'admin',       password: 'Admin@123',  role: 'admin',        full_name: 'System Administrator' },
        { username: 'qcmanager',   password: 'QC@123',     role: 'qc_manager',   full_name: 'QC Manager'           },
        { username: 'prodmanager', password: 'Prod@123',   role: 'prod_manager', full_name: 'Production Manager'   },
        { username: 'qcapprover',  password: 'Appr@123',   role: 'qc_approver',  full_name: 'QC Approver'          },
      ];
      for (const u of defaults) {
        const hash = bcrypt.hashSync(u.password, 10);
        await client.query(
          'INSERT INTO users (username, password_hash, role, full_name) VALUES ($1,$2,$3,$4)',
          [u.username, hash, u.role, u.full_name]
        );
      }
      console.log('✅ Default users seeded (4 roles)');
    }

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

    await client.query(`
      CREATE TABLE IF NOT EXISTS nc_8d (
        id                  SERIAL PRIMARY KEY,
        nc_id               INTEGER UNIQUE NOT NULL REFERENCES nc_records(id) ON DELETE CASCADE,
        -- D1: Team Formation
        d1_team_lead        VARCHAR(200),
        d1_team_members     TEXT,
        d1_champion         VARCHAR(200),
        -- D2: Problem Description (5W2H)
        d2_what             TEXT,
        d2_when             TEXT,
        d2_where            TEXT,
        d2_who              TEXT,
        d2_how_many         TEXT,
        -- D3: Interim Containment Action
        d3_action           TEXT,
        d3_responsible      VARCHAR(200),
        d3_target_date      DATE,
        d3_status           VARCHAR(50) DEFAULT 'Open',
        -- D4: Root Cause Analysis (5 Whys + Ishikawa)
        d4_why1             TEXT,
        d4_why2             TEXT,
        d4_why3             TEXT,
        d4_why4             TEXT,
        d4_why5             TEXT,
        d4_root_cause       TEXT,
        d4_man              TEXT,
        d4_machine          TEXT,
        d4_material         TEXT,
        d4_method           TEXT,
        d4_environment      TEXT,
        d4_measurement      TEXT,
        -- D5: Permanent Corrective Action
        d5_action           TEXT,
        d5_responsible      VARCHAR(200),
        d5_target_date      DATE,
        -- D6: Implement & Verify
        d6_implementation   TEXT,
        d6_verification     TEXT,
        d6_results          TEXT,
        -- D7: Prevent Recurrence
        d7_system_changes   TEXT,
        d7_control_plan     TEXT,
        -- D8: Team Recognition & Closure
        d8_lessons_learned  TEXT,
        d8_recognition      TEXT,
        d8_signed_off_by    VARCHAR(200),
        created_at          TIMESTAMP DEFAULT NOW(),
        updated_at          TIMESTAMP DEFAULT NOW()
      )
    `);

    // ── Attachments for 8D corrective action documents ─────────────────
    await client.query(`
      CREATE TABLE IF NOT EXISTS nc_attachments (
        id            SERIAL PRIMARY KEY,
        nc_id         INTEGER NOT NULL REFERENCES nc_records(id) ON DELETE CASCADE,
        filename      VARCHAR(255) NOT NULL,
        mimetype      VARCHAR(100) NOT NULL DEFAULT 'application/octet-stream',
        file_size     INTEGER,
        file_data     TEXT NOT NULL,
        uploaded_by   VARCHAR(100),
        uploaded_at   TIMESTAMP DEFAULT NOW()
      )
    `);
    // ─────────────────────────────────────────────────────────────────────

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
