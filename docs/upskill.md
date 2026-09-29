# Helpdesk Ticketing Upskill Lab

This guide turns the helpdesk into a training lab for support workflows, SLA timers, public/internal comments, assignment queues, canned replies, and email-thread boundaries.

## Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/helpdesk-ticketing-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/helpdesk-ticketing-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/helpdesk-ticketing-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - tickets, comments, events, canned replies.
2. [index.ts](../server/src/index.ts) - ticket CRUD, comments, status transitions, SLA breach check.
3. [App.tsx](../client/src/App.tsx) - support queue UI.

## Key Flows

### Flow: Create Ticket

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate request | API | [index.ts](../server/src/index.ts) | Requires requester email and subject | Spam and abuse controls missing |
| Assign SLA | Domain | [index.ts](../server/src/index.ts) | Sets first reply deadline | Business-hours math not implemented |
| Queue display | UI | [App.tsx](../client/src/App.tsx) | Shows priority/status/SLA | Needs sorting by urgency |

### Flow: Add Comment

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate comment | API | [index.ts](../server/src/index.ts) | Requires author/body/internal flag | Internal notes can leak if routes mix views |
| Persist comment | DB model | [schema.prisma](../server/prisma/schema.prisma) | Stores `internal` boolean | Email renderer must honor it |
| Notify customer | Future worker | N/A | Public comments should send email | Synchronous email would be brittle |

## Stack Mastery

**SLA workflows:** SLA is a product contract. It requires priority, customer tier, business hours, holidays, pause states, and breach jobs.

**Public vs internal comments:** [schema.prisma](../server/prisma/schema.prisma) models `internal`. Every API response and email renderer must respect it.

**Ticket lifecycle:** Status transitions should be explicit: open, pending, resolved, closed, reopened.

**Event timeline:** [TicketEvent](../server/prisma/schema.prisma) is where assignment, priority, SLA breach, and status changes belong.

## Pattern Cards

### Pattern: Internal Notes Boundary

**Problem:** Agents need private collaboration.
**Real example:** `TicketComment.internal` in [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** internal comments included in customer email or portal API.

### Pattern: SLA Breach Job

**Problem:** Tickets need time-based escalation.
**Real example:** `/api/sla/breaches` in [index.ts](../server/src/index.ts).
**Failure modes:** checking only when someone opens the page.

### Pattern: Event-Sourced Timeline Lite

**Problem:** Support history must be explainable.
**Real example:** `TicketEvent` in [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** overwriting status with no history.

## Code Reading Gym

1. Annotate [index.ts](../server/src/index.ts): where status can change.
2. Annotate [schema.prisma](../server/prisma/schema.prisma): which data is customer-visible.
3. Annotate [App.tsx](../client/src/App.tsx): what sorting/filter controls a support agent needs.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
sendEmail(ticket.comments.map(c => c.body).join("\n"));
```

Better shape: email only public comments and render from a customer-safe view model.

## Quality Engineering

Testing recipes:

- Internal comments never appear in customer response.
- Urgent tickets receive shorter SLA deadlines.
- Resolved tickets can be reopened by new customer reply.
- SLA breach query ignores closed tickets.
- Canned reply expansion preserves user edits.

Debug scenarios:

1. Customer sees internal notes: inspect response mapping.
2. SLA breach missed: inspect business-hours and job scheduling.
3. Duplicate tickets: inspect inbound email threading token.

Security checklist:

- Rate-limit public ticket creation.
- Sanitize HTML in email/comment rendering.
- Separate customer portal auth from agent auth.
- Log agent actions that change ticket state.

## Contribution Practice

Good first tickets: add priority filter, add canned reply list, add assignment endpoint, add ticket search.

Mid-level tickets: add business-hours SLA calculator, add inbound email threading, add customer portal safe view.

Senior projects: design support queue routing, design SLA policy engine, design escalation workflow.

## Interview Prep From This App

System design: Design Zendesk-lite. Mid-level focus: state transitions, private/public boundaries, SLA jobs, search, audit.

Code review: Block any path that returns internal comments to unauthenticated/customer users.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| SLA ignores business hours | [index.ts](../server/src/index.ts) | False breaches | High | SLA calendar service |
| Internal comments not separated by route | [index.ts](../server/src/index.ts) | Data leak | High | Customer-safe DTOs |
| No inbound email idempotency | [schema.prisma](../server/prisma/schema.prisma) | Duplicate comments | Medium | Message-ID table |

## Verification Notes

Created on 2026-07-05. No installs, builds, database migrations, email, or background jobs were run.
