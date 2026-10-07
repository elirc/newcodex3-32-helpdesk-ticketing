# Helpdesk Ticketing Upskill Lab

This guide turns the helpdesk app into a training lab for support workflows: ticket intake, public versus internal comments, status lifecycles, and SLA (service-level agreement) deadlines. The whole backend is one 49-line file, [server/src/index.ts](../server/src/index.ts). You can read every line of it in one sitting, so this guide traces all of it and then builds exercises, review findings, and debugging drills on top of it.

Two rules for using this guide:

- **Code beats prose.** Where this guide and the code disagree, the code wins. Line numbers refer to the files as committed.
- **Verified versus inferred.** Each claim is marked either as something that was run (see [Verification Notes](#verification-notes)) or as read from the code. Install and dev-server commands are inferred from `package.json` and were not run.

## 1. What Is Actually Here

| Area | Implemented in running code? | Where |
| --- | --- | --- |
| List tickets | Yes | [index.ts:19](../server/src/index.ts) |
| Create ticket (validated by zod) | Yes | [index.ts:21-26](../server/src/index.ts) |
| Add a comment with an `internal` flag | Yes, write-only | [index.ts:28-35](../server/src/index.ts) |
| Read comments | **No route** | none |
| Change status | Yes, any status to any status | [index.ts:37-43](../server/src/index.ts) |
| SLA breach list | Yes, `OPEN` tickets only | [index.ts:45-47](../server/src/index.ts) |
| Health check | Yes | [index.ts:18](../server/src/index.ts) |
| Assignment endpoint | **No.** `assigneeId` exists on seed data only | [index.ts:11-13](../server/src/index.ts) |
| Canned replies | **No route.** Model only | [schema.prisma:58-62](../server/prisma/schema.prisma) |
| Ticket events / timeline | **No.** Model only | [schema.prisma:49-56](../server/prisma/schema.prisma) |
| Priority-based SLA | **No.** Every new ticket gets 60 minutes | [index.ts:23](../server/src/index.ts) |
| Authentication or roles | **None.** Any caller can do anything | whole file |
| Database | **None at runtime.** Two `const` arrays in memory | [index.ts:12-16](../server/src/index.ts) |
| UI talking to the API | **No.** The client renders a hardcoded array | [App.tsx:1-5](../client/src/App.tsx) |

The Prisma schema describes the intended persistence model, but nothing imports `@prisma/client`. Treat [schema.prisma](../server/prisma/schema.prisma) as a design document and `index.ts` as the behaviour.

## 2. Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from the parent monorepo root | Inferred, not run |
| Run API | `npm run dev -w @learning/helpdesk-ticketing-server` (runs `tsx src/index.ts`, port 4032 or `$PORT`) | Inferred from [server/package.json](../server/package.json) |
| Run UI | `npm run dev -w @learning/helpdesk-ticketing-client` (Vite) | Inferred from [client/package.json](../client/package.json) |
| Seed | `npm run seed -w @learning/helpdesk-ticketing-server` | Inferred. See the caveat below |
| Typecheck | `npm run typecheck -w @learning/helpdesk-ticketing-server` | Inferred, not run |

Standalone caveats, read from the files:

- Both `tsconfig.json` files extend `../../../tsconfig.base.json`. That path only resolves when this app sits at `apps/32-helpdesk-ticketing/` inside the parent `newcodex3` monorepo. In this standalone repo the file is missing, so `tsc` fails before checking anything.
- [server/package.json](../server/package.json) declares `@learning/shared` as a dependency. `index.ts` never imports it, and the parent ARCHITECTURE notes that apps 31-40 do not use the shared package. The dependency is unused, but `npm install` still needs the workspace to resolve it.
- [prisma/seed.ts](../server/prisma/seed.ts) exports one object (`seedHelpdesk`) and writes nothing. `npm run seed` therefore runs and exits with no visible effect. The demo data actually lives in `index.ts:12-15`.

First files to open, in order:

1. [index.ts](../server/src/index.ts): all behaviour, 49 lines.
2. [schema.prisma](../server/prisma/schema.prisma): the intended data model, including the parts the code does not implement yet.
3. [App.tsx](../client/src/App.tsx): a static mock of the agent queue.

## 3. Complete Backend Trace

### 3.1 Boot (lines 1-9)

`helmet()` adds security headers, `cors()` with no options allows every origin, and `express.json()` parses JSON bodies. There is no error-handling middleware, so Express's built-in final handler deals with every thrown error. That decision shapes all the error behaviour below.

### 3.2 State (lines 11-16)

```ts
type Ticket = { id: string; requesterEmail: string; subject: string; status: "OPEN" | "PENDING" | "RESOLVED" | "CLOSED"; priority: string; assigneeId?: string; firstReplyDue: string };
```

Three things to notice:

- `status` is a closed union, but `priority` is a plain `string`. The Prisma enum `TicketPriority` (`LOW | NORMAL | HIGH | URGENT`) is not mirrored here.
- `firstReplyDue` is an ISO **string**, not a `Date`. Every comparison has to parse it again (line 46).
- `comments` is `unknown[]` (line 16). The compiler cannot help you write a "read comments" route safely until you give it a type.

The seed tickets compute their deadlines from `Date.now()` when the module loads. `tic-1` is due 45 minutes after boot and `tic-2` two hours after boot.

### 3.3 `GET /health` and `GET /api/tickets` (lines 18-19)

These return the service name and the whole `tickets` array. There is no pagination, filtering, or sorting. The README's "support queue" sorting by urgency does not exist on the server.

### 3.4 `POST /api/tickets` (lines 21-26)

```ts
const input = z.object({ requesterEmail: z.string().email(), subject: z.string().min(5), priority: z.string().default("NORMAL") }).parse(req.body);
const ticket: Ticket = { id: `tic-${tickets.length + 1}`, status: "OPEN", assigneeId: undefined, firstReplyDue: new Date(Date.now() + 60 * 60_000).toISOString(), ...input };
```

Step by step:

1. `z.object(...).parse` validates the body. By default zod **strips** keys it does not know about, so a client cannot inject `status`, `id`, or `firstReplyDue`. This was verified: posting `"status":"CLOSED","id":"evil"` produced `tic-3` with status `OPEN`.
2. `priority` accepts **any** string. `"WHATEVER"` was accepted and stored.
3. `...input` is spread **last**. That is safe only because zod stripped unknown keys. If someone later changes the schema to `.passthrough()`, the spread would let the client overwrite `id` and `status`. Spread order is a security property here.
4. The ID comes from `tickets.length + 1`. That is fine while nothing is ever deleted. Once a delete route exists, it produces duplicate IDs (see Exercise E6).
5. Every ticket gets a 60-minute first-reply deadline, whatever its priority.
6. The response is `201` with the ticket. No `Location` header is set.

When validation fails, `parse` **throws** a `ZodError`. Express 4 catches errors thrown synchronously in a handler and passes them to its default handler, which answers `500` with an HTML error page. In development mode that page includes the stack trace. Verified: an invalid email returned `500 text/html` containing `ZodError`. That is a client error reported as a server error (Finding F1).

### 3.5 `POST /api/tickets/:ticketId/comments` (lines 28-35)

1. The handler validates `authorId` (any string, can even be empty), `body` (at least 1 character), and `internal` (defaults to `false`).
2. Validation runs **before** the ticket lookup. A bad body on a missing ticket returns 500, not 404.
3. A missing ticket gets `res.sendStatus(404)`, which sends the plain-text body `Not Found`.
4. The comment object spreads `...input` after `ticketId`. Because zod strips unknown keys, a client cannot override `ticketId`.
5. `authorId` comes from the request body. Nothing proves who the caller is, so anyone can post an internal note as `agent-1`.

There is **no route that reads comments** (`GET /api/tickets/tic-1/comments` returned Express's default `404 Cannot GET`). So the internal-note leak described in the old risk register cannot happen today. It is a design risk for the first read route someone writes, not a current bug.

### 3.6 `PATCH /api/tickets/:ticketId/status` (lines 37-43)

`z.enum([...])` restricts the target status, but there is no transition table. `CLOSED -> OPEN` succeeded in the verification run. No event is recorded and `updatedAt` does not exist on the in-memory type. Moving a ticket out of `OPEN` and back again does not reset `firstReplyDue`.

### 3.7 `GET /api/sla/breaches` (lines 45-47)

```ts
tickets.filter((ticket) => ticket.status === "OPEN" && new Date(ticket.firstReplyDue) < new Date())
```

- Only `OPEN` tickets can breach, so a `PENDING` ticket that is overdue is invisible. Whether that is right depends on product policy (many helpdesks pause the SLA clock while waiting on the customer).
- The comparison is strict `<`. A ticket due exactly now is not breached.
- `new Date("garbage")` is `Invalid Date`, and any comparison with `NaN` is `false`, so a malformed deadline silently never breaches. The code cannot produce one today, but data imported later could.
- It is a **pull** query. Nothing alerts anyone. The "SLA Breach Job" pattern card below describes the push design that the code does not have.
- Right after boot it returns `[]`. The earliest possible breach is `tic-1`, 45 minutes after start, because API-created tickets are always 60 minutes out and cannot be backdated.

### 3.8 Listen (line 49)

`process.env.PORT ?? 4032`. Port 4032 matches the app number, a convention across apps 31-40.

## 4. Concept Chapters

### 4.1 Validation at the edge with zod

Each handler defines its own schema inline. Three zod behaviours matter here:

| Behaviour | Where it shows | Consequence |
| --- | --- | --- |
| Unknown keys stripped | line 22, line 29 | Mass-assignment of `status`/`id` blocked (verified) |
| `.default(...)` | `priority` (line 22), `internal` (line 29) | Omitted fields get safe values; note `internal` defaults to **public** |
| `.parse` throws | every handler | Without an error handler, the result is a 500 |

`internal: z.boolean().default(false)` deserves a pause. Defaulting to *public* means a client bug that forgets the field publishes an agent's note to the customer. A safer default for an agent-facing endpoint is `true`, or making the field required. This is a product decision; the code currently chooses the riskier default.

A mid-level pattern is to hoist schemas to module scope (`const CreateTicket = z.object(...)`), infer the type with `z.infer<typeof CreateTicket>`, and use `safeParse` so you choose the status code:

```ts
// Sketch for an exercise, not repo code.
const result = CreateTicket.safeParse(req.body);
if (!result.success) return res.status(400).json({ errors: result.error.flatten() });
```

### 4.2 Errors in Express 4

With no `app.use((err, req, res, next) => ...)`, Express's final handler takes over. Here is what was observed:

| Trigger | Status | Body |
| --- | --- | --- |
| `ZodError` thrown in a handler | 500 | HTML page with the stack (development) |
| Malformed JSON body (`express.json`) | 400 | HTML page with a `SyntaxError` |
| Unknown route | 404 | HTML `Cannot GET ...` |
| `res.sendStatus(404)` in a handler | 404 | text `Not Found` |

A JSON API that answers in four different shapes is hard for clients. One error middleware fixes all of them. Express hides the stack trace when `NODE_ENV=production`; this is framework default behaviour, so verify it against the Express docs for your version. Note also that Express 4 only catches *synchronous* throws. If these handlers ever become `async` (for example, once Prisma is wired in), a rejected promise is **not** forwarded to the error handler unless you wrap it. Express 5 changes this, so verify for your version.

### 4.3 State lives in process memory

The two arrays are the whole database:

- Restarting the server loses every ticket and comment.
- Two server instances would each have their own arrays.
- Node runs handlers on one thread, so `tickets.push` cannot interleave between requests. In the .NET twin, `List<T>` *is* shared across thread-pool threads (see section 9).

### 4.4 Time and SLA

SLA logic is time logic, and time logic is hard to test when it calls `new Date()` inside the function. Line 46 does exactly that. The standard move is to inject `now`:

```ts
// Sketch: what an extracted, testable version looks like.
export const breaches = (tickets: Ticket[], now: Date) =>
  tickets.filter((t) => t.status === "OPEN" && new Date(t.firstReplyDue) < now);
```

Real SLA policies also involve priority, customer tier, business hours, holidays, and paused states. The .NET twin already varies the deadline by priority (`SlaFor`, 15 minutes to 24 hours). The TypeScript app does not.

### 4.5 Public versus internal comments

The `internal` flag exists on the write path ([index.ts:29](../server/src/index.ts)) and in the schema ([schema.prisma:45](../server/prisma/schema.prisma)). The boundary that matters is the **read** path, which does not exist yet. Design rule: build two view models, `AgentComment` (all fields) and `CustomerComment` (no internal notes, no `authorId`), and have every customer-facing route and email renderer accept only the customer type. The type system then enforces the boundary.

### 4.6 Lifecycle as a state machine

The status enum has four values; the schema has the same four. "Reopen" in the README is not a status. It is the transition `RESOLVED -> OPEN`. A transition table makes the rules reviewable:

| From \ To | OPEN | PENDING | RESOLVED | CLOSED |
| --- | --- | --- | --- | --- |
| OPEN | - | allow | allow | ? |
| PENDING | allow | - | allow | ? |
| RESOLVED | allow (reopen) | ? | - | allow |
| CLOSED | ? | ? | ? | - |

Cells marked `?` are product decisions. Today the code allows every cell.

### 4.7 Schema versus runtime drift

| Concept | schema.prisma | index.ts | Gap |
| --- | --- | --- | --- |
| Priority | enum `LOW/NORMAL/HIGH/URGENT` | any `string` | `"WHATEVER"` accepted |
| `resolveDue` | required `DateTime` | absent | No resolution SLA |
| `createdAt`/`updatedAt` | present | absent | No ordering or audit time on tickets |
| IDs | `cuid()` | `tic-N` | Sequential IDs are guessable |
| `TicketEvent` | model | absent | No timeline |
| `CannedReply` | model | absent | No route |
| Comment cascade | `onDelete: Cascade` | no delete route | n/a yet |

## 5. Feature Traces

### Flow: Create Ticket

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Parse JSON | Express | index.ts:9 | `express.json()` | Malformed JSON returns a 400 HTML page |
| Validate | zod | index.ts:22 | Email format, subject at least 5 characters, priority any string | Bad input returns 500 |
| Build | handler | index.ts:23 | ID from array length, fixed 60-minute SLA | Priority ignored |
| Persist | memory | index.ts:24 | `tickets.push` | Lost on restart |
| Respond | handler | index.ts:25 | 201 + JSON | No `Location` header |
| Show | UI | App.tsx:1-5 | Nothing. The UI is hardcoded | New ticket never appears |

### Flow: Add Comment

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate | zod | index.ts:29 | `authorId`, `body`, `internal` (default `false`) | Spoofable author; defaults to public |
| Find ticket | handler | index.ts:30-31 | Linear search, 404 text | Validation runs first |
| Persist | memory | index.ts:32-33 | `com-N` ID, `createdAt` | No read route |
| Notify | none | n/a | Nothing is sent | Future email must filter `internal` |

### Flow: Status Change and Breach Check

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate | zod | index.ts:38 | Enum of four statuses | Unknown status returns 500 |
| Mutate | handler | index.ts:41 | Overwrites `status` | No transition rules, no event |
| Query | handler | index.ts:46 | `OPEN` and past due | Pull-only; `PENDING` ignored |

## 6. Pattern Cards

### Pattern: Internal Notes Boundary

**Problem:** Agents need private collaboration on a ticket the customer can also read.
**In this repo:** `internal` flag on write ([index.ts:29](../server/src/index.ts)) and in the schema ([schema.prisma:45](../server/prisma/schema.prisma)). No read path yet.
**Failure modes:** a customer route or email renderer that maps `comments` without filtering, or a client that forgets the flag and relies on the public default.

### Pattern: SLA Breach Job

**Problem:** Tickets need time-based escalation even when nobody is looking.
**In this repo:** only the pull query `/api/sla/breaches` ([index.ts:45-47](../server/src/index.ts)).
**Failure modes:** a breach is only "detected" when someone opens a dashboard; the same breach alerts on every poll because nothing records that it was already reported.

### Pattern: Event-Sourced Timeline Lite

**Problem:** Support history must be explainable ("who closed this and when?").
**In this repo:** the `TicketEvent` model ([schema.prisma:49-56](../server/prisma/schema.prisma)) with a free-form `type` string and a `Json` payload. Nothing writes to it.
**Failure modes:** status overwritten in place (exactly what line 41 does), with no history.

### Pattern: Allow-list Input, Server-owned Fields

**Problem:** Clients must not set `id`, `status`, or deadlines on create.
**In this repo:** zod's default key stripping plus the server-built object at line 23. Verified to hold.
**Failure modes:** switching to `.passthrough()` or spreading `req.body` directly.

## 7. Exercise Ladder

Each exercise has a **Goal** and a **Check**. Exercises marked *(plain node)* run with Node 22 and no installs. The reference solutions for E1-E4 were run with `node --test`. Exercises that need Express or zod require the parent monorepo's `npm install`.

**E1. Extract and test the breach filter** *(plain node)*
Goal: copy line 46 into `breach.mjs` as `breaches(tickets, now)` with `now` injected, then write `breach.test.mjs`.
Check: `node --test breach.test.mjs` passes these cases. With `now = 2026-01-01T12:00:00Z`, an `OPEN` ticket due `11:59` breaches. A `PENDING` ticket due `11:00` does not. An `OPEN` ticket due exactly `12:00` does not (strict `<`). An `OPEN` ticket with `firstReplyDue: "soon"` does not.

**E2. Priority-based SLA** *(plain node)*
Goal: write `slaMinutes(priority)` that mirrors the .NET twin's `SlaFor`: `URGENT` 15, `HIGH` 60, `NORMAL` 240, anything else 1440.
Check: `["URGENT","HIGH","NORMAL","LOW","WHATEVER"].map(slaMinutes)` deep-equals `[15, 60, 240, 1440, 1440]`. Then decide whether `"WHATEVER"` should even reach this function (see E5).

**E3. Transition table** *(plain node)*
Goal: encode the table in section 4.6 as `ALLOWED[from] = [...to]`, filling in the `?` cells with your own policy, and write `canMove(from, to)`.
Check: tests assert `canMove("RESOLVED","OPEN") === true` and that whatever you decided for `CLOSED` holds. Write one sentence justifying each `?` you filled.

**E4. Map every status the API can return** *(read-only)*
Goal: list every status code and body shape each route can produce, using section 3.
Check: your list includes all six of these: `200` JSON, `201` JSON, `404` text `Not Found`, `404` HTML `Cannot GET`, `400` HTML (bad JSON), and `500` HTML (`ZodError`).

**E5. Constrain priority**
Goal: replace `z.string().default("NORMAL")` with `z.enum(["LOW","NORMAL","HIGH","URGENT"]).default("NORMAL")` and update the `Ticket` type.
Check: posting `"priority":"WHATEVER"` no longer creates a ticket, and the compiler now rejects any code that assigns an unknown priority.

**E6. Break the ID generator**
Goal: add `DELETE /api/tickets/:id` and then create a new ticket.
Check: show that after deleting `tic-1` and creating a ticket, you get two tickets with ID `tic-2`. Then fix it with a monotonic counter or `crypto.randomUUID()` (built into Node, no install).

**E7. One error middleware**
Goal: add a final `app.use((err, _req, res, _next) => ...)` that maps `ZodError` to 400 JSON (`{ errors: err.flatten() }`), JSON parse errors to 400 JSON, and everything else to 500 JSON without a stack.
Check: the invalid-email request from section 3.4 now returns `400 application/json`. An unknown route still returns 404; add a JSON 404 handler for it too.

**E8. Read comments safely**
Goal: add `GET /api/tickets/:id/comments?view=customer|agent`. First give `comments` a real type in place of `unknown[]`.
Check: with one public and one internal comment, `view=customer` returns one item and `view=agent` returns two. A test asserts that the customer response contains no `internal: true` item and no `authorId`.

**E9. Enforce transitions**
Goal: use your E3 table in the PATCH handler and return `409` for a forbidden move.
Check: `CLOSED -> OPEN` returns 409 (if your policy forbids it) and the ticket is unchanged.

**E10. Write the timeline**
Goal: add an in-memory `events` array shaped like `TicketEvent` and append `{ type: "status_changed", payload: { from, to } }` on every PATCH.
Check: `GET /api/tickets/:id/events` lists the transitions in order. A rejected (409) transition writes no event.

**E11. Assignment endpoint**
Goal: add `PATCH /api/tickets/:id/assignee` that sets `assigneeId` and writes an `assigned` event.
Check: the README's "assignment" claim becomes true. Unassigning (`null`) is also recorded.

**E12. Make the breach check push-based**
Goal: run `setInterval` (or design a queue job) that computes breaches with an injected clock and records `sla_breached` events once per ticket.
Check: a test advancing a fake clock past the deadline produces exactly one event per ticket, even if the job runs twice.

**E13. Wire the UI**
Goal: make [App.tsx](../client/src/App.tsx) fetch `/api/tickets` and show minutes until `firstReplyDue`.
Check: a ticket created with `curl` appears after refresh. The hardcoded "Need tax receipt" row (which the API never had) disappears.

## 8. Senior Review Findings

Evidence is from reading the code and from the probe run described in [Verification Notes](#verification-notes).

| ID | Finding | Evidence | Impact | Fix |
| --- | --- | --- | --- | --- |
| F1 | Validation errors return 500 HTML with a stack trace | index.ts:22/29/38 `.parse` with no error middleware; probe returned `500 text/html` with `ZodError` | Clients cannot tell bad input from outages; stack and file paths leak in development | E7 |
| F2 | No authentication; comment author comes from the body | index.ts:29 `authorId: z.string()` | Anyone can post internal notes as any agent | Session-derived author |
| F3 | Any status transition allowed | index.ts:38-41; probe `CLOSED -> OPEN` = 200 | Closed tickets can be reopened silently | E3/E9 |
| F4 | Priority is free text and ignored by SLA | index.ts:22-23; probe stored `"WHATEVER"` | SLA does not reflect urgency; schema enum bypassed | E2/E5 |
| F5 | `internal` defaults to `false` (public) | index.ts:29 | A forgetful client publishes private notes once a read path exists | Require the field or default `true` |
| F6 | Breach detection is pull-only and ignores `PENDING` | index.ts:46 | Missed escalations; policy implicit | E12 plus a written policy |
| F7 | No history of changes | index.ts:41 overwrites in place | Support cannot answer "who closed this?" | E10 |
| F8 | `seed` script writes nothing | seed.ts exports a constant | New contributors think seeding worked | Make it insert, or rename it |
| F9 | README and earlier docs claimed assignment and canned replies | no such routes | Misleading scope | Corrected in this pass |

Things the code gets right, worth keeping:

- Server-owned fields (`id`, `status`, `firstReplyDue`) cannot be set by clients, because zod strips unknown keys before the spread (verified).
- 404 for missing tickets on both mutating routes.
- `201` on create.
- The schema already separates comments from events and uses `onDelete: Cascade`, which is the right shape for the persistence layer.

## 9. Cross-Stack Comparison (TypeScript vs the `-net` twin)

The twin repo `newcodex3-32-helpdesk-ticketing-net` implements the same routes in one `Program.cs`. Rows marked *verify* are framework defaults that were read, not run.

| Concern | TypeScript (this repo) | .NET twin `Program.cs` |
| --- | --- | --- |
| Routes | 6, including `/health` | 5, no `/health` |
| Validation | zod: email format, subject at least 5 | None; record binding only |
| Priority | free string | `TicketPriority` enum |
| SLA deadline | fixed 60 min | `SlaFor`: 15 min / 1 h / 4 h / 24 h |
| Bad input | 500 HTML (verified) | 400 from binding failures (*verify*) |
| Enum JSON format | strings | integers by default unless a `JsonStringEnumConverter` is added (*verify*) |
| Create response | `201`, no Location | `Results.Created` with Location |
| Concurrency | single-threaded event loop | `List<T>` shared across thread-pool threads; not thread-safe |
| Missing ticket | `sendStatus(404)` text | `Results.NotFound()` empty body (*verify*) |
| CORS | `cors()` any origin | `AllowAnyOrigin` |
| Security headers | `helmet()` | none |

The twin has the better SLA rule and the TypeScript app has the better validation. Porting each strength to the other side is a good pair of exercises.

## 10. Debugging Scenarios

1. **"Creating a ticket returns 500."** Hypothesis: validation failure, not a crash. Look at the response body for `ZodError`, and check the `subject` length (at least 5) and email format. Fix the client input, then fix the server (E7).
2. **"The breach list is always empty."** All API-created tickets are due 60 minutes out and the seed tickets 45 or 120 minutes after boot, so a freshly started server has no breaches for 45 minutes. Also check `status`: `PENDING` never breaches. Test with an injected clock (E1) instead of waiting.
3. **"New tickets never show in the UI."** The UI does not call the API (App.tsx:1-5). This is not a cache problem.
4. **"Two tickets have the same ID."** Someone added deletion without changing `tickets.length + 1` (E6).
5. **"A customer saw an agent's note."** First find the read path that was added, because there is none in this commit. Check whether it filters `internal`, and whether the note was created without the `internal` field (it defaults to public).
6. **"Data disappeared."** The server restarted. All state is in memory (lines 12-16).
7. **"`npm run seed` succeeded but nothing changed."** seed.ts writes nothing (F8).

## 11. Contribution Practice

Good first tickets: constrain priority (E5), add a JSON error handler (E7), add `GET /api/tickets/:id`, fix the seed script.

Mid-level tickets: customer-safe comment views (E8), the transition table (E9), the event timeline (E10), priority SLAs (E2), and moving to Prisma with `async` handlers wrapped for Express 4.

Senior projects: a business-hours SLA calendar with pause states, inbound email threading with Message-ID idempotency, and queue routing by skill and load.

## 12. Interview Prep From This App

- **System design:** "Design Zendesk-lite." Cover state transitions, the public/internal boundary as types, SLA jobs that are idempotent, search, and an audit trail.
- **Code review:** given line 29, explain why `internal` defaulting to `false` is risky, and why `authorId` must not come from the body.
- **Debugging:** "Why does invalid input give a 500?" Walk through `.parse` throwing, Express 4's synchronous catch, and the final handler.
- **Trade-off:** pull-based breach query versus a scheduled job. What changes when there are 10 million tickets?

## 13. Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| SLA ignores priority and business hours | index.ts:23 | False or missed breaches | High (read + run) | `slaMinutes` + calendar service |
| Client errors reported as 500 | index.ts:22, probe | Bad client UX, noisy alerts | High (run) | Error middleware |
| No auth / spoofable author | index.ts:29 | Forged internal notes | High (read) | Session auth |
| Future comment read path leaks notes | schema.prisma:45, index.ts:29 | Data leak | Medium (design risk; no read route yet) | Customer-safe DTOs |
| No inbound email idempotency | no inbound email code at all | Duplicate comments once added | Medium | Message-ID table |
| State lost on restart | index.ts:12-16 | Demo only | High | Prisma persistence |

## Verification Notes

Refined on 2026-10-06 against the committed code.

What was run:

- `server/src/index.ts` was copied to a scratch folder with its four imports rewritten to point at already-installed copies of Express 4.22, zod 3.25, and cors 2.8. helmet is not installed on the verification machine, so it was replaced by a pass-through stub, meaning header behaviour was **not** verified. The copy was run with `node --experimental-strip-types` (Node 22.16) and probed with `fetch`. Every status code and body quoted in sections 3, 4.2, and 8 comes from that run.
- The E1-E3 reference solutions were run with `node --test` (5 tests, all passing).

What was not run: `npm install`, `tsc`, Prisma, Vite, the React client, and anything in the .NET twin. Monorepo commands are inferred from `package.json`.
