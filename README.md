# Tailor Desk

Tailor Desk is a multi-shop tailoring management application with a responsive browser workspace, a JSON API, and persistent SQLite storage.

## Run locally

Use Node.js 24 and run these commands in the repository root.

```powershell
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run seed
npm.cmd start
```

Open [Tailor Desk](http://127.0.0.1:3000). The development password is **TailorDemo!2026** for all demo accounts.

| Role | Demo email |
| --- | --- |
| Super admin | admin@tailor.test |
| Shop owner | owner@tailor.test |
| Tailor | meera@tailor.test |
| Customer | ananya@tailor.test |

Seed an empty development database only. The seed exits when accounts already exist, and Git ignores the database. On macOS or Linux use `npm` and `cp`.

```powershell
npm.cmd test
npm.cmd audit --omit=dev
```

## Business workflow

1. Register a customer and record their measurements using a garment template. Each save creates a version. Review unusual values flagged by the measurement checks.
2. Book an order with a garment, fabric, delivery date, price, and optional design reference. Record an advance in Finance. The order row offers a tracking link and PDF invoice.
3. Select a tailor and move the order to Assigned. Tailors can record progress on assigned work. Status rules cover stitching, quality check, trial, alteration, rework, and cancellation.
4. Record the balance and confirm delivery as the owner. The customer can give feedback after delivery.
5. Use the other modules for supplier purchases, stock consumption, expenses, customer history, appointment calendars, audit review, and date-filtered PDF and Excel reports.

For a clean installation, set a private `BOOTSTRAP_EMAIL` and `BOOTSTRAP_PASSWORD`, then run `npm run seed -- --bootstrap`. Sign in as super admin and create a shop and owner login. An owner can register matching employee and customer profiles before provisioning their accounts. Emails are unique across the installation. A profile linked to a login retains its email address.

## AI and external services

The assistant uses shop records to answer questions about due orders, balances, delivery risk, receipts, and allocation. It suggests available tailors based on skills and current workload. Forecasts use the last 30 days of observed activity as a baseline. The estimates and ranking are advisory.

Orders and measurements accept typed or dictated transcripts. Speech recognition depends on browser support and microphone permission. All drafts are reviewed and submitted with the standard form. The built-in measurement parser accepts phrases such as `Chest 38, Waist 32`. The built-in order parser accepts named fields such as `Customer: Ananya Rao, Garment: Shirt, Quantity: 1, Fabric: Cotton, Price: 900, Due: 2026-12-12`.

| Service | Setup |
| --- | --- |
| LLM | Set `LLM_BASE_URL` to a trusted OpenAI-compatible API base, usually ending in `/v1`. Set `LLM_API_KEY` and `LLM_MODEL`. Requests send context needed for the feature, such as a business summary or customer names for drafting. |
| WhatsApp | Set `WHATSAPP_API_VERSION`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TOKEN`, `WHATSAPP_TEMPLATE`, and `WHATSAPP_LANGUAGE`. Use an approved template with one body parameter and customer phone numbers in international format. Set `PUBLIC_URL` to the reachable HTTPS origin. Use opted-in contacts and a clean database when enabling sending. Demo contacts are fictional. |
| S3 | Set `S3_BUCKET`, `AWS_REGION`, and provider credentials. Set `S3_ENDPOINT` for a compatible provider. Keep the bucket private and authorize the app to read and write the `shops/` prefix. Downloads use short-lived signed URLs. |

The application builds its notification queue at startup and every minute. Events cover order confirmation, upcoming delivery, payment balance, overdue orders, low stock, appointments, inactive-customer follow-up, and monthly receipts. Entries with a recipient phone can use the configured WhatsApp template. Notifications lists queued and sent records. Live integration testing requires provider credentials.

## Architecture and database schema

The checkout started empty. Node.js, Express, native browser JavaScript, and SQLite are the actual stack. The proposed Next.js, FastAPI, PostgreSQL, and Alembic stack was replaced for this first implementation so the system could run locally without a separate database service or Docker daemon. Versioned SQL migrations run when the database opens.

| Table | Purpose |
| --- | --- |
| `shops` | Tenant identity |
| `users` | Global super admin or tenant-scoped login and salted scrypt hash |
| `records` | Typed, tenant-scoped business data in validated JSON, with record ID and timestamps |
| `audit` | Tenant, actor, action, target, and timestamp for important writes |
| `notifications` | Tenant-scoped event queue with deduplication key, recipient, and send timestamp |
| `migrations` | Applied database schema versions |

Business validation and state transitions live in `business.mjs` and `model.mjs`. The API loads the current tenant and role from storage on authenticated requests. Tailors and customers see assigned or owned records. Randomized customer tracking links expose the order code, garment, status, and due date. Money is stored in integer paise.

## Deployment and open decisions

The Dockerfile builds a single container. Mount a persistent data volume at `/data`, supply a random `JWT_SECRET` of at least 32 characters, and serve through HTTPS. Run `node seed.mjs --bootstrap` using the same volume and environment. Remove the bootstrap credentials after creating the administrator. Use a consistent SQLite backup taken while the service is stopped or use SQLite's online backup process.

Defaults include INR, one business time zone, and one shop per owner, tailor, or customer account. Finance tracks cash receipts, operating expenses, and recorded stock purchases. Confirm GST and invoice numbering, refunds and cancellation terms, shop hours and scheduling constraints, privacy and retention, and notification consent ahead of a live rollout. Payment methods record externally collected funds. The app has no payment gateway.

The notification worker is designed for a single process. Production account recovery, persistent retry and provider delivery reconciliation, formal stock valuation, and forecast accuracy on real operating history require further work. The tests cover core API workflows and tenant boundaries with an isolated in-memory database.


## Deploy on Render

Create a Blueprint from `SHAM-MAX/new-Tail` on `main`. It defines one Node 24 Starter service in Singapore with a 1 GB persistent disk and a generated JWT signing secret. Render will ask for `BOOTSTRAP_EMAIL` and a private `BOOTSTRAP_PASSWORD` of at least 12 characters. The first start creates the super admin on the mounted disk. Later starts preserve the account and existing data. The service uses a fresh database and leaves the local SQLite file on your computer.

After the service goes live, check `/healthz` and sign in with the configured administrator. You can remove the bootstrap variables once sign-in is verified. Use the service URL for customer tracking links. Set `PUBLIC_URL` if using a custom domain. See [Render persistent disks](https://render.com/docs/disks) and [Render pricing](https://render.com/pricing).
