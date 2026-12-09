require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const { initDb } = require('./config/db');
const { verifyToken, requireManager } = require('./middleware/auth');
const authRoutes = require('./routes/authRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const returnRoutes = require('./routes/returnRoutes');
const managerRoutes = require('./routes/managerRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', authRoutes);
app.use('/api/purchases', verifyToken, purchaseRoutes);
app.use('/api/returns', verifyToken, returnRoutes);
app.use('/api/manager', verifyToken, requireManager, managerRoutes);

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'ReturnSafe' });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ message: 'API route not found.' });
  }
  return next();
});

async function start() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not set. Copy .env.example to .env and set a secret.');
  }

  await initDb();
  app.listen(PORT, () => {
    console.log(`ReturnSafe running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start ReturnSafe:', err.message);
  process.exit(1);
});
