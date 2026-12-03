import { describe, it, expect } from "vitest";
import { analyzeSnapshot } from "../snapshot.js";
import { analyzeStatic } from "../staticReview.js";

const input = {
  version: 1,
  revision: "a".repeat(40),
  path: "src/example.ts",
  text: "// note\r\nconst slots = [1,,2];\r\n",
};
describe("snapshot analysis", () => {
  it("uses the same rule, evidence, and coordinates as the CLI engine", async () => {
    const result = await analyzeSnapshot(input);
    const normal = await analyzeStatic(
      [
        {
          newPath: input.path,
          oldPath: input.path,
          diff: "@@ -0,0 +1,2 @@\n+// note\n+const slots = [1,,2];",
          newFile: true,
          deletedFile: false,
        },
      ],
      async () => input.text,
      input.revision,
    );
    expect(normal.findings[0].id).toBeTruthy();
    expect(result.status).toBe("complete");
    expect(result.findings).toEqual([
      {
        path: input.path,
        line: 2,
        endLine: 2,
        rule: normal.findings[0].rule,
        evidence: "const slots = [1,,2];",
        explanation: normal.findings[0].comment,
        severity: "warning",
      },
    ]);
  });
  it("preserves the previously approved snapshot rule profile", async () => {
    expect(
      await analyzeSnapshot({ ...input, text: "const a = (~mask) ?? fallback;" }),
    ).toMatchObject({
      status: "complete",
      findings: [],
    });
  });
  it.each([
    { path: "../a.ts" },
    { revision: "HEAD" },
    { text: "é".repeat(17000) },
    { text: "a\0b" },
    { extra: true },
  ])("rejects a malformed input", async (change) => {
    await expect(analyzeSnapshot({ ...input, ...change })).rejects.toThrow("Invalid snapshot");
  });
  it.each([
    ["broken.ts", "let =", "partial"],
    ["plain.md", "hello", "unsupported"],
    ["normal.ts", "const valid = 1;", "complete"],
  ])("reports coverage for %s", async (path, text, status) => {
    expect(await analyzeSnapshot({ ...input, path, text })).toMatchObject({ status, findings: [] });
  });
  it("marks capped diagnostics as partial", async () => {
    const text = Array.from({ length: 17 }, (_, i) => "const a" + i + " = [1,,2];").join("\n");
    const result = await analyzeSnapshot({ ...input, text });
    expect(result.status).toBe("partial");
    expect(result.findings).toHaveLength(16);
  });
});
