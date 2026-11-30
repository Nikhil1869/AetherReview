import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

export const project = fileURLToPath(new URL("../../", import.meta.url));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort(compare)
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
export const serialize = (value) => JSON.stringify(canonical(value), null, 2) + "\n";
export function fields(row, expected) {
  assert(row && !Array.isArray(row) && typeof row === "object", "Expected an object");
  assert.deepEqual(
    Object.keys(row).sort(),
    expected.slice().sort(),
    "Unexpected or missing fields",
  );
}
export function unique(rows) {
  assert(Array.isArray(rows) && rows.length > 0, "Empty or invalid case list");
  const map = new Map();
  for (const row of rows) {
    assert(
      /^[\w-]{1,80}$/.test(row.id) && typeof row.id === "string" && !map.has(row.id),
      "Invalid or duplicate case ID",
    );
    map.set(row.id, row);
  }
  return map;
}
export async function loadArtifact(path) {
  const bytes = await readFile(path);
  return { value: JSON.parse(bytes), hash: sha(bytes) };
}
export function validateInputs(doc) {
  fields(doc, ["version", "cases"]);
  assert.equal(doc.version, 1);
  for (const c of unique(doc.cases).values()) {
    fields(c, ["id", "files"]);
    assert(Array.isArray(c.files) && c.files.length > 0 && c.files.length <= 100);
    const names = new Set();
    for (const f of c.files) {
      fields(f, ["path", "before", "after"]);
      assert(
        typeof f.path === "string" &&
          f.path.length <= 180 &&
          /\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|rb|c|cpp|h|hpp)$/i.test(f.path),
        "Expected a source path",
      );
      for (const part of f.path.split("/"))
        assert(
          /^[A-Za-z0-9_][\w .-]*$/.test(part) &&
            !/[ .]$/.test(part) &&
            !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
          "Unsafe path",
        );
      const key = f.path.toLowerCase();
      assert(!names.has(key), "Duplicate source path");
      names.add(key);
      for (const text of [f.before, f.after])
        assert(
          text === null ||
            (typeof text === "string" && text.length <= 262144 && !text.includes("\0")),
          "Invalid source snapshot",
        );
    }
    assert(
      c.files.some((f) => f.before !== f.after),
      "Case has no change",
    );
  }
}
export function isolatedEnv(home) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|SystemDrive)$/i.test(k),
    ),
  );
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    AETHERREVIEW_HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_TERMINAL_PROMPT: "0",
    LC_ALL: "C",
    REVIEWER_PASSES: "1",
  };
}
// Construct the source history from plain text. No scripts or config files from cases are installed.
export async function withCase(c, callback) {
  const root = await mkdtemp(join(tmpdir(), "aether-blind-"));
  const repo = join(root, "repo"),
    home = join(root, "settings");
  const env = isolatedEnv(home);
  const git = (...args) =>
    execFileSync("git", ["-c", "core.autocrlf=false", "-c", "gc.auto=0", ...args], {
      cwd: repo,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    await mkdir(repo);
    await mkdir(home);
    git("init", "-q", "--template=");
    for (const stage of ["before", "after"]) {
      for (const f of c.files) {
        const p = join(repo, f.path);
        if (f[stage] === null) await rm(p, { force: true });
        else {
          await mkdir(dirname(p), { recursive: true });
          await writeFile(p, f[stage]);
        }
      }
      git("add", "-A");
      if (stage === "before")
        git(
          "-c",
          "user.name=Evaluator",
          "-c",
          "user.email=fixture@example.invalid",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--allow-empty",
          "-qm",
          "baseline",
        );
    }
    return await callback({ repo, env, git });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}
export function addedLines(git, path) {
  const added = new Set();
  const patch = git(
    "diff",
    "--cached",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--unified=0",
    "--",
    path,
  );
  let next = 0,
    left = 0;
  for (const row of patch.split("\n")) {
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (m) {
      next = Number(m[1]);
      left = Number(m[2] ?? 1);
    } else if (left && row.startsWith("+")) {
      added.add(next++);
      left--;
    }
  }
  return added;
}
