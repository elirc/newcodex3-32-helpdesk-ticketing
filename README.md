# 32. Helpdesk Ticketing System

A JS/React/TypeScript/Node learning app about customer support tickets: intake, priorities, public versus internal comments, status changes, and SLA (first-reply deadline) checks.

This repo is one app from the `newcodex3` learning monorepo (`apps/32-helpdesk-ticketing`). Its sibling `newcodex3-32-helpdesk-ticketing-net` implements the same API in ASP.NET Core.

## What is inside

| Path | What it is | Status |
| --- | --- | --- |
| `server/src/index.ts` | The whole Express API in 49 lines: list and create tickets, add comments with an `internal` flag, change status, and list SLA breaches | Runs. Data lives in in-memory arrays |
| `server/prisma/schema.prisma` | Intended data model: `Ticket`, `TicketComment` (with `internal`), `TicketEvent`, `CannedReply` | Design only; the API does not use Prisma |
| `server/prisma/seed.ts` | Exports a constant listing demo subjects | Writes nothing |
| `client/src/App.tsx` | A support-queue mock | Hardcoded data; does not call the API |
| `docs/upskill.md` | Full code trace, concept chapters, exercises, review findings, and debugging drills | Start here |

Not implemented, even though the data model mentions them: assignment, canned replies, a ticket event timeline, priority-based SLAs, a route that reads comments, and any authentication.

## Running it

The app is meant to run inside the parent monorepo. The `tsconfig.json` files extend `../../../tsconfig.base.json`, and the server declares the workspace package `@learning/shared` (it never imports it). From the monorepo root, the inferred and unverified commands are:

```bash
npm install
npm run dev -w @learning/helpdesk-ticketing-server   # API on port 4032
npm run dev -w @learning/helpdesk-ticketing-client   # Vite UI
```

## Known behaviour worth knowing first

- Invalid input (for example a bad email) returns **500 HTML** rather than 400, because zod's `.parse` throws and there is no error middleware. This was verified by running the server.
- Every new ticket gets a 60-minute first-reply deadline whatever its priority, and `priority` accepts any string.
- Any status can move to any other status, including `CLOSED` back to `OPEN`.

See [docs/upskill.md](docs/upskill.md) for the line-by-line trace and the exercise ladder.
