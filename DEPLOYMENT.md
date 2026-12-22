# RIDEX — Cross-Device Docker & 1 Lakh (100,000+) User Scaling Guide

RIDEX is containerized with a multi-stage **Node 20 + Nginx 1.27 Alpine** Docker build so it runs identically on **Windows, macOS, Linux, Raspberry Pi/ARM64, and Cloud Servers**, while remaining accessible on **phones, tablets, and desktops** over HTTP and HTTPS (required by mobile browsers for QR camera access).

---

## 1. Quick Start on Any Device (Docker)

1. Ensure [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/macOS) or Docker Engine + Compose (Linux) is installed.
2. Verify `.env` has your Supabase credentials:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
   ```
3. Build and start the container:
   ```bash
   docker compose up -d --build
   ```
4. Open RIDEX:
   - **Desktop / Local:** `http://localhost:8080` or `https://localhost:8443`
   - **Mobile Camera QR Scan on Same Wi-Fi:**
     Pass your machine's LAN IP as `SSL_HOST` so the container generates a SAN TLS cert covering your IP:
     ```bash
     SSL_HOST=192.168.1.25 docker compose up -d --build
     ```
     Then open `https://192.168.1.25:8443` on your mobile browser and proceed past the local self-signed prompt (or terminate TLS with Let's Encrypt / Cloudflare in production).

---

## 2. How RIDEX Scales to 1,00,000 (1 Lakh) Users

### A. Frontend & Edge Delivery
- **Route & Heavy-Module Code Splitting:** Role portals (`StudentDashboard`, `RideSharingPage`, `DigitalCheckoutPage`, `ProfilePage`, `WardenPortal`, `SecurityPortal`, `AdminPortal`, `ProctorPortal`) and heavy dependencies (`html5-qrcode` camera scanner, `leaflet` Ballari map) are lazy-loaded only when needed (`React.lazy` + `Suspense`).
- **Vendor Chunking (`vite.config.js`):** Core vendor libraries (`vendor-react`, `vendor-motion`, `vendor-supabase`, `vendor-qr`, `vendor-map`, `vendor-icons`) compile into separate immutable hashed chunks.
- **High-Concurrency Nginx (`nginx/nginx.conf`):** Configured with `worker_connections 4096`, `open_file_cache`, `gzip` level 6, and `Cache-Control: public, max-age=31536000, immutable` on `/assets/*`. Because the image is stateless (~30 MB Alpine), you can horizontally scale behind any Load Balancer or Cloudflare CDN (`docker compose up -d --scale ridex-web=4` when behind a reverse proxy).

### B. Client Data & Storage Architecture (`src/context/AppContext.jsx`)
- **Zero Anonymous Full-Table Scans:** Visitors on the Login page perform only a 0-row `HEAD` connectivity check instead of pulling 10 tables.
- **Strict Role-Scoped & Bounded Queries:**
  - **Students** load only their own `students` row, own `gate_passes` (limit 100), same-gender `ride_requests` (limit 150), and their assigned proctor.
  - **Proctors** load only their assigned students, alerts (limit 200), and those students' passes.
  - **Wardens** load only `Hosteller` passes (limit 400) and scoped hosteller profiles.
  - **Security** loads active/recent passes (limit 400) and resolves any older pass or student/proctor profile on-demand during QR verification.
  - **Admin** loads bounded 200–500 row working slices alongside exact server `count` totals (`dbCounts`) and runs **server-side `ILIKE` search** (`searchStudentsInSupabase`) across 100k+ students.
- **`QuotaExceededError`-Safe `localStorage`:** Cached browser arrays are bounded when Supabase is active, with automatic session-only fallback if mobile device storage is tight.

### C. PostgreSQL Database Tuning (`supabase/scale_100k_migration.sql`)
Run `supabase/scale_100k_migration.sql` in **Supabase Dashboard -> SQL Editor** before high load:
- Adds `pg_trgm` GIN indexes on `students(name, usn, email)` for fast partial search across 100k+ students.
- Adds composite & **partial indexes** on active gate passes (`status IN ('PENDING', 'APPROVED')`), hosteller passes, open gender-filtered ride requests (`status = 'OPEN'`), and unread proctor alerts.
- Enable **Supavisor Connection Pooling (Transaction Mode, port 6543)** in Supabase Project Settings and upgrade compute / read-replicas as concurrent active connections grow.
