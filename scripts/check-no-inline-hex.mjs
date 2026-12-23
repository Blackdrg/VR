import fs from "node:fs";
import path from "node:path";

const TARGET_DIR = path.resolve("app/components/ui");
const HEX_RE = /#[0-9a-fA-F]{3,8}\b/;

let violations = 0;
for (const file of fs.readdirSync(TARGET_DIR)) {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
  const lines = fs.readFileSync(path.join(TARGET_DIR, file), "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (HEX_RE.test(line)) {
      console.error(`${file}:${idx + 1}: hard-coded hex found: ${line.trim()}`);
      violations++;
    }
  });
}

if (violations > 0) {
  process.exit(1);
}
console.log("No hard-coded hex values in app/components/ui/");
