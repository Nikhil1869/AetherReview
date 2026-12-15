import { Linter } from "eslint";
import { expect, it } from "vitest";
import { analyzeStaticSource } from "../staticAnalysisCore.js";

function analyze(code: string, name = "script.js", profile: "review" | "snapshot" = "review") {
  const lines = code.split("\n");
  return analyzeStaticSource(
    [
      {
        newPath: name,
        oldPath: name,
        newFile: true,
        deletedFile: false,
        diff: `@@ -0,0 +1,${lines.length} @@\n` + lines.map((line) => "+" + line).join("\n"),
      },
    ],
    async () => code,
    "fixed",
    undefined,
    profile,
  );
}
async function verify(code: string, oracle: string, rule: string, line: number) {
  const messages = new Linter().verify(code, {
    languageOptions: { sourceType: "script" },
    rules: { [oracle]: "error" },
  });
  expect(messages.map((m) => [m.ruleId, m.line])).toEqual([[oracle, line]]);
  const result = await analyze(code);
  expect(result.analyzed).toBe(1);
  expect(result.findings.filter((f) => f.rule === rule)).toEqual([
    expect.objectContaining({
      line,
      endLine: line,
      evidence: code.split("\n")[line - 1],
      confidence: 1,
      severity: "warning",
      category: "bug",
      verification: "rule-verified",
    }),
  ]);
}

it("decodes script octal property keys without changing the source", async () => {
  const code = 'var config = {nested: {031: true,\n  /* replacement */ "25": false}};';
  await verify(code, "no-dupe-keys", "duplicate-object-key", 2);
  expect((await analyze("const v={0o17:1, 017:2, 021:3};", "data.cjs")).findings).toHaveLength(1);
  const clean = await analyze("const v={017:1, 17:2};");
  expect(clean.analyzed).toBe(1);
  expect(clean.findings).toEqual([]);
  expect((await analyze(code, "legacy.js", "snapshot")).analyzed).toBe(0);
});
it.each([
  ["data.ts", "const v={077:1};"],
  ["data.mjs", "const v={077:1};"],
  ["data.js", "export const v={077:1};"],
  ["data.js", "'other'; 'use strict'; const v={077:1};"],
  ["data.js", "class C {field={077:1}}"],
  ["data.js", "function f(){'use strict';return {077:1}}"],
  ["data.js", "const v={077:1, 8: };"],
  ["data.js", "const v={077:1, 08:2};"],
  ["data.js", "const v={077:1, x:012};"],
])("keeps unsupported or malformed input incomplete in %s / %s", async (name, code) => {
  expect(await analyze(code, name)).toMatchObject({ analyzed: 0, findings: [] });
});
it.each(["1.234567890123456789", "12_345.678_901_234_567_89e-3", ".1234567890123456789"])(
  "proves observable loss of significant digits in %s",
  async (value) => {
    const code = `const options = {rates: [\n  -${value}]};`;
    await verify(code, "no-loss-of-precision", "rounded-integer-literal", 2);
    const ts = await analyze(`const x: number = (\n${value});`, "rates.ts");
    expect(ts.findings.map((f) => [f.line, f.evidence])).toEqual([[2, value + ");"]]);
    expect((await analyze(code, "script.js", "snapshot")).findings).toEqual([]);
  },
);
it("ignores normal binary approximation, redundant zeroes, exact fractions and non-decimal syntax", async () => {
  const r = await analyze(
    "const rates=[.1, 12.345678901234567, 0.10000000000000000, 0.00000095367431640625, 1.0000000000000002220446049250313080847263336181640625, 0xabcd, 1.2e-320];",
  );
  expect(r.analyzed).toBe(1);
  expect(r.findings).toEqual([]);
});
it.each([
  "do { log(); break; } while (retry());",
  "try { log(); throw problem; } catch { recover(); } finally { cleanup(); }",
  "audit(); { /* falls through */ }",
  "{ report('fall through'); }",
])("checks switch boundaries after %s", async (body) => {
  const code = `switch (key) {\ncase 'first': ${body}\n default: finish(); }`;
  await verify(code, "no-fallthrough", "switch-fallthrough", 3);
  const result = await analyze("declare const key: string;\n" + code, "state.ts");
  expect(result.findings.filter((f) => f.rule === "switch-fallthrough").map((f) => f.line)).toEqual(
    [4],
  );
});
it.each([
  "do { if (stop) return; break; } while (again);",
  "do { break outer; } while (retry);",
  "try { throw problem; } catch { break; }",
  "try { throw problem; } catch { recover(); } finally { return; }",
  "{ work(); /* falls through */ }",
  "work(); /* fall through */",
  "{ }",
])("does not assert switch fallthrough across %s", async (body) => {
  const r = await analyze(
    `function f(key: number) {outer: switch(key){case 1: ${body}\ncase 2: return;}}`,
    "x.ts",
  );
  expect(r.analyzed).toBe(1);
  expect(r.findings.filter((f) => f.rule === "switch-fallthrough")).toEqual([]);
});
it("distinguishes an unreachable outer back edge from guaranteed termination", async () => {
  const code = "function read() {\n while (ready) {\n for (;;) { if (done) return; poll(); }\n } }";
  await verify(code, "no-unreachable-loop", "single-iteration-loop", 2);
  const r = await analyze(
    "for (const item of queue as Item[]) {\n while ((true)) { poll(item); } }",
    "queue.ts",
  );
  expect(r.findings.map((f) => [f.rule, f.line])).toEqual([["single-iteration-loop", 1]]);
});
it.each([
  "if (ready) break;",
  "if (retry) continue outer;",
  "try { read(); } finally { if (done) break; }",
  "run();".repeat(100),
])("declines unsupported inner exits and exhausted proof budgets %#", async (body) => {
  const result = await analyze(`outer: while (ready) { for (;;) { ${body} } }`);
  expect(result.analyzed).toBe(1);
  expect(
    result.findings.filter(
      (f) => f.rule === "single-iteration-loop" && f.evidence?.startsWith("outer"),
    ),
  ).toEqual([]);
});
