# ReturnSafe

Retail product return fraud prevention system. Cashiers and managers register purchases with unique IDs and a per-product return period, verify eligibility, approve partial or full returns under a database lock, reject damaged or policy-violating returns, and audit every action.

**Stack:** Node.js, Express, PostgreSQL, bcryptjs, JWT, vanilla HTML/CSS/JavaScript.

## Local setup

1. Install [Node.js 18+](https://nodejs.org/) and a PostgreSQL database (local, [Neon](https://neon.tech), or [Supabase](https://supabase.com)).
2. Clone this folder and install dependencies:

```bash
npm install
```

3. Copy environment variables and fill them in:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Set at least:

```
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/returnsafe
JWT_SECRET=a-long-random-secret
NODE_ENV=development
PORT=3000
```

4. Start the app. Tables, demo users, and sample purchases are created automatically on first boot. Existing databases pick up `purchases.allowed_return_days` and `rejected_returns` on startup. The old shop-wide `shop_settings` table is removed.

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000).

### Demo accounts

| Role    | Username | Password |
|---------|----------|----------|
| Manager | `manager`  | `admin123` |
| Cashier | `cashier1` | `pass123` |
| Cashier | `cashier2` | `pass123` |

### Seeded purchase IDs

| ID        | Scenario |
|-----------|----------|
| `RS-10245` | Eligible, 10-day return period, 3 units remaining |
| `RS-10991` | 7-day return period, purchased 18 days ago (expired) |
| `RS-11500` | 30-day return period, fully returned |

## Cloud deployment (free)

### 1. PostgreSQL on Neon or Supabase

**Neon**

1. Create a project at [https://neon.tech](https://neon.tech).
2. Copy the connection string (`postgresql://...`). Use the pooled URL if Neon provides one.

**Supabase**

1. Create a project at [https://supabase.com](https://supabase.com).
2. Project Settings → Database → URI. Replace `[YOUR-PASSWORD]` with the database password.

You do not need to run SQL by hand. ReturnSafe creates tables and seeds demo data on startup.

### 2. Web service on Render

1. Push this repository to GitHub.
2. In [Render](https://render.com), create a **Web Service** from that repo.
3. Settings:
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
4. Environment variables:

| Key            | Value                                      |
|----------------|--------------------------------------------|
| `DATABASE_URL` | Neon or Supabase connection string         |
| `JWT_SECRET`   | A long random string (not the local value) |
| `NODE_ENV`     | `production`                               |

Render sets `PORT` for you. In production the app enables SSL for PostgreSQL (`rejectUnauthorized: false`) so Neon and Supabase connections work.

5. Deploy. Open the Render URL, sign in with a demo account, and exercise all five dashboard tabs.

## API overview

All routes except `POST /api/auth/login` require `Authorization: Bearer <jwt>`. Manager routes also require role `MANAGER`.

| Method | Path | Access | Purpose |
|--------|------|--------|---------|
| POST | `/api/auth/login` | Public | Authenticate and issue JWT |
| GET | `/api/auth/me` | Staff | Current user |
| POST | `/api/auth/logout` | Staff | Audit logout |
| POST | `/api/purchases` | Staff | Register purchase with `allowed_return_days` (0–365) and generate `RS-XXXXX` |
| GET | `/api/purchases/:purchaseId` | Staff | Verify ID, remaining qty, per-product deadline, eligibility |
| POST | `/api/returns` | Staff | Approve a return inside `SELECT … FOR UPDATE` |
| POST | `/api/returns/reject` | Staff | Log a cancelled return (damage or policy) without changing remaining quantity |
| GET | `/api/manager/logs` | Manager | Activity logs (`?status=All\|Success\|Rejected\|Alert`) |
| GET | `/api/manager/returns` | Manager | Approved return history |
| GET | `/api/manager/rejected-returns` | Manager | Cancelled / rejected returns |
| POST | `/api/manager/users` | Manager | Create cashier or manager |

Eligibility uses that purchase’s `allowed_return_days`. `0` means non-returnable. A return is expired when days since purchase are greater than that product’s window. Failed logins are written to `activity_logs` with status `Alert`. Expired, excess, and inspection-rejected returns are logged as `Rejected`. Concurrent approve requests cannot over-return units because the purchase row is locked until the transaction commits.
