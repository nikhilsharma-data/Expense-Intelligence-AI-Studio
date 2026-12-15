# Expense Intelligence Platform

A full-stack personal-finance web application for uploading bank statements, tracking spending, forecasting monthly expenses, detecting unusual transactions, and reviewing synthetic analytics evaluations.

## Features

- Signup, login, logout, and password reset flow with `bcryptjs` password hashing and expiring HS256 JWT bearer tokens
- CSV and text-based PDF statement upload with row/size validation and preview
- Deterministic automatic transaction categorization across 18 categories plus `Others`
- Dashboard KPIs for total income, total expenses, net transaction flow, and savings percentage
- Interactive charts for monthly income vs. expenses, category breakdown, expense distribution, and one-month expense forecasting
- Searchable, filterable, paginated transaction explorer with CSV export
- Explainable one-month expense forecast with chronological rolling-origin MAE/RMSE evaluation against a last-month baseline
- Robust median/MAD unusual-spending detection against prior same-category history
- Reproducible synthetic categorization (Keyword rules vs. Multinomial Naive Bayes) and anomaly detection research evaluation tab
- Account management controls (delete transactions, delete account) and read-only Admin Portal

## Technology

- Runtime: Node.js 22 (TypeScript)
- Backend: Express (`server.ts`, `server/*`) with in-memory data store
- Frontend: React 19, Vite, Tailwind CSS, Recharts (`src/*`)

## Running Locally

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`.

To build for production:

```bash
npm run build
NODE_ENV=production npm start
```
