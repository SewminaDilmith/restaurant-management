# Restaurant Management System (demo)

A demo restaurant management web app.

## Features (planned)
- Google sign-in with roles: Admin, Cashier, Kitchen
- Menu with stock counts and low-stock alerts
- Orders with notes (e.g. "no onions") and availability checks
- Live kitchen screen (WebSockets)
- Table reservations and walk-ins
- Payments and receipts
- End-of-day summary with charts

## Tech
TypeScript, Node.js, Express, Socket.IO, Prisma, PostgreSQL, React (Vite), Chart.js. Hosted on Railway.

## Branches
- `main` - the live system (deployed to Railway)
- `development` - tested work waiting to go live
- `feature/*` - one branch per piece of work, merged into `development` by pull request
