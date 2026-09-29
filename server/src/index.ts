import cors from "cors";
import express from "express";
import helmet from "helmet";
import { z } from "zod";

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json());

type Ticket = { id: string; requesterEmail: string; subject: string; status: "OPEN" | "PENDING" | "RESOLVED" | "CLOSED"; priority: string; assigneeId?: string; firstReplyDue: string };
const tickets: Ticket[] = [
  { id: "tic-1", requesterEmail: "customer@example.com", subject: "Cannot access invoice", status: "OPEN", priority: "HIGH", assigneeId: "agent-1", firstReplyDue: new Date(Date.now() + 45 * 60_000).toISOString() },
  { id: "tic-2", requesterEmail: "dev@example.com", subject: "Webhook is failing", status: "PENDING", priority: "NORMAL", firstReplyDue: new Date(Date.now() + 2 * 60 * 60_000).toISOString() }
];
const comments: unknown[] = [];

app.get("/health", (_req, res) => res.json({ ok: true, service: "helpdesk-ticketing" }));
app.get("/api/tickets", (_req, res) => res.json(tickets));

app.post("/api/tickets", (req, res) => {
  const input = z.object({ requesterEmail: z.string().email(), subject: z.string().min(5), priority: z.string().default("NORMAL") }).parse(req.body);
  const ticket: Ticket = { id: `tic-${tickets.length + 1}`, status: "OPEN", assigneeId: undefined, firstReplyDue: new Date(Date.now() + 60 * 60_000).toISOString(), ...input };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

app.post("/api/tickets/:ticketId/comments", (req, res) => {
  const input = z.object({ authorId: z.string(), body: z.string().min(1), internal: z.boolean().default(false) }).parse(req.body);
  const ticket = tickets.find((item) => item.id === req.params.ticketId);
  if (!ticket) return res.sendStatus(404);
  const comment = { id: `com-${comments.length + 1}`, ticketId: ticket.id, ...input, createdAt: new Date().toISOString() };
  comments.push(comment);
  res.status(201).json(comment);
});

app.patch("/api/tickets/:ticketId/status", (req, res) => {
  const input = z.object({ status: z.enum(["OPEN", "PENDING", "RESOLVED", "CLOSED"]) }).parse(req.body);
  const ticket = tickets.find((item) => item.id === req.params.ticketId);
  if (!ticket) return res.sendStatus(404);
  ticket.status = input.status;
  res.json(ticket);
});

app.get("/api/sla/breaches", (_req, res) => {
  res.json(tickets.filter((ticket) => ticket.status === "OPEN" && new Date(ticket.firstReplyDue) < new Date()));
});

app.listen(process.env.PORT ?? 4032, () => console.log("Helpdesk Ticketing API listening"));
