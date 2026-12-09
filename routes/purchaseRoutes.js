const express = require('express');
const { pool, logActivity } = require('../config/db');
const { describePurchase } = require('../utils/returnPolicy');

const router = express.Router();

async function generateUniquePurchaseId(client) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const digits = String(Math.floor(10000 + Math.random() * 90000));
    const purchaseId = `RS-${digits}`;
    const existing = await client.query(
      'SELECT 1 FROM purchases WHERE purchase_id = $1',
      [purchaseId]
    );
    if (existing.rowCount === 0) {
      return purchaseId;
    }
  }
  throw new Error('Unable to generate a unique purchase ID.');
}

router.post('/', async (req, res) => {
  const productName = (req.body.product_name || '').trim();
  const unitPrice = Number(req.body.unit_price);
  const quantity = Number(req.body.quantity);
  const purchaseDate = (req.body.purchase_date || '').trim();
  const allowedReturnDays = Number(req.body.allowed_return_days);

  if (!productName || productName.length > 150) {
    return res.status(400).json({ message: 'A valid product name is required (max 150 characters).' });
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    return res.status(400).json({ message: 'Unit price must be a non-negative number.' });
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    return res.status(400).json({ message: 'Quantity must be an integer of at least 1.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return res.status(400).json({ message: 'Purchase date must be in YYYY-MM-DD format.' });
  }
  if (!Number.isInteger(allowedReturnDays) || allowedReturnDays < 0 || allowedReturnDays > 365) {
    return res.status(400).json({
      message: 'Allowed return days must be an integer between 0 and 365.'
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const purchaseId = await generateUniquePurchaseId(client);
    const insert = await client.query(
      `INSERT INTO purchases
        (purchase_id, product_name, unit_price, total_quantity, returned_quantity, purchase_date, allowed_return_days, registered_by)
       VALUES ($1, $2, $3, $4, 0, $5, $6, $7)
       RETURNING *`,
      [purchaseId, productName, unitPrice.toFixed(2), quantity, purchaseDate, allowedReturnDays, req.user.username]
    );
    await logActivity(client, {
      employee_username: req.user.username,
      action_type: 'REGISTER_PURCHASE',
      reference_id: purchaseId,
      details: `Registered purchase ${purchaseId} — ${quantity} × ${productName} @ ₹${unitPrice.toFixed(2)} | Allowed return period: ${allowedReturnDays} day(s)`,
      status: 'Success'
    });
    await client.query('COMMIT');

    return res.status(201).json({ purchase: describePurchase(insert.rows[0]) });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Register purchase error:', err);
    return res.status(500).json({ message: 'Unable to register purchase.' });
  } finally {
    client.release();
  }
});

router.get('/:purchaseId', async (req, res) => {
  const purchaseId = (req.params.purchaseId || '').trim().toUpperCase();

  try {
    const result = await pool.query(
      'SELECT * FROM purchases WHERE purchase_id = $1',
      [purchaseId]
    );

    if (result.rowCount === 0) {
      await logActivity(pool, {
        employee_username: req.user.username,
        action_type: 'VERIFY_PURCHASE',
        reference_id: purchaseId,
        details: `Invalid purchase ID lookup: ${purchaseId}`,
        status: 'Rejected'
      });
      return res.status(404).json({
        message: 'Invalid Purchase ID – No purchase record found.'
      });
    }

    const purchase = describePurchase(result.rows[0]);

    await logActivity(pool, {
      employee_username: req.user.username,
      action_type: 'VERIFY_PURCHASE',
      reference_id: purchaseId,
      details: `Verified ${purchaseId} — status ${purchase.status} — return period ${purchase.allowed_return_days} day(s)`,
      status: 'Success'
    });

    return res.json({ purchase });
  } catch (err) {
    console.error('Verify purchase error:', err);
    return res.status(500).json({ message: 'Unable to verify purchase.' });
  }
});

module.exports = router;
