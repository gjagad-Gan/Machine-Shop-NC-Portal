const express = require('express');
const cors    = require('cors');
const path    = require('path');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
require('dotenv').config();

const { pool, initDB } = require('./db');

const app        = express();
const PORT       = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'isc-nc-dev-secret-2024';

app.use(cors());
app.use(express.json({ limit: '15mb' })); // raised for base64 file uploads
app.use(express.static(path.join(__dirname, 'public')));

// ─────────────────────────────────────────────────────────
// AUTH MIDDLEWARE
// ─────────────────────────────────────────────────────────
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer '))
    return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired — please sign in again' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role))
      return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    next();
  };
}

// ─────────────────────────────────────────────────────────
// AUTH ENDPOINTS (public)
// ─────────────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Username and password required' });
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1', [username.trim().toLowerCase()]);
    if (!rows.length || !bcrypt.compareSync(password, rows[0].password_hash))
      return res.status(401).json({ error: 'Invalid username or password' });
    const u = rows[0];
    const token = jwt.sign(
      { id: u.id, username: u.username, role: u.role, full_name: u.full_name },
      JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.json({ token, user: { id: u.id, username: u.username, role: u.role, full_name: u.full_name } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/me', authenticate, (req, res) => res.json(req.user));

// ─────────────────────────────────────────────────────────
// MACHINES
// ─────────────────────────────────────────────────────────
app.get('/api/machines', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM machines ORDER BY machine_type, machine_no');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/machines', authenticate, requireRole('admin'), async (req, res) => {
  const { machine_no, machine_name, machine_type, location } = req.body;
  if (!machine_no || !machine_type)
    return res.status(400).json({ error: 'Machine No. and Type are required' });
  try {
    const { rows } = await pool.query(
      'INSERT INTO machines (machine_no, machine_name, machine_type, location) VALUES ($1,$2,$3,$4) RETURNING *',
      [machine_no.trim().toUpperCase(), machine_name, machine_type, location]
    );
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') res.status(400).json({ error: 'Machine number already exists' });
    else res.status(500).json({ error: e.message });
  }
});

app.delete('/api/machines/:id', authenticate, requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM machines WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    if (e.code === '23503') res.status(400).json({ error: 'Cannot delete — machine is assigned to operations' });
    else res.status(500).json({ error: e.message });
  }
});

// ─────────────────────────────────────────────────────────
// PRODUCTS
// ─────────────────────────────────────────────────────────
app.get('/api/products', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM products ORDER BY part_name');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/products', authenticate, requireRole('admin'), async (req, res) => {
  const { part_name, drawing_no, customer, material } = req.body;
  if (!part_name || !drawing_no)
    return res.status(400).json({ error: 'Part Name and Drawing No. are required' });
  try {
    const { rows } = await pool.query(
      'INSERT INTO products (part_name, drawing_no, customer, material) VALUES ($1,$2,$3,$4) RETURNING *',
      [part_name.trim(), drawing_no.trim(), customer, material]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/products/:id', authenticate, requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM products WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    if (e.code === '23503') res.status(400).json({ error: 'Cannot delete — product has operations or NC records' });
    else res.status(500).json({ error: e.message });
  }
});

// ─────────────────────────────────────────────────────────
// OPERATIONS
// ─────────────────────────────────────────────────────────
app.get('/api/operations', authenticate, async (req, res) => {
  const where = req.query.product_id ? 'WHERE o.product_id=$1' : '';
  const params = req.query.product_id ? [req.query.product_id] : [];
  try {
    const { rows } = await pool.query(`
      SELECT o.*,
             p.part_name, p.drawing_no,
             m.machine_no, m.machine_name, m.machine_type, m.location
      FROM   operations o
      JOIN   products  p ON o.product_id = p.id
      JOIN   machines  m ON o.machine_id  = m.id
      ${where}
      ORDER  BY p.part_name, o.op_no
    `, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/operations', authenticate, requireRole('admin'), async (req, res) => {
  const { product_id, op_no, op_name, machine_id, setup_time, cycle_time } = req.body;
  if (!product_id || !op_no || !op_name || !machine_id)
    return res.status(400).json({ error: 'Product, Op No., Name and Machine are required' });
  try {
    const { rows } = await pool.query(
      'INSERT INTO operations (product_id,op_no,op_name,machine_id,setup_time,cycle_time) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [product_id, op_no, op_name.trim(), machine_id, setup_time || null, cycle_time || null]
    );
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') res.status(400).json({ error: 'This operation number already exists for this part' });
    else res.status(500).json({ error: e.message });
  }
});

app.delete('/api/operations/:id', authenticate, requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM operations WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    if (e.code === '23503') res.status(400).json({ error: 'Cannot delete — operation has NC records' });
    else res.status(500).json({ error: e.message });
  }
});

// ─────────────────────────────────────────────────────────
// REJECTION REASONS
// ─────────────────────────────────────────────────────────
app.get('/api/rejection-reasons', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM rejection_reasons ORDER BY category, name');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/rejection-reasons', authenticate, requireRole('admin'), async (req, res) => {
  const { code, name, category, applicable_machine } = req.body;
  if (!code || !name || !category)
    return res.status(400).json({ error: 'Code, Reason and Category are required' });
  try {
    const { rows } = await pool.query(
      'INSERT INTO rejection_reasons (code, name, category, applicable_machine) VALUES ($1,$2,$3,$4) RETURNING *',
      [code.trim().toUpperCase(), name.trim(), category, applicable_machine || 'All']
    );
    res.json(rows[0]);
  } catch (e) {
    if (e.code === '23505') res.status(400).json({ error: 'Reason code already exists' });
    else res.status(500).json({ error: e.message });
  }
});

app.delete('/api/rejection-reasons/:id', authenticate, requireRole('admin'), async (req, res) => {
  try {
    await pool.query('DELETE FROM rejection_reasons WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─────────────────────────────────────────────────────────
// NC RECORDS
// ─────────────────────────────────────────────────────────
app.get('/api/ncrs', authenticate, async (req, res) => {
  const { from, to, status, machine_type, product_id, op_no } = req.query;
  const conditions = [], params = [];
  let i = 1;
  if (from)         { conditions.push(`n.date >= $${i++}`);       params.push(from); }
  if (to)           { conditions.push(`n.date <= $${i++}`);       params.push(to); }
  if (status)       { conditions.push(`n.status = $${i++}`);      params.push(status); }
  if (product_id)   { conditions.push(`n.product_id = $${i++}`);  params.push(product_id); }
  if (machine_type) { conditions.push(`m.machine_type = $${i++}`); params.push(machine_type); }
  if (op_no)        { conditions.push(`o.op_no = $${i++}`);       params.push(op_no); }

  try {
    const { rows } = await pool.query(`
      SELECT n.*,
             p.part_name, p.drawing_no,
             o.op_no, o.op_name,
             m.machine_no, m.machine_name, m.machine_type,
             CASE WHEN m.machine_type='Outsourcing' THEN 'Outsourcing' ELSE 'In-House' END AS source_type,
             CURRENT_DATE - n.date::date AS days_open
      FROM   nc_records n
      LEFT JOIN products   p ON n.product_id   = p.id
      LEFT JOIN operations o ON n.operation_id = o.id
      LEFT JOIN machines   m ON o.machine_id   = m.id
      ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
      ORDER  BY n.date DESC, n.id DESC
    `, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/ncrs/:id', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT n.*,
             p.part_name, p.drawing_no,
             o.op_no, o.op_name,
             m.machine_no, m.machine_name, m.machine_type,
             CASE WHEN m.machine_type='Outsourcing' THEN 'Outsourcing' ELSE 'In-House' END AS source_type,
             CURRENT_DATE - n.date::date AS days_open
      FROM nc_records n
      LEFT JOIN products   p ON n.product_id   = p.id
      LEFT JOIN operations o ON n.operation_id = o.id
      LEFT JOIN machines   m ON o.machine_id   = m.id
      WHERE n.id=$1
    `, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'NC not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/ncrs', authenticate, requireRole('qc_manager'), async (req, res) => {
  const { date, product_id, operation_id, customer, total_qty, nc_qty, nc_pct,
          reasons, notes, raiser, department, email, followup_days } = req.body;
  if (!date || !product_id || !operation_id || !total_qty || nc_qty === undefined || !raiser)
    return res.status(400).json({ error: 'Date, Part, Operation, Quantities and Raiser are required' });
  try {
    const year = new Date().getFullYear();
    const { rows: cnt } = await pool.query(
      `SELECT COUNT(*) FROM nc_records WHERE nc_number LIKE $1`, [`NC-${year}-%`]
    );
    const nc_number = `NC-${year}-${String(parseInt(cnt[0].count) + 1).padStart(3, '0')}`;
    const { rows } = await pool.query(`
      INSERT INTO nc_records
        (nc_number,date,product_id,operation_id,customer,total_qty,nc_qty,nc_pct,
         reasons,notes,raiser,department,email,followup_days)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *
    `, [nc_number, date, product_id, operation_id, customer, total_qty, nc_qty,
        nc_pct, JSON.stringify(reasons || []), notes, raiser, department, email, followup_days || 7]);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/ncrs/:id/approve', authenticate, requireRole('qc_manager', 'qc_approver'), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE nc_records SET status='QC Approved',stage=2,approved_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/ncrs/:id/assign', authenticate, requireRole('prod_manager'), async (req, res) => {
  const { corrective_action } = req.body;
  if (!corrective_action) return res.status(400).json({ error: 'Corrective action text is required' });
  try {
    const { rows } = await pool.query(
      `UPDATE nc_records SET status='Action Assigned',stage=3,corrective_action=$1,assigned_at=NOW() WHERE id=$2 RETURNING *`,
      [corrective_action, req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─────────────────────────────────────────────────────────
// ATTACHMENTS  (8D corrective action supporting documents)
// ─────────────────────────────────────────────────────────

// Upload a file (sent as base64 JSON)
app.post('/api/ncrs/:id/attachments', authenticate, async (req, res) => {
  const { filename, mimetype, file_size, file_data } = req.body;
  if (!filename || !file_data)
    return res.status(400).json({ error: 'filename and file_data are required' });
  if (file_size && file_size > 10 * 1024 * 1024)
    return res.status(400).json({ error: 'File too large — max 10 MB' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO nc_attachments (nc_id, filename, mimetype, file_size, file_data, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, nc_id, filename, mimetype, file_size, uploaded_by, uploaded_at`,
      [req.params.id, filename,
       mimetype || 'application/octet-stream',
       file_size || null, file_data,
       req.user.full_name || req.user.username]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// List attachments for an NC (metadata only — no file_data)
app.get('/api/ncrs/:id/attachments', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, nc_id, filename, mimetype, file_size, uploaded_by, uploaded_at
       FROM nc_attachments WHERE nc_id=$1 ORDER BY uploaded_at`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Download one attachment (returns base64 + metadata)
app.get('/api/attachments/:id', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM nc_attachments WHERE id=$1', [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Attachment not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─────────────────────────────────────────────────────────
// 8D REPORT
// ─────────────────────────────────────────────────────────
app.get('/api/ncrs/:id/8d', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM nc_8d WHERE nc_id=$1', [req.params.id]);
    res.json(rows[0] || null);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/ncrs/:id/8d', authenticate, async (req, res) => {
  const ncId = parseInt(req.params.id);
  const fields = req.body;

  // Whitelist of allowed columns
  const allowed = [
    'd1_team_lead','d1_team_members','d1_champion',
    'd2_what','d2_when','d2_where','d2_who','d2_how_many',
    'd3_action','d3_responsible','d3_target_date','d3_status',
    'd4_why1','d4_why2','d4_why3','d4_why4','d4_why5','d4_root_cause',
    'd4_man','d4_machine','d4_material','d4_method','d4_environment','d4_measurement',
    'd5_action','d5_responsible','d5_target_date',
    'd6_implementation','d6_verification','d6_results',
    'd7_system_changes','d7_control_plan',
    'd8_lessons_learned','d8_recognition','d8_signed_off_by'
  ];
  const cols = allowed.filter(c => c in fields);
  const vals = cols.map(c => fields[c] || null);

  if (!cols.length) return res.status(400).json({ error: 'No valid 8D fields provided' });

  try {
    // Verify NC exists and get current stage
    const { rows: nc } = await pool.query('SELECT id, stage FROM nc_records WHERE id=$1', [ncId]);
    if (!nc.length) return res.status(404).json({ error: 'NC not found' });

    // Upsert 8D record
    const insertCols = ['nc_id', ...cols];
    const insertParams = [ncId, ...vals];
    const updateSet = cols.map((c, i) => `${c}=$${i + 2}`).join(', ');

    const { rows } = await pool.query(`
      INSERT INTO nc_8d (${insertCols.join(',')}, updated_at)
      VALUES (${insertCols.map((_, i) => '$' + (i + 1)).join(',')}, NOW())
      ON CONFLICT (nc_id) DO UPDATE SET ${updateSet}, updated_at=NOW()
      RETURNING *
    `, insertParams);

    // If D5 corrective action is provided, sync to nc_records and advance stage if needed
    if (fields.d5_action) {
      if (nc[0].stage === 2) {
        await pool.query(
          `UPDATE nc_records SET status='Action Assigned', stage=3, corrective_action=$1, assigned_at=NOW() WHERE id=$2`,
          [fields.d5_action, ncId]
        );
      } else {
        await pool.query(
          `UPDATE nc_records SET corrective_action=$1 WHERE id=$2`,
          [fields.d5_action, ncId]
        );
      }
    }

    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/ncrs/:id/close', authenticate, requireRole('qc_approver', 'qc_manager'), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE nc_records SET status='Closed',stage=4,closed_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─────────────────────────────────────────────────────────
// DASHBOARD SUMMARY (single endpoint for charts)
// ─────────────────────────────────────────────────────────
app.get('/api/dashboard', authenticate, async (req, res) => {
  const { from, to } = req.query;
  const params = [], conds = [];
  if (from) { conds.push(`n.date >= $${params.length+1}`); params.push(from); }
  if (to)   { conds.push(`n.date <= $${params.length+1}`); params.push(to); }
  const w = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  try {
    const [kpis, byPart, byCause, byMachine, trend] = await Promise.all([
      pool.query(`
        SELECT COUNT(*) AS total,
               ROUND(AVG(nc_pct),1) AS avg_pct,
               SUM(CASE WHEN nc_pct>10 THEN 1 ELSE 0 END) AS high_pct,
               SUM(CASE WHEN stage<4 THEN 1 ELSE 0 END) AS open_count,
               SUM(CASE WHEN m.machine_type='Outsourcing' THEN 1 ELSE 0 END) AS outsource_count
        FROM nc_records n
        LEFT JOIN operations o ON n.operation_id=o.id
        LEFT JOIN machines m ON o.machine_id=m.id
        ${w}
      `, params),
      pool.query(`
        SELECT p.part_name, ROUND(AVG(n.nc_pct),1) AS avg_pct, COUNT(*) AS cnt
        FROM nc_records n JOIN products p ON n.product_id=p.id
        ${w} GROUP BY p.part_name ORDER BY avg_pct DESC LIMIT 10
      `, params),
      pool.query(`
        SELECT reason, COUNT(*) AS cnt
        FROM nc_records n, jsonb_array_elements_text(n.reasons) AS reason
        ${w} GROUP BY reason ORDER BY cnt DESC
      `, params),
      pool.query(`
        SELECT m.machine_type, COUNT(*) AS cnt, ROUND(AVG(n.nc_pct),1) AS avg_pct
        FROM nc_records n
        JOIN operations o ON n.operation_id=o.id
        JOIN machines m ON o.machine_id=m.id
        ${w} GROUP BY m.machine_type ORDER BY cnt DESC
      `, params),
      pool.query(`
        SELECT TO_CHAR(date,'YYYY-MM') AS month, COUNT(*) AS cnt
        FROM nc_records n ${w}
        GROUP BY month ORDER BY month DESC LIMIT 12
      `, params),
    ]);
    res.json({
      kpis: kpis.rows[0],
      byPart: byPart.rows,
      byCause: byCause.rows,
      byMachine: byMachine.rows,
      trend: trend.rows.reverse(),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));

// Serve frontend for all other routes
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// ─────────────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────────────
initDB()
  .then(() => app.listen(PORT, () => console.log(`🚀 ISC NC Portal → http://localhost:${PORT}`)))
  .catch(err => { console.error('DB init failed:', err); process.exit(1); });
