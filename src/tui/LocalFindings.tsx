import React, { useState } from "react";
import { Box, Text, render, useInput, useApp, useStdout } from "ink";
import { stripVTControlCharacters } from "node:util";
import type { ReviewOutcome } from "../engine/pipeline.js";
import { ACCENT, DIM } from "./theme.js";
type Outcome = Extract<ReviewOutcome, { result: unknown }>;
export function LocalFindings({ outcome }: { outcome: Outcome }) {
  const { exit } = useApp(),
    { stdout } = useStdout();
  const [index, setIndex] = useState(0),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(false);
  const findings = outcome.result.findings
    .filter((f) =>
      (f.file + " " + f.title + " " + (f.rule ?? "")).toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const pos = Math.min(index, Math.max(0, findings.length - 1)),
    selected = findings[pos];
  useInput((s, k) => {
    if (search) {
      if (k.escape || k.return) setSearch(false);
      else if (k.backspace || k.delete) setQuery((q) => q.slice(0, -1));
      else if (!k.ctrl && !k.meta) setQuery((q) => (q + stripVTControlCharacters(s)).slice(0, 80));
      setIndex(0);
      return;
    }
    if (k.escape || s === "q") exit();
    else if (s === "/") setSearch(true);
    else if (s === "j" || k.downArrow) setIndex(Math.min(pos + 1, findings.length - 1));
    else if (s === "k" || k.upArrow) setIndex(Math.max(0, pos - 1));
  });
  const rows = Math.max(1, Math.min(10, (stdout.rows || 24) - 12));
  const first = Math.max(0, pos - rows + 1);
  return (
    <Box flexDirection="column">
      <Text bold>
        {outcome.status} · {stripVTControlCharacters(outcome.headSha)} · {findings.length} findings
      </Text>
      <Text>{stripVTControlCharacters(outcome.result.summary)}</Text>
      {outcome.coverage && (
        <Text>
          selected {outcome.coverage.selected} · {outcome.coverage.analysis} · Forge{" "}
          {outcome.coverage.forgeContext?.status ?? "off"} · deterministic gate{" "}
          {outcome.coverage.deterministicGate ? "eligible" : "ineligible"}
        </Text>
      )}
      {findings.slice(first, first + rows).map((f, i) => (
        <Text key={first + i} color={first + i === pos ? ACCENT : DIM}>
          {first + i === pos ? "> " : "  "}
          {stripVTControlCharacters(f.file)}:{f.line} · {f.severity} ·{" "}
          {stripVTControlCharacters(f.rule ?? f.category)}
        </Text>
      ))}
      {selected && (
        <Box flexDirection="column">
          <Text bold>{stripVTControlCharacters(selected.title)}</Text>
          <Text>{stripVTControlCharacters(selected.evidence ?? "")}</Text>
          <Text>{stripVTControlCharacters(selected.comment)}</Text>
          {selected.suggestion && <Text>{stripVTControlCharacters(selected.suggestion)}</Text>}
        </Box>
      )}
      <Text>
        {search ? "search: " + query : "↑/↓ navigate · / search file or rule · q close"}
        {!search && query ? " · " + query : ""}
      </Text>
    </Box>
  );
}
export async function browseFindings(outcome: Outcome) {
  const app = render(<LocalFindings outcome={outcome} />);
  try {
    await app.waitUntilExit();
  } finally {
    app.unmount();
  }
}
