const { Pool, types } = require('pg');
const bcrypt = require('bcryptjs');

// Keep DATE columns as calendar strings so return windows do not shift by timezone.
types.setTypeParser(1082, (value) => value);

const isProduction = process.env.NODE_ENV === 'production';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: false } : false
});

async function logActivity(executor, payload) {
  const {
    employee_username,
    action_type,
    reference_id = 'N/A',
    details,
    status
  } = payload;

  await executor.query(
    `INSERT INTO activity_logs
      (employee_username, action_type, reference_id, details, status)
     VALUES ($1, $2, $3, $4, $5)`,
    [employee_username, action_type, reference_id || 'N/A', details, status]
  );
}

async function createTables(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL CHECK (role IN ('MANAGER', 'CASHIER')),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS purchases (
      id SERIAL PRIMARY KEY,
      purchase_id VARCHAR(20) UNIQUE NOT NULL,
      product_name VARCHAR(150) NOT NULL,
      unit_price NUMERIC(10, 2) NOT NULL,
      total_quantity INT NOT NULL CHECK (total_quantity > 0),
      returned_quantity INT NOT NULL DEFAULT 0
        CHECK (returned_quantity >= 0 AND returned_quantity <= total_quantity),
      purchase_date DATE NOT NULL,
      allowed_return_days INT NOT NULL DEFAULT 7 CHECK (allowed_return_days >= 0),
      registered_by VARCHAR(50) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS returns (
      id SERIAL PRIMARY KEY,
      purchase_id VARCHAR(20) REFERENCES purchases(purchase_id),
      product_name VARCHAR(150) NOT NULL,
      returned_qty INT NOT NULL,
      refund_amount NUMERIC(10, 2) NOT NULL,
      processed_by VARCHAR(50) NOT NULL,
      returned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS rejected_returns (
      id SERIAL PRIMARY KEY,
      purchase_id VARCHAR(20) REFERENCES purchases(purchase_id),
      product_name VARCHAR(150) NOT NULL,
      attempted_qty INT NOT NULL,
      rejection_reason VARCHAR(255) NOT NULL,
      rejected_by VARCHAR(50) NOT NULL,
      rejected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id SERIAL PRIMARY KEY,
      employee_username VARCHAR(50) NOT NULL,
      action_type VARCHAR(50) NOT NULL,
      reference_id VARCHAR(30),
      details TEXT NOT NULL,
      status VARCHAR(20) NOT NULL CHECK (status IN ('Success', 'Rejected', 'Alert')),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function migrateSchema(client) {
  await client.query(
    'ALTER TABLE purchases ADD COLUMN IF NOT EXISTS allowed_return_days INT NOT NULL DEFAULT 7;'
  );

  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'purchases_allowed_return_days_check'
      ) THEN
        ALTER TABLE purchases
          ADD CONSTRAINT purchases_allowed_return_days_check
          CHECK (allowed_return_days >= 0);
      END IF;
    END $$;
  `);

  await client.query('DROP TABLE IF EXISTS shop_settings');
}

async function syncSampleReturnWindows(client) {
  await client.query(
    `UPDATE purchases SET allowed_return_days = 10
     WHERE purchase_id = 'RS-10245' AND product_name = 'Wireless Bluetooth Headphones'`
  );
  await client.query(
    `UPDATE purchases SET allowed_return_days = 7
     WHERE purchase_id = 'RS-10991' AND product_name = 'Stainless Steel Water Bottle'`
  );
  await client.query(
    `UPDATE purchases SET allowed_return_days = 30
     WHERE purchase_id = 'RS-11500' AND product_name = 'USB-C Fast Charger 30W'`
  );
}

async function seedIfEmpty(client) {
  const userCount = await client.query('SELECT COUNT(*)::int AS count FROM users');
  if (userCount.rows[0].count === 0) {
    const managerHash = await bcrypt.hash('admin123', 10);
    const cashierHash = await bcrypt.hash('pass123', 10);

    await client.query(
      `INSERT INTO users (username, password_hash, role) VALUES
        ($1, $2, 'MANAGER'),
        ($3, $4, 'CASHIER'),
        ($5, $4, 'CASHIER')`,
      ['manager', managerHash, 'cashier1', cashierHash, 'cashier2']
    );
  }

  const purchaseCount = await client.query('SELECT COUNT(*)::int AS count FROM purchases');
  if (purchaseCount.rows[0].count === 0) {
    await client.query(
      `INSERT INTO purchases
        (purchase_id, product_name, unit_price, total_quantity, returned_quantity, purchase_date, allowed_return_days, registered_by)
       VALUES
        ('RS-10245', 'Wireless Bluetooth Headphones', 1499.00, 3, 0, CURRENT_DATE - INTERVAL '2 days', 10, 'cashier1'),
        ('RS-10991', 'Stainless Steel Water Bottle', 499.00, 2, 0, CURRENT_DATE - INTERVAL '18 days', 7, 'cashier2'),
        ('RS-11500', 'USB-C Fast Charger 30W', 899.00, 1, 1, CURRENT_DATE - INTERVAL '3 days', 30, 'cashier1')`
    );

    await client.query(
      `INSERT INTO returns (purchase_id, product_name, returned_qty, refund_amount, processed_by, returned_at)
       VALUES ('RS-11500', 'USB-C Fast Charger 30W', 1, 899.00, 'cashier1', CURRENT_TIMESTAMP - INTERVAL '1 day')`
    );
  }

  await syncSampleReturnWindows(client);
}

async function initDb() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env and add your PostgreSQL connection string.');
  }

  const client = await pool.connect();
  try {
    await createTables(client);
    await migrateSchema(client);
    await seedIfEmpty(client);
  } finally {
    client.release();
  }
}

module.exports = { pool, initDb, logActivity };
