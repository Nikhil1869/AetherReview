import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { analyzeStatic } from "../staticReview.js";

type Sample = { id: string; code: string; split: string };
const { cases }: { cases: Sample[] } = JSON.parse(
  readFileSync(new URL("../../../scripts/evaluation/eslint-corpus.json", import.meta.url), "utf8"),
);

async function analyze(samples: Sample[]) {
  const sources = new Map(samples.map((s) => [`nested/${s.id}/index.js`, s.code]));
  const files = Array.from(sources, ([path, code]) => {
    const lines = code.split("\n");
    return {
      newPath: path,
      oldPath: path,
      newFile: true,
      deletedFile: false,
      diff: `@@ -0,0 +1,${lines.length} @@\n` + lines.map((s) => "+" + s).join("\n"),
    };
  });
  const result = await analyzeStatic(files, async (path) => sources.get(path) ?? null, "fixed");
  expect(result.total).toBe(samples.length);
  expect(result.analyzed).toBe(new Set(result.analyzedPaths).size);
  for (const f of result.findings) {
    expect(result.analyzedPaths).toContain(f.file);
    expect(f.evidence).toBe(sources.get(f.file)?.split("\n")[f.line - 1]);
  }
  return files.map(({ newPath }) => ({
    path: newPath,
    complete: result.analyzedPaths.includes(newPath),
    findings: result.findings.filter((f) => f.file === newPath),
  }));
}

// This checks isolation on public inputs without consulting any expected diagnoses.
it.each(["development", "heldOut"])(
  "preserves file coverage and diagnostics across %s permutations",
  async (split) => {
    const inputs = cases.filter((s) => s.split === split).sort((a, b) => a.id.localeCompare(b.id));
    expect(inputs.length).toBeGreaterThan(6);
    const singles = new Map(
      (await Promise.all(inputs.map((s) => analyze([s])))).flat().map((row) => [row.path, row]),
    );
    const regrouped = inputs
      .filter((_, i) => i % 2 === 0)
      .concat(inputs.filter((_, i) => i % 2 === 1));
    for (const rows of [inputs, [...inputs].reverse(), regrouped]) {
      for (let i = 0; i < rows.length; i += 6) {
        const batch = await analyze(rows.slice(i, i + 6));
        for (const row of batch) expect(row).toEqual(singles.get(row.path));
      }
    }
  },
);

it("reports a broken sibling separately and preserves identical sources under different paths", async () => {
  const code = 'if (typeof input === "integer") fail();';
  const [left, bad, right] = await analyze(
    [code, "const broken = ;", code].map((body, i) => ({ id: String(i), code: body, split: "" })),
  );
  expect([left.complete, bad.complete, right.complete]).toEqual([true, false, true]);
  expect(bad.findings).toEqual([]);
  expect(left.findings).toHaveLength(1);
  expect(right.findings).toHaveLength(1);
  expect(left.findings[0].id).not.toBe(right.findings[0].id);
});
