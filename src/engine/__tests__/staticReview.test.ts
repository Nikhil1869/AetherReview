import { describe, expect, it, vi } from "vitest";
import { analyzeStatic } from "../staticReview.js";
import { renderRdjson } from "../report.js";
import { Linter } from "eslint";

function reviewSource(source: string, name = "sample.ts", body = source) {
  const lines = source.split("\n");
  const file = {
    newPath: name,
    oldPath: name,
    newFile: true,
    deletedFile: false,
    diff: "@@ -0,0 +1," + lines.length + " @@\n" + lines.map((l) => "+" + l).join("\n"),
  };
  return analyzeStatic([file], async () => body, "reviewed-revision");
}

describe("isolated TypeScript parser", () => {
  it.each([
    ["try { return 1; } finally { release(); }", true],
    ["try { throw 1; } catch { recover(); }", false],
    ["try { work(); } finally { return 2; }", true],
    ["do { return read(); } while (retry);", true],
    ["do { if (retry) break; return 3; } while (retry);", false],
    ["try { return mayThrow(); } catch { recover(); }", false],
    ["do { if (retry) continue; throw Error(); } while (retry);", false],
  ] as const)("tracks normal completion through %s", async (statement, dead) => {
    const r = await reviewSource("function readValue() {\n" + statement + "\nrecord();\n}");
    expect(
      r.findings.filter((f) => f.rule === "unreachable-statement").map((f) => [f.line, f.evidence]),
    ).toEqual(dead ? [[3, "record();"]] : []);
  });
  it.each([
    [
      "async-promise-executor",
      "no-async-promise-executor",
      "const work = new Promise(\n async resolve => resolve(1));",
      2,
    ],
    [
      "rounded-integer-literal",
      "no-loss-of-precision",
      "const customerId =\n 18_014_398_509_481_985;",
      2,
    ],
    ["invalid-typeof-comparison", "valid-typeof", "if (typeof widget ===\n undefined) abort();", 2],
    [
      "fresh-literal-comparison",
      "no-constant-binary-expression",
      "const same = (([])) !== cache;",
      1,
    ],
    [
      "constant-binary-expression",
      "no-constant-binary-expression",
      "const result = (~flags) ?? defaults;",
      1,
    ],
    [
      "finally-transfer",
      "no-unsafe-finally",
      "function release() { try { work(); } finally {\nreturn fallback;\n} }",
      2,
    ],
    [
      "single-iteration-loop",
      "no-unreachable-loop",
      "while (ready()) { if (error) throw problem; else break; }",
      1,
    ],
    [
      "switch-fallthrough",
      "no-fallthrough",
      "switch (state) { case 1: notify();\ncase 2: close(); }",
      2,
    ],
    ["duplicate-object-key", "no-dupe-keys", 'const settings = { 16: 1,\n ["16"]: 2 };', 2],
    ["invalid-typeof-comparison", "valid-typeof", 'if (typeof input ===\n "integer") handle();', 2],
    ["nan-comparison", "use-isnan", "function valid(n) {\n return n !== Number.NaN;\n}", 2],
    [
      "duplicate-parameter",
      "no-dupe-args",
      "function choose(left,\n right, right) { return right; }",
      2,
    ],
    [
      "unreachable-statement",
      "no-unreachable",
      "function pick(x) {\n if (x) return 1; else throw Error();\n log(x);\n}",
      3,
    ],
  ] as const)(
    "agrees with the independent %s oracle on the changed source line",
    async (rule, oracleRule, code, line) => {
      const oracle = new Linter().verify(code, {
        languageOptions: { sourceType: "script" },
        rules: { [oracleRule]: "error" },
      });
      // ESLint anchors no-dupe-args on the function; our inline diagnostic
      // points at the repeated parameter itself.
      expect(oracle.map((d) => [d.ruleId, d.line])).toEqual([
        [oracleRule, rule === "duplicate-parameter" ? 1 : line],
      ]);
      const findings = (await reviewSource(code, "sample.js")).findings;
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        rule,
        line,
        endLine: line,
        evidence: code.split("\n")[line - 1],
        verification: "rule-verified",
      });
    },
  );
  it.each([
    "let v; (v &&= use()) ?? fallback;",
    "let v; (v ||= use()) ?? fallback;",
    "let v; (v ??= use()) ?? fallback;",
    "function f() {try {work()} finally { const g = () => { return 2; }; }}",
    "function f() {try {work()} finally { local: { break local; } }}",
    "outer: while(x) { for (;;) { if (ok) continue outer; break; } break; }",
    "do { if (flag) break; } while(false);",
    "switch(x){case 1: report(); /* fall through */ case 2: break;}",
    "switch(x){case 1: if (flag) break; case 2: break;}",
  ])("avoids unsupported flow claims in %s", async (code) => {
    expect((await reviewSource(code)).findings).toEqual([]);
  });
  it("preserves exactly representable integers, ordinary decimals, BigInts and shadowed undefined", async () => {
    const code = `function matches(undefined: string, value: unknown) {
      return typeof value === undefined;
    }
    const values = [0.1, 18_014_398_509_481_984, 9007199254740993n, 4.5e20, 7.8e27, 1000000000000000128];`;
    expect((await reviewSource(code)).findings).toEqual([]);
  });
  it("preserves valid typeof results and prototype, accessor and dynamic property cases", async () => {
    const code = `
      const o = {__proto__: null, ["__proto__"]: 42, get key() { return 1; },
        set key(value: number) {}, [variable]: 1, other: 2};
      const good = typeof example === "bigint";
      const coercion = (([])) == false;
      const reference = (example) === cached;
      const runtime = typeof example === expectedType;
    `;
    expect((await reviewSource(code)).findings).toEqual([]);
  });
  it("respects local bindings, signatures, hoisting and paths that can continue", async () => {
    const code = [
      "function f(Promise: any, Number: any, NaN: any, x: number) {",
      "  new Promise(async () => {}); if (x === Number.NaN || x > NaN) return;",
      "  if (x) return; else { log(x); } log(x);",
      "  stop: { break stop; } log(x);",
      "  return; function hoisted() {} var declared;",
      "}",
      "type Callback = (a: number, a: string) => void;",
      "const isMissing = (x: number) => Number.isNaN(x);",
    ].join("\n");
    expect((await reviewSource(code)).findings).toEqual([]);
  });
  it("anchors on a changed operand in CRLF source and excludes an unchanged diagnostic", async () => {
    const body = "const bad = n ===\r\n  Number.NaN;\r\nnew Promise(async () => {});";
    const file = {
      oldPath: "sample.ts",
      newPath: "sample.ts",
      newFile: false,
      deletedFile: false,
      diff: "@@ -1,3 +1,3 @@\n const bad = n ===\n-  previous;\n+  Number.NaN;\n new Promise(async () => {});",
    };
    const result = await analyzeStatic([file], async () => body, "pinned");
    expect(result.findings.map((f) => [f.rule, f.line, f.evidence])).toEqual([
      ["nan-comparison", 2, "  Number.NaN;"],
    ]);
  });
  it("records rule evidence at the added line and exports linewise diagnostics", async () => {
    const r = await reviewSource("const a: string[] = [];\nif (a === []) process.exit(1);");
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({
      line: 2,
      revision: "reviewed-revision",
      verification: "rule-verified",
      rule: "fresh-literal-comparison",
    });
    const exported = renderRdjson({
      status: "completed",
      headSha: "reviewed-revision",
      result: { summary: "", findings: r.findings },
      omittedFiles: 0,
    });
    expect(exported.diagnostics[0].location.range.start.line).toBe(2);
  });
  it("reports an initializer hole at the comma and skips trailing commas and destructuring", async () => {
    const holes = await reviewSource(
      "const values = [1,\n /* gap */ , , 3];\nconst [, value] = values;\nconst dense = [1, 2,];",
    );
    expect(holes.findings).toHaveLength(1);
    expect(holes.findings[0]).toMatchObject({
      rule: "sparse-array-initializer",
      line: 2,
      endLine: 2,
      evidence: " /* gap */ , , 3];",
    });
  });
  it("distinguishes equal case labels from different primitive types", async () => {
    const r = await reviewSource(
      'switch (x) {\ncase 1: break;\ncase "1": break;\ncase 1: break;\n}',
    );
    expect(r.findings.map((f) => f.line)).toEqual([4]);
  });
  it("skips changed snapshots, unsupported files and comments containing code", async () => {
    expect((await reviewSource("if (x === []) f();", "sample.ts", "bar();")).analyzed).toBe(0);
    expect((await reviewSource("if (x === []) f();", "sample.py")).analyzed).toBe(0);
    expect((await reviewSource("// if (x === []) f();")).findings).toEqual([]);
  });
  it("does not read arbitrary paths or execute source", async () => {
    const read = vi.fn(async () => "");
    await analyzeStatic(
      [
        {
          oldPath: "../elsewhere.ts",
          newPath: "../elsewhere.ts",
          newFile: false,
          deletedFile: false,
          diff: "",
        },
      ],
      read,
      "sha",
    );
    expect(read).not.toHaveBeenCalled();
    await reviewSource('throw new Error("should never execute");', "sample.js");
  });
});
