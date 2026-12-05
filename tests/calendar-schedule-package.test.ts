import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("the standalone schedule and shared dependencies emit code the ordinary Node loader can require", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const temporary = await mkdtemp(join(tmpdir(), "cohost-schedule-package-"));
  try {
    const output = join(temporary, "output");
    const configPath = join(temporary, "tsconfig.json");
    // Match @vercel/node's native TypeScript emit: use the nearest entrypoint
    // config, enable output, and keep one compiler for all traced dependencies.
    await writeFile(
      configPath,
      JSON.stringify({
        extends: join(root, "api/tsconfig.json"),
        compilerOptions: {
          noEmit: false,
          outDir: output,
          rootDir: root,
          incremental: false,
          composite: false,
          noCheck: true,
          rewriteRelativeImportExtensions: true,
        },
        files: [join(root, "api/calendar-sync.ts")],
        include: [],
        exclude: [],
      }),
    );
    execFileSync(
      process.execPath,
      [join(root, "node_modules/typescript/bin/tsc"), "--project", configPath],
      { cwd: root, stdio: "pipe" },
    );
    await writeFile(join(output, "package.json"), '{"type":"commonjs"}');
    await symlink(
      join(root, "node_modules"),
      join(output, "node_modules"),
      "dir",
    );
    const entry = join(output, "api/calendar-sync.js");
    assert.match(await readFile(entry, "utf8"), /require\("pg"\)/);
    const result = execFileSync(
      process.execPath,
      [
        "-e",
        'const loaded = require(process.argv[1]); if (typeof loaded.POST !== "function") process.exit(1); process.stdout.write("loaded");',
        entry,
      ],
      { cwd: output, encoding: "utf8", stdio: "pipe" },
    );
    assert.equal(result, "loaded");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
