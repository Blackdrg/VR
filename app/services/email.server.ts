import net from "node:net";
import { logWarn } from "../utils/logger.server";

export interface SendEmailInput {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  sent: boolean;
  status?: number;
  error?: string;
}

function sendSmtpCommand(
  socket: net.Socket,
  command: string,
  expectedCode: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      const lines = text.trim().split(/\r?\n/);
      const lastLine = lines[lines.length - 1] ?? "";
      if (/^\d{3} /.test(lastLine)) {
        socket.off("data", onData);
        socket.off("error", onErr);
        const code = Number.parseInt(lastLine.slice(0, 3), 10);
        if (code === expectedCode) {
          resolve();
        } else {
          reject(new Error(`SMTP expected ${expectedCode}, got: ${lastLine}`));
        }
      }
    };
    const onErr = (err: Error) => {
      socket.off("data", onData);
      reject(err);
    };
    socket.on("data", onData);
    socket.once("error", onErr);
    if (command) {
      socket.write(`${command}\r\n`);
    }
  });
}

async function sendViaSmtp(input: SendEmailInput): Promise<SendEmailResult> {
  const host = process.env.SMTP_HOST?.trim() || "mailpit";
  const port = Number.parseInt(process.env.SMTP_PORT || "1025", 10);

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(10_000);

    const fail = (err: unknown) => {
      socket.destroy();
      const message = err instanceof Error ? err.message : String(err);
      logWarn("smtp_send_failed", { host, port, error: message });
      resolve({ sent: false, error: message });
    };

    socket.once("timeout", () => fail(new Error("SMTP connection timeout")));
    socket.once("error", fail);

    (async () => {
      try {
        await sendSmtpCommand(socket, "", 220);
        await sendSmtpCommand(socket, "EHLO localhost", 250);
        await sendSmtpCommand(socket, `MAIL FROM:<${input.from}>`, 250);
        for (const recipient of input.to) {
          await sendSmtpCommand(socket, `RCPT TO:<${recipient}>`, 250);
        }
        await sendSmtpCommand(socket, "DATA", 354);

        const boundary = `----=_Part_${Date.now()}`;
        const headers = [
          `From: ${input.from}`,
          `To: ${input.to.join(", ")}`,
          `Subject: ${input.subject}`,
          "MIME-Version: 1.0",
        ];

        let body: string;
        if (input.html) {
          headers.push(
            `Content-Type: multipart/alternative; boundary="${boundary}"`,
          );
          body = [
            `--${boundary}`,
            "Content-Type: text/plain; charset=utf-8",
            "",
            input.text,
            `--${boundary}`,
            "Content-Type: text/html; charset=utf-8",
            "",
            input.html,
            `--${boundary}--`,
          ].join("\r\n");
        } else {
          headers.push("Content-Type: text/plain; charset=utf-8");
          body = input.text;
        }

        const safeBody = body.replace(/^\./gm, "..");
        const message = `${headers.join("\r\n")}\r\n\r\n${safeBody}\r\n.`;
        await sendSmtpCommand(socket, message, 250);
        await sendSmtpCommand(socket, "QUIT", 221);
        socket.end();
        resolve({ sent: true, status: 250 });
      } catch (err) {
        fail(err);
      }
    })();
  });
}

export async function sendEmail(
  input: SendEmailInput,
): Promise<SendEmailResult> {
  const transport = (process.env.EMAIL_TRANSPORT || "resend").toLowerCase();
  if (transport === "smtp") {
    return sendViaSmtp(input);
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return { sent: false, error: "RESEND_API_KEY not configured" };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: input.from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    }),
  });

  return { sent: res.ok, status: res.status };
}
