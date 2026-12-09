const express = require('express');
const { pool, logActivity } = require('../config/db');
const { describePurchase } = require('../utils/returnPolicy');

const router = express.Router();

router.post('/reject', async (req, res) => {
  const purchaseId = (req.body.purchase_id || '').trim().toUpperCase();
  const attemptedQty = Number(req.body.attempted_qty);
  const rejectionReason = (req.body.rejection_reason || '').trim();

  if (!purchaseId) {
    return res.status(400).json({ message: 'Purchase ID is required.' });
  }
  if (!rejectionReason) {
    return res.status(400).json({ message: 'Rejection reason is required.' });
  }
  if (rejectionReason.length > 255) {
    return res.status(400).json({ message: 'Rejection reason must be 255 characters or fewer.' });
  }
  if (!Number.isInteger(attemptedQty) || attemptedQty < 1) {
    return res.status(400).json({ message: 'Attempted quantity must be an integer of at least 1.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const purchaseResult = await client.query(
      'SELECT * FROM purchases WHERE purchase_id = $1 FOR UPDATE',
      [purchaseId]
    );

    if (purchaseResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Invalid Purchase ID – No purchase record found.' });
    }

    const purchase = purchaseResult.rows[0];
    const view = describePurchase(purchase);

    if (attemptedQty > view.remaining_quantity) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: `Cannot reject ${attemptedQty} item(s). Only ${view.remaining_quantity} remaining.`
      });
    }

    const inserted = await client.query(
      `INSERT INTO rejected_returns
        (purchase_id, product_name, attempted_qty, rejection_reason, rejected_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [purchaseId, purchase.product_name, attemptedQty, rejectionReason, req.user.username]
    );

    await logActivity(client, {
      employee_username: req.user.username,
      action_type: 'REJECT_RETURN',
      reference_id: purchaseId,
      details: `Return cancelled/rejected for ${attemptedQty} unit(s) of ${purchase.product_name} | Reason: ${rejectionReason}`,
      status: 'Rejected'
    });

    await client.query('COMMIT');

    const row = inserted.rows[0];
    return res.json({
      message: 'Return Cancelled & Logged',
      rejection: {
        id: row.id,
        purchase_id: row.purchase_id,
        product_name: row.product_name,
        attempted_qty: row.attempted_qty,
        rejection_reason: row.rejection_reason,
        rejected_by: row.rejected_by,
        rejected_at: row.rejected_at
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Reject return error:', err);
    return res.status(500).json({ message: 'Unable to reject return.' });
  } finally {
    client.release();
  }
});

router.post('/', async (req, res) => {
  const purchaseId = (req.body.purchase_id || '').trim().toUpperCase();
  const returnQuantity = Number(req.body.return_quantity);

  if (!purchaseId) {
    return res.status(400).json({ message: 'Purchase ID is required.' });
  }
  if (!Number.isInteger(returnQuantity) || returnQuantity < 1) {
    return res.status(400).json({ message: 'Return quantity must be an integer of at least 1.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const purchaseResult = await client.query(
      'SELECT * FROM purchases WHERE purchase_id = $1 FOR UPDATE',
      [purchaseId]
    );

    if (purchaseResult.rowCount === 0) {
      await logActivity(client, {
        employee_username: req.user.username,
        action_type: 'PROCESS_RETURN',
        reference_id: purchaseId,
        details: `Return rejected — purchase not found: ${purchaseId}`,
        status: 'Rejected'
      });
      await client.query('COMMIT');
      return res.status(404).json({ message: 'Invalid Purchase ID – No purchase record found.' });
    }

    const purchase = purchaseResult.rows[0];
    const view = describePurchase(purchase);

    if (!view.eligible) {
      await logActivity(client, {
        employee_username: req.user.username,
        action_type: 'PROCESS_RETURN',
        reference_id: purchaseId,
        details: `Return rejected — ${view.eligibility_reason}`,
        status: 'Rejected'
      });
      await client.query('COMMIT');
      return res.status(400).json({ message: view.eligibility_reason });
    }

    if (returnQuantity > view.remaining_quantity) {
      await logActivity(client, {
        employee_username: req.user.username,
        action_type: 'PROCESS_RETURN',
        reference_id: purchaseId,
        details: `Return rejected — duplicate/excess return attempt for ${purchaseId} (requested ${returnQuantity}, remaining ${view.remaining_quantity})`,
        status: 'Rejected'
      });
      await client.query('COMMIT');
      return res.status(400).json({
        message: `Cannot return ${returnQuantity} item(s). Only ${view.remaining_quantity} remaining.`
      });
    }

    const newReturned = Number(purchase.returned_quantity) + returnQuantity;
    const refundAmount = Number(purchase.unit_price) * returnQuantity;

    const updated = await client.query(
      `UPDATE purchases
       SET returned_quantity = $1
       WHERE purchase_id = $2
       RETURNING *`,
      [newReturned, purchaseId]
    );

    const returnInsert = await client.query(
      `INSERT INTO returns (purchase_id, product_name, returned_qty, refund_amount, processed_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [purchaseId, purchase.product_name, returnQuantity, refundAmount.toFixed(2), req.user.username]
    );

    await logActivity(client, {
      employee_username: req.user.username,
      action_type: 'PROCESS_RETURN',
      reference_id: purchaseId,
      details: `Processed return of ${returnQuantity} unit(s) for ${purchaseId} | Refund: ₹${refundAmount.toFixed(2)}`,
      status: 'Success'
    });

    await client.query('COMMIT');

    return res.json({
      message: 'Return processed successfully.',
      returnRecord: {
        ...returnInsert.rows[0],
        refund_amount: Number(returnInsert.rows[0].refund_amount)
      },
      purchase: describePurchase(updated.rows[0])
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Process return error:', err);
    return res.status(500).json({ message: 'Unable to process return.' });
  } finally {
    client.release();
  }
});

module.exports = router;
