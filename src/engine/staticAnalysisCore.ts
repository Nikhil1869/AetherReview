import ts from "typescript";
import { newSideLines } from "./diff.js";
import { safeSourcePath } from "./sourcePath.js";
import { sensitivePath, sensitiveText } from "./sensitiveSource.js";
import { utf8Bytes } from "./utf8Bytes.js";
import { MAX_SOURCE_BYTES } from "./sourceBody.js";
import type { FileDiff, Finding } from "./types.js";
import { checkControlFlow } from "./staticControlFlow.js";
import { checkBehavior } from "./staticRules.js";

function freshLiteral(node: ts.Expression): ts.Expression | undefined {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (
    (ts.isArrayLiteralExpression(node) && !node.elements.length) ||
    (ts.isObjectLiteralExpression(node) && !node.properties.length)
  )
    return node;
}

// TS1121 is also produced for valid legacy octal tokens in non-strict
// JavaScript. Accept only exact, independently decoded data-property names.
// Skip nested strict contexts entirely and never waive a structural error.
function legacyScriptKeys(source: ts.SourceFile, diagnostics: readonly ts.Diagnostic[]) {
  if (
    !/\.c?js$/i.test(source.fileName) ||
    ts.isExternalModule(source) ||
    diagnostics.some((d) => d.code !== 1121 || d.start === undefined || !d.length)
  )
    return false;
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === "use strict") return false;
  }
  const pending = new Map(diagnostics.map((d) => [d.start, d.length]));
  const stack: ts.Node[] = [source];
  while (stack.length && pending.size) {
    const node = stack.pop()!;
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) continue;
    if (ts.isPropertyAssignment(node) && ts.isNumericLiteral(node.name)) {
      const key = node.name;
      const start = key.getStart(source);
      const length = key.end - start;
      if (length === pending.get(start) && length <= 18) {
        const raw = key.getText(source);
        if (/^0[0-7]+$/.test(raw) && String(Number.parseInt(raw, 8)) === key.text)
          pending.delete(start);
      }
    }
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return pending.size === 0;
}

/** Parser-only adapter. The compiler receives in-memory source and never loads a project. */
export async function analyzeStaticSource(
  files: FileDiff[],
  read: (path: string) => Promise<string | null>,
  revision: string,
  signal?: AbortSignal,
  profile: "review" | "snapshot" = "review",
) {
  const findings: Finding[] = [];
  const analyzedPaths: string[] = [];
  let attempted = 0;
  for (const file of files) {
    signal?.throwIfAborted();
    const path = file.newPath;
    if (
      !/\.[cm]?[jt]sx?$/i.test(path) ||
      file.deletedFile ||
      !safeSourcePath(path) ||
      sensitivePath(path) ||
      sensitivePath(file.oldPath) ||
      sensitiveText(file.diff) ||
      attempted >= 32
    )
      continue;
    attempted++;
    let text: string | null;
    try {
      text = await read(path);
    } catch {
      signal?.throwIfAborted();
      continue;
    }
    signal?.throwIfAborted();
    if (text === null || utf8Bytes(text) > MAX_SOURCE_BYTES || sensitiveText(text)) continue;
    const lines = text.split(/\r?\n/);
    const additions = new Map(
      [...newSideLines(file.diff)].filter((l) => l.added).map((l) => [l.line, l.text]),
    );
    if ([...additions].some(([line, value]) => lines[line - 1] !== value)) continue;
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const program = ts.createProgram(
      [path],
      {
        allowJs: true,
        noLib: true,
        noResolve: true,
        types: [],
        target: ts.ScriptTarget.Latest,
        jsx: ts.JsxEmit.Preserve,
      },
      {
        getSourceFile: (name) => (name === path ? source : undefined),
        getDefaultLibFileName: () => "",
        writeFile: () => {},
        getCurrentDirectory: () => "",
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: (name) => name === path,
        readFile: (name) => (name === path ? text : undefined),
      },
    );
    // A recovered AST may contain synthetic nodes. Abstain on malformed inputs.
    const diagnostics = program.getSyntacticDiagnostics(source);
    if (diagnostics.length && (profile === "snapshot" || !legacyScriptKeys(source, diagnostics)))
      continue;
    const emit = (node: ts.Node, rule: string, title: string, comment: string) => {
      const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const end =
        source.getLineAndCharacterOfPosition(Math.max(node.getStart(source), node.end - 1)).line +
        1;
      if (!additions.has(start)) return;
      const finding: Finding = {
        file: path,
        line: start,
        endLine: end,
        category: "bug",
        severity: "warning",
        confidence: 1,
        title,
        comment,
        evidence: lines[start - 1],
        tool: "aetherreview/typescript",
        rule,
        verification: "rule-verified",
        revision,
      };
      findings.push(finding);
      return true;
    };
    const stack: ts.Node[] = [source];
    while (stack.length) {
      const node = stack.pop()!;
      checkBehavior(node, program, emit, profile);
      if (profile === "review") checkControlFlow(node, emit);
      if (
        ts.isVariableDeclaration(node) &&
        node.initializer &&
        ts.isArrayLiteralExpression(node.initializer) &&
        node.initializer.elements.some(ts.isOmittedExpression)
      ) {
        // Omitted expressions have zero width. Anchor the diagnostic on the
        // following comma, which may be on a different line after trivia.
        const list = node.initializer
          .getChildren(source)
          .find((n) => n.kind === ts.SyntaxKind.SyntaxList);
        const tokens = list?.getChildren(source) ?? [];
        for (let i = 1; i < tokens.length; i++) {
          if (
            ts.isOmittedExpression(tokens[i - 1]) &&
            tokens[i].kind === ts.SyntaxKind.CommaToken &&
            emit(
              tokens[i],
              "sparse-array-initializer",
              "Array initializer contains an empty slot",
              "This comma creates a hole in the array. Array methods such as map skip empty slots. Check whether a missing element is intended.",
            )
          )
            break;
        }
      }
      if (
        ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
      ) {
        const literal = freshLiteral(node.left) ?? freshLiteral(node.right);
        if (literal) {
          const report = (anchor: ts.Node) =>
            emit(
              anchor,
              "fresh-literal-comparison",
              "Comparison with a fresh object or array",
              "Strict equality with a newly allocated empty literal is always false. Strict inequality is always true if both operands finish evaluating.",
            );
          if (!report(literal)) report(node);
        }
      }
      if (ts.isCaseBlock(node)) {
        const seen = new Set<string>();
        for (const clause of node.clauses) {
          if (!ts.isCaseClause(clause)) continue;
          const e = clause.expression;
          const key = ts.isStringLiteral(e)
            ? "s:" + e.text
            : ts.isNumericLiteral(e)
              ? "n:" + Number(e.text)
              : null;
          if (key === null) continue;
          if (seen.has(key))
            emit(
              e,
              "duplicate-case",
              "Duplicate switch case",
              "An earlier case matches the same literal. The switch cannot select this label directly, although execution may fall through to it.",
            );
          seen.add(key);
        }
      }
      ts.forEachChild(node, (child) => {
        stack.push(child);
      });
    }
    analyzedPaths.push(path);
  }
  return { findings, analyzed: analyzedPaths.length, analyzedPaths, total: files.length };
}
