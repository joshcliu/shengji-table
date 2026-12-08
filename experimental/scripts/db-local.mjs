import fs from "node:fs";
import { spawnSync } from "node:child_process";
const dir = ".sites-runtime";
fs.mkdirSync(dir, { recursive: true });
const marker = dir + "/local-migrations.json";
const done = fs.existsSync(marker)
  ? JSON.parse(fs.readFileSync(marker, "utf8"))
  : [];
for (const f of fs
  .readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  if (done.includes(f)) continue;
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      "./scripts/sites-env.mjs",
      "./node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      "--local",
      "--config",
      "dist/server/wrangler.json",
      "--persist-to",
      ".wrangler/state",
      "--file",
      "drizzle/" + f,
    ],
    { stdio: "inherit" },
  );
  if (r.status !== 0) process.exit(r.status || 1);
  done.push(f);
  fs.writeFileSync(marker, JSON.stringify(done, null, 2));
}
