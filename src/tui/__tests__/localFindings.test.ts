import React from "react";
import { render } from "ink-testing-library";
import { it, expect, vi } from "vitest";
import { LocalFindings } from "../LocalFindings.js";
import type { Finding } from "../../engine/types.js";
it("navigates, searches and retains the incomplete verdict in the findings browser", async () => {
  const finding = (file: string, title: string): Finding => ({
    file,
    title,
    line: 2,
    severity: "warning",
    confidence: 1,
    category: "bug",
    rule: "nan-comparison",
    comment: "Inspect the comparison.",
    evidence: "v === NaN",
    suggestion: "Use Number.isNaN.",
  });
  const app = render(
    React.createElement(LocalFindings, {
      outcome: {
        status: "partial",
        incompleteStage: "model",
        headSha: "index",
        omittedFiles: 0,
        result: {
          summary: "Model review inconclusive.",
          findings: [finding("a.ts", "First diagnostic"), finding("b.js", "Second diagnostic")],
        },
      },
    }),
  );
  try {
    await vi.waitFor(() => expect(app.lastFrame()).toContain("First diagnostic"));
    app.stdin.write("j");
    await vi.waitFor(() => expect(app.lastFrame()).toContain("Second diagnostic"));
    app.stdin.write("/");
    await vi.waitFor(() => expect(app.lastFrame()).toContain("search:"));
    app.stdin.write("a.ts");
    await vi.waitFor(() => expect(app.lastFrame()).toContain("First diagnostic"));
    expect(app.lastFrame()).not.toContain("b.js");
    expect(app.lastFrame()).toContain("Model review inconclusive.");
    expect(app.lastFrame()).toContain("Use Number.isNaN.");
  } finally {
    app.unmount();
  }
});
