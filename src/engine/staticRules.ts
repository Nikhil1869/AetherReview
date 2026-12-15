import ts from "typescript";

type Emit = (anchor: ts.Node, rule: string, title: string, comment: string) => boolean | undefined;

function unwrap(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

// With no libraries or module resolution, a resolved symbol is a declaration in
// this snapshot. A with statement can also supply a name at runtime.
function globalName(node: ts.Expression, name: string, program: ts.Program): boolean {
  if (!ts.isIdentifier(node) || node.text !== name) return false;
  for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
    if (ts.isWithStatement(parent)) return false;
  }
  const checker = program.getTypeChecker();
  const symbol = checker.getSymbolAtLocation(node);
  return !symbol || (name === "undefined" && checker.isUndefinedSymbol(symbol));
}

function nanLiteral(expression: ts.Expression, program: ts.Program): ts.Node | undefined {
  let node = unwrap(expression);
  while (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken)
    node = unwrap(node.right);
  if (globalName(node, "NaN", program)) return node;
  if (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "NaN" &&
    globalName(unwrap(node.expression), "Number", program)
  )
    return node.name;
  return undefined;
}

const equality = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);
const typeofValues = new Set([
  "undefined",
  "object",
  "boolean",
  "number",
  "bigint",
  "string",
  "symbol",
  "function",
]);

function objectKey(name: ts.PropertyName): string | undefined {
  const key = ts.isComputedPropertyName(name) ? unwrap(name.expression) : name;
  if (ts.isStringLiteralLike(key)) return key.text;
  if (ts.isNumericLiteral(key)) return String(Number(key.text));
  if (!ts.isComputedPropertyName(name) && ts.isIdentifier(name)) return name.text;
}

const comparisons = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

// Possible completions of one statement. Unknown constructs retain normal flow.
// Jumps have no tracked label, so crossing a loop conservatively allows exit.
const Normal = 1,
  Returned = 2,
  Thrown = 4,
  Jump = 8;
const Unknown = Normal | Returned | Thrown | Jump;
function completions(statement: ts.Statement, depth = 0): number {
  if (depth > 16) return Unknown;
  const child = (s: ts.Statement) => completions(s, depth + 1);
  if (ts.isReturnStatement(statement)) return Returned | (statement.expression ? Thrown : 0);
  if (ts.isThrowStatement(statement)) return Thrown;
  if (ts.isBreakStatement(statement) || ts.isContinueStatement(statement)) return Jump;
  if (ts.isBlock(statement)) {
    let paths = Normal;
    for (const item of statement.statements) {
      if (!(paths & Normal)) break;
      paths = (paths & ~Normal) | child(item);
    }
    return paths;
  }
  if (ts.isIfStatement(statement))
    return (
      Thrown |
      child(statement.thenStatement) |
      (statement.elseStatement ? child(statement.elseStatement) : Normal)
    );
  if (ts.isTryStatement(statement)) {
    let paths = child(statement.tryBlock);
    if (statement.catchClause && paths & Thrown)
      paths = (paths & ~Thrown) | child(statement.catchClause.block);
    if (!statement.finallyBlock) return paths;
    const cleanup = child(statement.finallyBlock);
    return (cleanup & ~Normal) | (cleanup & Normal ? paths : 0);
  }
  if (ts.isDoStatement(statement)) {
    const body = child(statement.statement);
    return (body & (Returned | Thrown)) | (body & (Normal | Jump) ? Normal | Thrown : 0);
  }
  if (ts.isExpressionStatement(statement) || ts.isVariableStatement(statement))
    return Normal | Thrown;
  if (ts.isEmptyStatement(statement) || ts.isFunctionDeclaration(statement)) return Normal;
  return Unknown;
}

// Bound the conversion and exponent expansion on untrusted source.
function decimalInteger(raw: string): bigint | undefined {
  const match = /^(0|[1-9]\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) return;
  const fraction = match[2] ?? "";
  const scale = Number(match[3] ?? 0) - fraction.length;
  if (scale < 0 || scale > 308) return;
  return BigInt(match[1] + fraction) * 10n ** BigInt(scale);
}

function roundedInteger(node: ts.NumericLiteral): boolean {
  if (node.end - node.getStart() > 128) return false;
  const raw = node.getText().replaceAll("_", "");
  const rounded = Number(raw);
  if (!Number.isFinite(rounded) || !Number.isInteger(rounded) || Number.isSafeInteger(rounded))
    return false;
  const intended = decimalInteger(raw);
  // A coarse decimal estimate can round-trip at its written precision even if
  // the underlying binary value differs. Report only observable digit changes.
  return (
    intended !== undefined &&
    intended !== BigInt(rounded) &&
    intended !== decimalInteger(String(rounded))
  );
}

// Compare the significand as an integer at the written decimal scale.
// A non-exact binary representation alone (e.g. 0.1) is insufficient.
function roundedFraction(node: ts.NumericLiteral): boolean {
  if (node.end - node.getStart() > 128) return false;
  const raw = node.getText().replaceAll("_", "");
  const match = /^(\d*)\.(\d+)(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) return false;
  const value = Number(raw);
  if (!Number.isFinite(value) || Number.isInteger(value) || value < 2 ** -1022) return false;
  const whole = match[1],
    all = whole + match[2];
  const start = all.search(/[1-9]/);
  const digits = all.slice(start).replace(/0+$/, "");
  if (digits.length < 16 || digits.length > 100) return false;
  const exponent = whole.length - start - 1 + Number(match[3] ?? 0);
  const [mantissa, power] = value.toExponential(digits.length - 1).split("e");
  return exponent !== Number(power) || digits !== mantissa.replace(".", "");
}

/** Each rule identifies its anchor in the full AST. The caller checks the diff. */
export function checkBehavior(
  node: ts.Node,
  program: ts.Program,
  emit: Emit,
  profile: "review" | "snapshot",
): void {
  if (ts.isNumericLiteral(node) && roundedInteger(node))
    emit(
      node,
      "rounded-integer-literal",
      "Number literal rounds to a different integer",
      "The Number value differs from the integer written here. Use a BigInt or a string when the exact digits matter.",
    );
  // Keep the established precision rule ID for fixed-point significands.
  if (profile === "review" && ts.isNumericLiteral(node) && roundedFraction(node))
    emit(
      node,
      "rounded-integer-literal",
      "Number literal loses written decimal digits",
      "The Number value gives different digits when rounded back to the precision written here. Use a string or an exact decimal representation if those digits matter.",
    );
  if (ts.isObjectLiteralExpression(node)) {
    const seen = new Set<string>();
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
      const key = objectKey(p.name);
      // A colon assignment to __proto__ changes the prototype. It is not a data key.
      if (key === undefined || key === "__proto__") continue;
      if (seen.has(key))
        emit(
          p.name,
          "duplicate-object-key",
          "Object literal initializes the same key twice",
          "This data property replaces an earlier initializer for the same key. Check which value belongs in the object.",
        );
      seen.add(key);
    }
  }
  if (ts.isBinaryExpression(node) && equality.has(node.operatorToken.kind)) {
    const left = unwrap(node.left),
      right = unwrap(node.right);
    const comparison = ts.isTypeOfExpression(left)
      ? right
      : ts.isTypeOfExpression(right)
        ? left
        : undefined;
    if (
      comparison &&
      ((ts.isStringLiteralLike(comparison) && !typeofValues.has(comparison.text)) ||
        globalName(comparison, "undefined", program))
    )
      emit(
        comparison,
        "invalid-typeof-comparison",
        "Comparison uses an invalid typeof result",
        "The typeof operator returns a string naming a JavaScript type. This operand cannot match any such result.",
      );
  }
  if (
    ts.isNewExpression(node) &&
    node.arguments?.length &&
    globalName(unwrap(node.expression), "Promise", program)
  ) {
    const executor = unwrap(node.arguments[0]);
    if (ts.isArrowFunction(executor) || ts.isFunctionExpression(executor)) {
      const modifier = executor.modifiers?.find((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      if (modifier && !(ts.isFunctionExpression(executor) && executor.asteriskToken))
        emit(
          modifier,
          "async-promise-executor",
          "Async function used as a Promise executor",
          "The built-in Promise constructor ignores its executor’s return value. A throw inside an async executor rejects its own promise and can leave the constructed promise pending.",
        );
    }
  }
  if (ts.isBinaryExpression(node) && comparisons.has(node.operatorToken.kind)) {
    const anchor = nanLiteral(node.left, program) ?? nanLiteral(node.right, program);
    if (anchor)
      emit(
        anchor,
        "nan-comparison",
        "Comparison against NaN has a fixed result",
        "With the standard NaN value, equality and ordering comparisons are false and inequality comparisons are true whenever the operands finish evaluating. Use Number.isNaN when testing a value.",
      );
  }
  if (ts.isSwitchStatement(node) && node.caseBlock.clauses.some(ts.isCaseClause)) {
    const anchor = nanLiteral(node.expression, program);
    if (anchor)
      emit(
        anchor,
        "nan-comparison",
        "NaN cannot select a switch case",
        "Switch uses strict equality. With the standard NaN value, no case label can match; a default clause can still run.",
      );
  }
  if (ts.isFunctionLike(node) && "body" in node && node.body) {
    const seen = new Set<string>(),
      reported = new Set<string>();
    for (const { name } of node.parameters) {
      if (!ts.isIdentifier(name)) continue;
      if (
        seen.has(name.text) &&
        !reported.has(name.text) &&
        emit(
          name,
          "duplicate-parameter",
          "Formal parameter name is repeated",
          "Two parameters bind the same name. Strict functions reject this declaration; in a non-strict simple parameter list the later binding hides the earlier argument.",
        )
      )
        reported.add(name.text);
      seen.add(name.text);
    }
  }
  if (
    ts.isBlock(node) ||
    ts.isSourceFile(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node)
  ) {
    let exited = false;
    for (const statement of node.statements) {
      // Function declarations and bare var declarations may still be hoisted.
      if (
        exited &&
        ts.isExpressionStatement(statement) &&
        emit(
          statement.getFirstToken() ?? statement,
          "unreachable-statement",
          "Statement follows unconditional control transfer",
          "Every path through the preceding transfer leaves this statement list before this expression can execute.",
        )
      )
        break;
      if (!exited) exited = !(completions(statement) & Normal);
    }
  }
}
