import ts from "typescript";

type Emit = (anchor: ts.Node, rule: string, title: string, comment: string) => boolean | undefined;

function unwrap(node: ts.Expression) {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

const primitiveAssignments = new Set([
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
]);

function nonNullishResult(expression: ts.Expression): boolean {
  const node = unwrap(expression);
  // These operators return primitives or throw. Logical assignments can return
  // the old value and must not be included here.
  return (
    ts.isTypeOfExpression(node) ||
    ts.isPrefixUnaryExpression(node) ||
    ts.isPostfixUnaryExpression(node) ||
    (ts.isBinaryExpression(node) && primitiveAssignments.has(node.operatorToken.kind))
  );
}

type Transfer = ts.BreakStatement | ts.ContinueStatement | ts.ReturnStatement;
function destination(statement: Transfer) {
  let crossesFinally = false;
  for (let child: ts.Node = statement; child.parent; child = child.parent) {
    const parent = child.parent;
    if (ts.isFunctionLike(parent))
      return { target: ts.isReturnStatement(statement) ? parent : undefined, crossesFinally };
    if (ts.isClassStaticBlockDeclaration(parent)) break;
    if (ts.isTryStatement(parent) && parent.finallyBlock === child) crossesFinally = true;
    if (ts.isReturnStatement(statement)) continue;
    if (
      statement.label
        ? ts.isLabeledStatement(parent) && parent.label.text === statement.label.text
        : ts.isIterationStatement(parent, false) ||
          (ts.isBreakStatement(statement) && ts.isSwitchStatement(parent))
    )
      return { target: parent, crossesFinally };
  }
  return { target: undefined, crossesFinally };
}

function simpleStatement(s: ts.Statement) {
  return ts.isExpressionStatement(s) || ts.isVariableStatement(s) || ts.isEmptyStatement(s);
}

// Prove a simple prefix followed by one local transfer. Unknown branches,
// labels, rethrows and overriding finally transfers stay outside this proof.
function simplePrefix(items: readonly ts.Statement[]) {
  return items.slice(0, -1).every(simpleStatement);
}

function fallsThrough(statement: ts.Statement): boolean {
  if (ts.isBlock(statement)) return statement.statements.every(simpleStatement);
  if (ts.isDoStatement(statement)) {
    const body = ts.isBlock(statement.statement)
      ? statement.statement.statements
      : [statement.statement];
    const last = body.at(-1);
    return !!last && ts.isBreakStatement(last) && !last.label && simplePrefix(body);
  }
  if (ts.isTryStatement(statement) && statement.catchClause) {
    const body = statement.tryBlock.statements;
    const last = body.at(-1);
    return (
      !!last &&
      ts.isThrowStatement(last) &&
      simplePrefix(body) &&
      statement.catchClause.block.statements.every(simpleStatement) &&
      (!statement.finallyBlock || statement.finallyBlock.statements.every(simpleStatement))
    );
  }
  return simpleStatement(statement);
}

// A fallthrough marker belongs at the clause boundary or at the end
// of its sole scoped block. Text inside unrelated statements is not a marker.
function documented(prev: ts.CaseOrDefaultClause, next: ts.CaseOrDefaultClause) {
  const source = prev.getSourceFile();
  const last = prev.statements.at(-1)!;
  const start = prev.statements.length === 1 && ts.isBlock(last) ? last.statements.end : last.end;
  return /falls?[\s_-]*thr(?:ough|u)/i.test(source.text.slice(start, next.getStart(source)));
}

// An unlabelled continue inside a nested loop cannot continue the outer loop.
function mayEscape(inner: ts.IterationStatement, includeBreak: boolean): boolean {
  const pending: ts.Node[] = [inner];
  let remaining = 256;
  while (pending.length) {
    const node = pending.pop()!;
    if (
      !remaining-- ||
      (includeBreak && ts.isBreakStatement(node)) ||
      (ts.isContinueStatement(node) && node.label)
    )
      return true;
    if (!ts.isFunctionLike(node))
      ts.forEachChild(node, (child) => {
        pending.push(child);
      });
  }
  return false;
}

// Prove an exit in a small statement grammar. An unsupported prefix might
// continue the loop and bypass a later break, so stop at that prefix.
function exitsLoop(s: ts.Statement, loop: ts.IterationStatement, depth = 0): boolean {
  if (depth > 16) return false;
  if (ts.isReturnStatement(s) || ts.isThrowStatement(s)) return true;
  // An unconditional inner loop need not terminate. If it cannot break or
  // continue an enclosing label, the outer back edge is still unreachable.
  if (
    (ts.isForStatement(s) && !s.condition) ||
    ((ts.isWhileStatement(s) || ts.isDoStatement(s)) &&
      unwrap(s.expression).kind === ts.SyntaxKind.TrueKeyword)
  )
    return !mayEscape(s, true);
  if (ts.isBreakStatement(s)) {
    const { target } = destination(s);
    for (let n: ts.Node | undefined = loop; n && !ts.isFunctionLike(n); n = n.parent)
      if (n === target) return true;
    return false;
  }
  if (ts.isIfStatement(s))
    return (
      !!s.elseStatement &&
      exitsLoop(s.thenStatement, loop, depth + 1) &&
      exitsLoop(s.elseStatement, loop, depth + 1)
    );
  if (ts.isBlock(s)) {
    for (const item of s.statements) {
      if (exitsLoop(item, loop, depth + 1)) return true;
      if (
        !simpleStatement(item) &&
        !(ts.isIterationStatement(item, false) && !mayEscape(item, false))
      )
        return false;
    }
  }
  return false;
}

export function checkControlFlow(node: ts.Node, emit: Emit) {
  if (ts.isBinaryExpression(node)) {
    const left = unwrap(node.left),
      right = unwrap(node.right);
    if (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken && nonNullishResult(left))
      emit(
        node.operatorToken,
        "constant-binary-expression",
        "Nullish fallback cannot run",
        "When the left operand completes it has a non-nullish primitive value, so this fallback is never evaluated. Check where the fallback belongs.",
      );
    const bool = (n: ts.Node) =>
      n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword;
    if (
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken) &&
      ((ts.isTypeOfExpression(left) && bool(right)) || (ts.isTypeOfExpression(right) && bool(left)))
    )
      emit(
        node.operatorToken,
        "constant-binary-expression",
        "A typeof result cannot equal a boolean",
        "Loose equality converts the boolean to zero or one. None of the strings produced by typeof converts to either number. Compare against the expected type name.",
      );
  }
  if (ts.isReturnStatement(node) || ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
    const { target, crossesFinally } = destination(node);
    if (target && crossesFinally)
      emit(
        node.getFirstToken() ?? node,
        "finally-transfer",
        "Control transfer leaves a finally block",
        "When taken, this transfer replaces the pending completion, including a return or exception. Check that cleanup should override the earlier result.",
      );
  }
  if (
    ts.isIterationStatement(node, false) &&
    !(ts.isDoStatement(node) && unwrap(node.expression).kind === ts.SyntaxKind.FalseKeyword) &&
    exitsLoop(node.statement, node)
  )
    emit(
      node.getFirstToken() ?? node,
      "single-iteration-loop",
      "Loop body cannot reach a second iteration",
      "No path through this body can start another iteration, even if a nested loop runs indefinitely. Check whether a conditional or a different transfer was intended.",
    );
  if (ts.isCaseBlock(node)) {
    for (let i = 1; i < node.clauses.length; i++) {
      const prev = node.clauses[i - 1],
        next = node.clauses[i];
      if (
        !prev.statements.some(
          (s) =>
            !ts.isEmptyStatement(s) &&
            (!ts.isBlock(s) || s.statements.some((item) => !ts.isEmptyStatement(item))),
        ) ||
        !prev.statements.every(fallsThrough) ||
        documented(prev, next)
      )
        continue;
      emit(
        next.getFirstToken() ?? next,
        "switch-fallthrough",
        "Switch clause falls through to the next label",
        "When the preceding statements finish normally, execution enters this clause without testing its label. Add a break if unintended or document fallthrough immediately before this label.",
      );
    }
  }
}
