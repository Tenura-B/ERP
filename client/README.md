# DrinkFlow ERP — Client

Next.js (App Router) frontend for **DrinkFlow ERP** — a complete Wholesale Beverage Distribution ERP covering procurement, central warehouse FEFO inventory, sales orders, invoicing, deliveries, fleet, returns, expenses, accounting, reports, and user administration.

## Architecture

```text
client/src/
├── app/                   # App Router routes for every ERP module
├── components/
│   ├── charts/            # SVG Sales Performance & Delivery Donut visualizations
│   ├── layout/            # DrinkFlow ERP Sidebar, Topbar, Alerts, Ctrl+K Quick Search
│   └── ui/                # Reusable ERP UI primitives (Button, Card, DataTable, Modal, Tabs, KPI)
├── data/                  # Realistic beverage distribution seed dataset
├── features/              # Component-wise module implementations (15 ERP modules)
├── lib/                   # Typed env accessor, API client for ../server, currency/unit formatters
├── store/                 # Connected ErpProvider state (FEFO, reservations, credit limits, AR/AP)
└── types/                 # Domain & API TypeScript definitions
```

## Scripts

```bash
npm run dev        # Start Next.js dev server (http://localhost:3000)
npm run build      # Create production build
npm run start      # Run production server
npm run lint       # Run ESLint
npm run typecheck  # Run TypeScript compiler check
```
