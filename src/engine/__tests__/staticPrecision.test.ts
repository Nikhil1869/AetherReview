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
