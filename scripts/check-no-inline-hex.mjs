import fs from "node:fs";
import path from "node:path";

const ROOTS = [path.resolve("app/routes"), path.resolve("app/components")];
const HEX_RE = /#[0-9a-fA-F]{3,8}\b/;

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      files.push(...walk(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

let violations = 0;
for (const root of ROOTS) {
  if (!fs.existsSync(root)) continue;
  for (const file of walk(root)) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (HEX_RE.test(line)) {
        violations++;
      }
    });
  }
}

console.log(`Total hard-coded hex violations in app/routes & app/components: ${violations}`);
if (violations > 0) {
  process.exit(1);
}
