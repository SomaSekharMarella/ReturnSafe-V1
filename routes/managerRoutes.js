const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, logActivity } = require('../config/db');

const router = express.Router();

router.get('/logs', async (req, res) => {
  const status = (req.query.status || 'All').trim();
  const allowed = ['All', 'Success', 'Rejected', 'Alert'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ message: 'Invalid status filter.' });
  }

  try {
    const result =
      status === 'All'
        ? await pool.query('SELECT * FROM activity_logs ORDER BY created_at DESC')
        : await pool.query(
            'SELECT * FROM activity_logs WHERE status = $1 ORDER BY created_at DESC',
            [status]
          );
    return res.json({ logs: result.rows });
  } catch (err) {
    console.error('Logs error:', err);
    return res.status(500).json({ message: 'Unable to load activity logs.' });
  }
});

router.get('/returns', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM returns ORDER BY returned_at DESC'
    );
    return res.json({
      returns: result.rows.map((row) => ({
        ...row,
        refund_amount: Number(row.refund_amount)
      }))
    });
  } catch (err) {
    console.error('Returns history error:', err);
    return res.status(500).json({ message: 'Unable to load return history.' });
  }
});

router.get('/rejected-returns', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM rejected_returns ORDER BY rejected_at DESC'
    );
    return res.json({ rejected_returns: result.rows });
  } catch (err) {
    console.error('Rejected returns history error:', err);
    return res.status(500).json({ message: 'Unable to load rejected returns.' });
  }
});

router.post('/users', async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';
  const role = (req.body.role || '').trim().toUpperCase();

  if (!username || username.length < 3 || username.length > 50) {
    return res.status(400).json({ message: 'Username must be 3–50 characters.' });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters.' });
  }
  if (!['MANAGER', 'CASHIER'].includes(role)) {
    return res.status(400).json({ message: 'Role must be MANAGER or CASHIER.' });
  }

  try {
    const existing = await pool.query('SELECT 1 FROM users WHERE username = $1', [username]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ message: 'That username is already taken.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, $3)
       RETURNING id, username, role, created_at`,
      [username, passwordHash, role]
    );

    await logActivity(pool, {
      employee_username: req.user.username,
      action_type: 'CREATE_USER',
      reference_id: username,
      details: `Created ${role} account: ${username}`,
      status: 'Success'
    });

    return res.status(201).json({ user: created.rows[0] });
  } catch (err) {
    console.error('Create user error:', err);
    return res.status(500).json({ message: 'Unable to create employee account.' });
  }
});

module.exports = router;
