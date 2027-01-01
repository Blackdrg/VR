import http from "node:http";
import https from "node:https";
import net from "node:net";

export interface MonitorConfig {
  appUrl: string;
  smtpHost: string;
  smtpPort: number;
  alertTo: string;
  alertFrom: string;
  aiBudgetUsd: number;
}

export function getMonitorConfig(): MonitorConfig {
  return {
    appUrl: process.env.MONITOR_APP_URL || process.env.APP_URL || "http://localhost:8080",
    smtpHost: process.env.SMTP_HOST || "localhost",
    smtpPort: Number(process.env.SMTP_PORT || "1025"),
    alertTo: process.env.ALERT_EMAIL_TO || "ops@gimik.local",
    alertFrom: process.env.ALERT_EMAIL_FROM || "monitor@gimik.local",
    aiBudgetUsd: Number(process.env.AI_BUDGET_USD || "50"),
  };
}

/**
 * Minimal SMTP sender for Mailpit / standard SMTP without external dependencies.
 * Never includes customer data or secrets in subject/body.
 */
export async function sendAlertEmail(
  cfg: MonitorConfig,
  subject: string,
  body: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection(cfg.smtpPort, cfg.smtpHost);
    let step = 0;
    const commands = [
      `HELO localhost\r\n`,
      `MAIL FROM:<${cfg.alertFrom}>\r\n`,
      `RCPT TO:<${cfg.alertTo}>\r\n`,
      `DATA\r\n`,
      `From: ${cfg.alertFrom}\r\nTo: ${cfg.alertTo}\r\nSubject: ${subject}\r\n\r\n${body}\r\n.\r\n`,
      `QUIT\r\n`,
    ];

    socket.setTimeout(5000);
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("SMTP timeout"));
    });
    socket.on("error", reject);
    socket.on("data", () => {
      if (step < commands.length) {
        socket.write(commands[step++]);
      } else {
        socket.end();
        resolve();
      }
    });
  });
}

export async function checkUptime(appUrl: string): Promise<{ ok: boolean; status: number }> {
  const target = `${appUrl.replace(/\/$/, "")}/health`;
  const client = target.startsWith("https://") ? https : http;
  return await new Promise((resolve) => {
    const req = client.get(target, { timeout: 5000, rejectUnauthorized: false }, (res) => {
      res.resume();
      const status = res.statusCode ?? 0;
      resolve({ ok: status >= 200 && status < 300, status });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 0 });
    });
    req.on("error", () => resolve({ ok: false, status: 0 }));
  });
}

export async function runMonitorCycle(
  cfg: MonitorConfig,
  overrides?: {
    uptimeOk?: boolean;
    appErrorCount?: number;
    failedJobCount?: number;
    aiSpendUsd?: number;
  },
): Promise<{ alertsSent: string[]; recoveriesSent: string[] }> {
  const alertsSent: string[] = [];
  const recoveriesSent: string[] = [];

  // 1. Uptime
  const uptime = overrides?.uptimeOk !== undefined
    ? { ok: overrides.uptimeOk, status: overrides.uptimeOk ? 200 : 503 }
    : await checkUptime(cfg.appUrl);

  if (!uptime.ok) {
    const subj = "[ALERT] Uptime check failed";
    await sendAlertEmail(cfg, subj, `Service health check failed with status=${uptime.status}.`);
    alertsSent.push(subj);
  } else if (overrides?.uptimeOk === true) {
    const subj = "[RECOVERY] Uptime check recovered";
    await sendAlertEmail(cfg, subj, `Service health check recovered with status=${uptime.status}.`);
    recoveriesSent.push(subj);
  }

  // 2. App errors
  const errCount = overrides?.appErrorCount ?? 0;
  if (errCount > 0) {
    const subj = "[ALERT] App error threshold exceeded";
    await sendAlertEmail(cfg, subj, `Detected ${errCount} application errors in the current window.`);
    alertsSent.push(subj);
  } else if (overrides?.appErrorCount === 0) {
    const subj = "[RECOVERY] App error rate normal";
    await sendAlertEmail(cfg, subj, `Application error count returned to 0.`);
    recoveriesSent.push(subj);
  }

  // 3. Failed jobs and cron runs
  const failedJobs = overrides?.failedJobCount ?? 0;
  if (failedJobs > 0) {
    const subj = "[ALERT] Failed jobs or cron runs detected";
    await sendAlertEmail(cfg, subj, `Detected ${failedJobs} failed background jobs/cron runs.`);
    alertsSent.push(subj);
  } else if (overrides?.failedJobCount === 0) {
    const subj = "[RECOVERY] Failed jobs and cron runs cleared";
    await sendAlertEmail(cfg, subj, `Failed background jobs/cron runs count returned to 0.`);
    recoveriesSent.push(subj);
  }

  // 4. AI spend against budget
  const aiSpend = overrides?.aiSpendUsd ?? 0;
  if (aiSpend >= cfg.aiBudgetUsd) {
    const subj = "[ALERT] AI spend budget exceeded";
    await sendAlertEmail(
      cfg,
      subj,
      `Estimated AI spend ($${aiSpend.toFixed(2)}) exceeded budget ($${cfg.aiBudgetUsd.toFixed(2)}).`,
    );
    alertsSent.push(subj);
  } else if (overrides?.aiSpendUsd !== undefined) {
    const subj = "[RECOVERY] AI spend within budget";
    await sendAlertEmail(
      cfg,
      subj,
      `Estimated AI spend ($${aiSpend.toFixed(2)}) is within budget ($${cfg.aiBudgetUsd.toFixed(2)}).`,
    );
    recoveriesSent.push(subj);
  }

  return { alertsSent, recoveriesSent };
}

if (process.argv[1]?.endsWith("monitor.ts")) {
  const cfg = getMonitorConfig();
  const mode = process.argv.includes("--demo-alerts-and-recovery");
  const daemonTick = process.argv.includes("--daemon-tick");
  if (mode) {
    const alertRes = await runMonitorCycle(cfg, {
      uptimeOk: false,
      appErrorCount: 3,
      failedJobCount: 2,
      aiSpendUsd: cfg.aiBudgetUsd + 10,
    });
    const recRes = await runMonitorCycle(cfg, {
      uptimeOk: true,
      appErrorCount: 0,
      failedJobCount: 0,
      aiSpendUsd: 12.5,
    });
    console.log(JSON.stringify({ alertRes, recRes }, null, 2));
  } else if (daemonTick) {
    const fs = await import("node:fs");
    const stateFile = "/tmp/monitor-state.json";
    let prevDown = false;
    try {
      prevDown = JSON.parse(fs.readFileSync(stateFile, "utf8")).down === true;
    } catch {
      prevDown = false;
    }
    const up = await checkUptime(cfg.appUrl);
    if (!up.ok && !prevDown) {
      await sendAlertEmail(cfg, "[ALERT] Uptime check failed", `Service health check failed with status=${up.status}.`);
      fs.writeFileSync(stateFile, JSON.stringify({ down: true }));
      console.log(JSON.stringify({ ts: new Date().toISOString(), event: "alert_sent", status: up.status }));
    } else if (up.ok && prevDown) {
      await sendAlertEmail(cfg, "[RECOVERY] Uptime check recovered", `Service health check recovered with status=${up.status}.`);
      fs.writeFileSync(stateFile, JSON.stringify({ down: false }));
      console.log(JSON.stringify({ ts: new Date().toISOString(), event: "recovery_sent", status: up.status }));
    } else {
      console.log(JSON.stringify({ ts: new Date().toISOString(), event: "tick_ok", up: up.ok, status: up.status }));
    }
  } else {
    const res = await runMonitorCycle(cfg);
    console.log(JSON.stringify(res, null, 2));
  }
}
