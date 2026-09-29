const tickets = [
  { subject: "Cannot access invoice", priority: "High", status: "Open", sla: "45m" },
  { subject: "Webhook is failing", priority: "Normal", status: "Pending", sla: "2h" },
  { subject: "Need tax receipt", priority: "Low", status: "Resolved", sla: "Met" }
];

export default function App() {
  return (
    <main>
      <header>
        <h1>Helpdesk Queue</h1>
        <p>Public replies, internal notes, SLA timers, canned responses.</p>
      </header>
      <section>
        {tickets.map((ticket) => (
          <article key={ticket.subject}>
            <div>
              <strong>{ticket.subject}</strong>
              <span>{ticket.priority} · {ticket.status}</span>
            </div>
            <em>{ticket.sla}</em>
          </article>
        ))}
      </section>
    </main>
  );
}
