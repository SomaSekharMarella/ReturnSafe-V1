const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, logActivity } = require('../config/db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

router.post('/login', async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';

  if (!username || !password) {
    return res.status(400).json({ message: 'Username and password are required.' });
  }

  try {
    const result = await pool.query(
      'SELECT id, username, password_hash, role FROM users WHERE username = $1',
      [username]
    );
    const user = result.rows[0];
    const passwordOk = user ? await bcrypt.compare(password, user.password_hash) : false;

    if (!user || !passwordOk) {
      await logActivity(pool, {
        employee_username: username || 'unknown',
        action_type: 'LOGIN',
        reference_id: 'N/A',
        details: `Failed login attempt for username: ${username}`,
        status: 'Alert'
      });
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    await logActivity(pool, {
      employee_username: user.username,
      action_type: 'LOGIN',
      reference_id: 'N/A',
      details: `Successful login as ${user.role}`,
      status: 'Success'
    });

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.json({
      token,
      user: { id: user.id, username: user.username, role: user.role }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ message: 'Unable to log in. Please try again.' });
  }
});

router.get('/me', verifyToken, (req, res) => {
  return res.json({ user: req.user });
});

router.post('/logout', verifyToken, async (req, res) => {
  try {
    await logActivity(pool, {
      employee_username: req.user.username,
      action_type: 'LOGOUT',
      reference_id: 'N/A',
      details: `Logged out (${req.user.role})`,
      status: 'Success'
    });
  } catch (err) {
    console.error('Logout log error:', err);
  }
  return res.json({ message: 'Logged out.' });
});

module.exports = router;
