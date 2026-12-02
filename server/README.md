# DrinkFlow ERP — Server

NestJS backend environment configured with **Prisma ORM** and **MySQL**, aligned with `../client` (`http://localhost:5000/api`).

## Stack

- **Framework:** NestJS 12 (TypeScript, ESM)
- **Database:** MySQL 8.4 (via Docker Compose or local MySQL server)
- **ORM:** Prisma 7 (`@prisma/client` + `@prisma/adapter-mariadb`)
- **Config & Validation:** `@nestjs/config`, `zod`, `StandardSchemaValidationPipe`
- **Testing & Linting:** Vitest, Supertest, `oxlint`

## Environment Variables

Copy `.env.example` to `.env` (already pre-populated for local development):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime environment (`development`, `test`, `production`) |
| `PORT` | `5000` | HTTP port (matches `NEXT_PUBLIC_API_URL` in `../client`) |
| `API_PREFIX` | `api` | Global route prefix (`/api`) |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed CORS origin(s), comma-separated |
| `MYSQL_HOST` | `localhost` | MySQL host |
| `MYSQL_PORT` | `3306` | MySQL port |
| `MYSQL_DATABASE` | `drinkflow_erp` | MySQL database name |
| `MYSQL_USER` | `drinkflow` | MySQL username |
| `MYSQL_PASSWORD` | `drinkflow_password` | MySQL password |
| `MYSQL_ROOT_PASSWORD` | `root_password` | MySQL root password for Docker Compose |
| `DATABASE_URL` | `mysql://drinkflow:drinkflow_password@localhost:3306/drinkflow_erp` | Prisma MySQL connection URL |

## Project Structure

```text
server/
├── .env.example               # Sample environment variables
├── .env                       # Local environment variables (gitignored)
├── docker-compose.yml         # Local MySQL 8.4 container
├── prisma.config.ts           # Prisma 7 CLI & datasource config
├── prisma/
│   └── schema.prisma          # Prisma MySQL schema
└── src/
    ├── config/
    │   └── env.config.ts      # Zod environment schema & validator
    ├── database/
    │   ├── prisma.module.ts   # Global PrismaModule
    │   └── prisma.service.ts  # PrismaClient + MariaDB/MySQL adapter
    ├── health/
    │   ├── health.module.ts
    │   └── health.controller.ts # GET /api/health
    ├── app.module.ts
    └── main.ts                # Prefix, CORS, validation pipe, shutdown hooks
```

## Getting Started

1. Start MySQL 8.4 via Docker Compose (or point `DATABASE_URL` in `.env` to an existing MySQL server):

```bash
npm run db:up
```

2. Generate Prisma Client (and apply migrations once you add models to `prisma/schema.prisma`):

```bash
npm run prisma:generate
npm run prisma:migrate
```

3. Start the NestJS server:

```bash
npm run start:dev
```

## Scripts

```bash
npm run start:dev       # Start NestJS in watch mode
npm run build           # Compile production build to dist/
npm run start:prod      # Run production build
npm run typecheck       # Run TypeScript check
npm run lint            # Run oxlint
npm test                # Run Vitest unit tests
npm run test:e2e        # Run Vitest e2e tests
npm run db:up           # Start MySQL Docker container
npm run db:down         # Stop MySQL Docker container
npm run prisma:generate # Regenerate Prisma Client
npm run prisma:migrate  # Create and apply Prisma migrations
npm run prisma:push     # Push schema changes without migrations
npm run prisma:studio   # Open Prisma Studio
```
