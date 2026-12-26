import { execSync } from "node:child_process";

export default async function globalSetup() {
  execSync("npx tsx scripts/seed-dev.ts", { stdio: "inherit" });
}
