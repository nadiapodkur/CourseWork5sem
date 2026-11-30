/** Outgoing email abstraction. A real SMTP / provider implementation plugs in here later. */
export interface Mailer {
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}

/** Development mailer: prints messages to the server log instead of sending them. */
export class ConsoleMailer implements Mailer {
  async send({ to, subject, text }: { to: string; subject: string; text: string }) {
    console.log(`\n--- email to ${to} ---\n${subject}\n\n${text}\n---------------------\n`);
  }
}

/** Test mailer: keeps sent messages in memory so tests can read links out of them. */
export class MemoryMailer implements Mailer {
  readonly sent: { to: string; subject: string; text: string }[] = [];
  async send(message: { to: string; subject: string; text: string }) {
    this.sent.push(message);
  }
}
