# Meal Orders (مشروع طلب الوجبات الغذائية)

A production-ready full-stack meal ordering platform built with TypeScript across all applications.

## 🌟 Architecture & Monorepo Structure

```text
├── apps/
│   ├── api/          # Node.js + Express + MongoDB/Mongoose + TypeScript
│   ├── dashboard/    # React 19 + Vite + React Router + TypeScript
│   └── mobile/       # React Native + Expo + Expo Router + TypeScript
├── docker-compose.yml # Local MongoDB with persistent data volume
├── package.json       # Monorepo root with npm workspaces
└── README.md
```

---

## 🛠️ Tech Stack & Key Features

- **Backend (`apps/api`)**:
  - Express REST API with Mongoose and TypeScript.
  - Role-based admin authentication with HttpOnly cookies & JWT.
  - State machine for order transitions: `NEW → PREPARING → READY → COMPLETED` (or `CANCELLED`).
  - Optimistic concurrency control detecting conflicts when two admins update an order simultaneously.
  - Safe idempotency using `Idempotency-Key` and SHA-256 payload verification.
  - Currency calculation in minor units (cents/agorot) preventing floating-point inaccuracies.
  - Rate limiting on login and order submissions.
  - Secure file uploads (JPEG, PNG, WebP) with MIME & extension validation.
  - Privacy safeguards protecting customer phone numbers and sensitive data.

- **Admin Dashboard (`apps/dashboard`)**:
  - React with Vite & React Router.
  - Full English & Arabic internationalization with true RTL/LTR layout flipping.
  - Meals management: add/edit meals, upload images with live preview, toggle availability.
  - Orders live polling every 5 seconds when tab is active.
  - Pulse highlight for `NEW` orders, status filters, and order detail viewer.
  - Conflict recovery: prompts admin to refresh if status was modified by another operator.

- **Customer Mobile App (`apps/mobile`)**:
  - Expo & Expo Router with TypeScript.
  - True RTL support and instant language switcher (English / العربية), persisted via AsyncStorage.
  - Available meals catalog with pull-to-refresh and prominent imagery.
  - Meal detail view with description, quantity counter, and add-to-cart.
  - Persistent offline cart storage.
  - Store pickup checkout with guest ordering, duplicate submission prevention, and network retry retention.
  - Dynamic price change & out-of-stock reconciliation notifying the customer before final submission.
  - Clear success screen displaying server-generated order number.

---

## 🚀 Getting Started

### 1. Prerequisites
- Node.js (v18+)
- npm (v9+)
- Docker & Docker Compose (or local/cloud MongoDB)

### 2. Install Dependencies
Run the installation command from the repository root:
```bash
npm install
```

### 3. Start Database (MongoDB)
Start MongoDB via Docker Compose:
```bash
docker compose up -d
```
*Note: If you have a local MongoDB service or MongoDB Atlas cluster, update `MONGODB_URI` in `apps/api/.env`.*

### 4. Create Initial Administrator
Run the admin creation command specifying your chosen credentials (no default hardcoded passwords in repository):
```bash
npm --workspace=apps/api run seed:admin -- --email admin@mealorders.com --password SecurePassword123!
```

### 5. Seed Demo Meals
Populate the menu with initial bilingual meals and valid images:
```bash
npm --workspace=apps/api run seed:demo
```

### 6. Run the Applications

#### Start API Backend (Port 5000):
```bash
npm run start:api
```

#### Start Admin Dashboard (Port 5173):
In a new terminal:
```bash
npm run start:dashboard
```
Open [http://localhost:5173](http://localhost:5173) in your browser.

#### Start Mobile App (Expo):
In a new terminal:
```bash
npm run start:mobile
```
- Press `w` to open in Web Browser.
- Press `a` for Android Emulator.
- Press `i` for iOS Simulator.
- Scan QR code with Expo Go on a physical phone.

---

## 📱 Testing on a Physical Phone via LAN

1. Find your computer's local network IP address:
   - **Windows**: Run `ipconfig` (e.g. `192.168.1.100`)
   - **macOS/Linux**: Run `ifconfig` or `ip a`
2. Update `apps/api/.env`:
   ```env
   BASE_URL=http://192.168.1.100:5000
   ```
3. Update `apps/mobile/.env`:
   ```env
   EXPO_PUBLIC_API_URL=http://192.168.1.100:5000
   ```
4. Restart the API and Expo development server with `--tunnel` or on LAN mode:
   ```bash
   npm --workspace=apps/mobile start -- --lan
   ```

---

## 🧪 Testing & Verification

### Run Automated API Test Suite
Executes unit & integration tests covering authorization, idempotency, price mismatch detection, stock availability, and status transitions:
```bash
npm --workspace=apps/api test
```

### Run TypeScript Typechecks
```bash
npm --workspace=apps/api run typecheck
npm --workspace=apps/dashboard run typecheck
npm --workspace=apps/mobile run typecheck
```

### Build Production Bundles
```bash
npm --workspace=apps/api run build
npm --workspace=apps/dashboard run build
```
