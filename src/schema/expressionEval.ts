/**
 * 1. 処理名: 式評価コンテキスト型
 * 2. 処理概要: 条件式が参照可能な状態マップ・プレイヤー状態・近接判定コールバックを定義する
 * 3. 実装理由: eval() を使わずにランタイム状態を安全に式評価器へ渡すため
 */
export interface ExpressionContext {
  state: Record<string, boolean | number | string>;
  player: Record<string, boolean | number | string>;
  nearChecker: (actorType: string, distancePx: number) => boolean;
}

/**
 * 1. 処理名: トークン種別型
 * 2. 処理概要: 式評価字句解析器が生成するトークンの分類を定義する
 * 3. 実装理由: 構文解析フェーズで安全にトークン種別を判別するため
 */
type TokenType = 'ident' | 'number' | 'string' | 'op' | 'lparen' | 'rparen' | 'comma';

/**
 * 1. 処理名: トークン構造型
 * 2. 処理概要: トークン種別と元の文字列値のペアを保持する
 * 3. 実装理由: 再帰下降パーサーへの入力単位を統一するため
 */
interface Token {
  type: TokenType;
  value: string;
}

/**
 * 1. 処理名: 式評価値型
 * 2. 処理概要: 式評価器が扱うプリミティブ値（真偽・数値・文字列）を定義する
 * 3. 実装理由: 比較演算および論理演算の入出力を型安全に扱うため
 */
type EvalValue = boolean | number | string;

const TWO_CHAR_OPS = new Set(['&&', '||', '==', '!=', '>=', '<=']);
const ONE_CHAR_OPS = new Set(['!', '>', '<']);

/**
 * 1. 処理名: 文字列リテラル読み取り
 * 2. 処理概要: クォートで囲まれた文字列リテラルを切り出す
 * 3. 実装理由: トークナイザの認知的複雑度を下げ、エスケープや閉じ忘れを明確に検知するため
 *
 * @param input 式文字列全体
 * @param startIndex 開始クォート位置
 * @returns 切り出した文字列と次の走査位置
 */
function readStringToken(input: string, startIndex: number): { value: string; nextIndex: number } {
  const quote = input[startIndex];
  let idx = startIndex + 1;
  let result = '';
  while (idx < input.length && input[idx] !== quote) {
    result += input[idx];
    idx += 1;
  }
  if (idx >= input.length) {
    throw new Error('Unterminated string literal in expression');
  }
  return { value: result, nextIndex: idx + 1 };
}

/**
 * 1. 処理名: 数値リテラル読み取り
 * 2. 処理概要: 整数および小数点を含む数値トークンを切り出す
 * 3. 実装理由: 比較演算や near() の距離引数として数値を安全にパースするため
 *
 * @param input 式文字列全体
 * @param startIndex 開始インデックス
 * @returns 数値文字列と次の走査位置
 */
function readNumberToken(input: string, startIndex: number): { value: string; nextIndex: number } {
  let idx = startIndex;
  while (idx < input.length && /[0-9.]/.test(input[idx])) {
    idx += 1;
  }
  return { value: input.slice(startIndex, idx), nextIndex: idx };
}

/**
 * 1. 処理名: 識別子読み取り
 * 2. 処理概要: ドット区切りの変数パスや関数名・真偽値キーワードを切り出す
 * 3. 実装理由: state.buildMode や player.hp 等の階層参照を単一トークンとして扱うため
 *
 * @param input 式文字列全体
 * @param startIndex 開始インデックス
 * @returns 識別子文字列と次の走査位置
 */
function readIdentToken(input: string, startIndex: number): { value: string; nextIndex: number } {
  let idx = startIndex;
  while (idx < input.length && /[a-zA-Z0-9_.]/.test(input[idx])) {
    idx += 1;
  }
  return { value: input.slice(startIndex, idx), nextIndex: idx };
}

/**
 * 1. 処理名: 単一トークン読み取り
 * 2. 処理概要: 現在位置から1つのトークンを切り出して返す
 * 3. 実装理由: tokenize 関数の認知的複雑度を10以下に抑えるため
 *
 * @param input 式文字列
 * @param idx 現在インデックス
 * @returns 読み取ったトークンと次のインデックス
 */
function readNextToken(input: string, idx: number): { token: Token; nextIndex: number } {
  const ch = input[idx];
  const twoChar = input.slice(idx, idx + 2);
  if (TWO_CHAR_OPS.has(twoChar)) {
    return { token: { type: 'op', value: twoChar }, nextIndex: idx + 2 };
  }
  if (ONE_CHAR_OPS.has(ch)) {
    return { token: { type: 'op', value: ch }, nextIndex: idx + 1 };
  }
  if (ch === '(' || ch === ')' || ch === ',') {
    const typeMap: Record<string, TokenType> = { '(': 'lparen', ')': 'rparen', ',': 'comma' };
    return { token: { type: typeMap[ch], value: ch }, nextIndex: idx + 1 };
  }
  if (ch === '"' || ch === "'") {
    const str = readStringToken(input, idx);
    return { token: { type: 'string', value: str.value }, nextIndex: str.nextIndex };
  }
  if (/[0-9]/.test(ch)) {
    const num = readNumberToken(input, idx);
    return { token: { type: 'number', value: num.value }, nextIndex: num.nextIndex };
  }
  if (/[a-zA-Z_]/.test(ch)) {
    const ident = readIdentToken(input, idx);
    return { token: { type: 'ident', value: ident.value }, nextIndex: ident.nextIndex };
  }
  throw new Error(`Unexpected character "${ch}" in expression`);
}

/**
 * 1. 処理名: 式字句解析（トークナイズ）
 * 2. 処理概要: 条件式文字列を許可されたトークン列へ分解する
 * 3. 実装理由: eval() を使わない安全なAST/再帰下降パーサーの前段処理として構文を制限するため
 *
 * @param input 条件式文字列
 * @returns トークン配列
 */
function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let idx = 0;

  while (idx < input.length) {
    if (/\s/.test(input[idx])) {
      idx += 1;
      continue;
    }
    const { token, nextIndex } = readNextToken(input, idx);
    tokens.push(token);
    idx = nextIndex;
  }

  return tokens;
}

/**
 * 1. 処理名: 安全式パーサー＆評価クラス
 * 2. 処理概要: トークン列を再帰下降法で解析し、ExpressionContext 上で値を評価する
 * 3. 実装理由: 関数呼び出しや変数アクセスをホワイトリスト範囲に厳格制限するため
 */
class ExpressionParser {
  private pos = 0;

  private readonly tokens: Token[];
  private readonly ctx: ExpressionContext;

  /**
   * 1. 処理名: パーサー初期化
   * 2. 処理概要: トークン列と評価コンテキストを保持する
   * 3. 実装理由: 式評価中の走査位置と参照状態をインスタンス内に閉じ込めるため
   *
   * @param tokens 字句解析済みトークン列
   * @param ctx 評価コンテキスト
   */
  constructor(tokens: Token[], ctx: ExpressionContext) {
    this.tokens = tokens;
    this.ctx = ctx;
  }

  /**
   * 1. 処理名: 式全体評価
   * 2. 処理概要: ルート式を評価し、余剰トークンがないことを検証する
   * 3. 実装理由: 構文エラーのある不完全な式を確実に検出するため
   *
   * @returns 評価結果値
   */
  parse(): EvalValue {
    const val = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new Error(`Unexpected token "${this.tokens[this.pos].value}"`);
    }
    return val;
  }

  /**
   * 1. 処理名: 先読みトークン取得
   * 2. 処理概要: 現在の走査位置のトークンを消費せずに参照する
   * 3. 実装理由: 演算子や括弧の有無を先読みして再帰下降分岐を決定するため
   *
   * @returns 現在位置のトークン（終端時は undefined）
   */
  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  /**
   * 1. 処理名: トークン消費
   * 2. 処理概要: 現在位置のトークンを取得し走査位置を1つ進める
   * 3. 実装理由: 予期しない式終端を即座にエラー検知するため
   *
   * @returns 消費したトークン
   */
  private consume(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) {
      throw new Error('Unexpected end of expression');
    }
    this.pos += 1;
    return tok;
  }

  /**
   * 1. 処理名: OR式解析
   * 2. 処理概要: || 演算子で結合された論理和式を評価する
   * 3. 実装理由: 演算子優先順位の最下位層として論理和を処理するため
   *
   * @returns 評価結果値
   */
  private parseOr(): EvalValue {
    let left = this.parseAnd();
    while (this.peek()?.type === 'op' && this.peek()?.value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  /**
   * 1. 処理名: AND式解析
   * 2. 処理概要: && 演算子で結合された論理積式を評価する
   * 3. 実装理由: || より優先度の高い論理積を正しく評価するため
   *
   * @returns 評価結果値
   */
  private parseAnd(): EvalValue {
    let left = this.parseComparison();
    while (this.peek()?.type === 'op' && this.peek()?.value === '&&') {
      this.consume();
      const right = this.parseComparison();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  /**
   * 1. 処理名: 比較式解析
   * 2. 処理概要: ==, !=, >=, <=, >, < による比較式を評価する
   * 3. 実装理由: 数値・文字列の条件比較を安全に実行するため
   *
   * @returns 評価結果値
   */
  private parseComparison(): EvalValue {
    const left = this.parseUnary();
    const opTok = this.peek();
    if (opTok?.type === 'op' && ['==', '!=', '>=', '<=', '>', '<'].includes(opTok.value)) {
      this.consume();
      const right = this.parseUnary();
      return this.applyComparison(opTok.value, left, right);
    }
    return left;
  }

  /**
   * 1. 処理名: 比較演算適用
   * 2. 処理概要: 指定された比較演算子で2値を比較した真偽値を返す
   * 3. 実装理由: parseComparison の分岐を簡潔に保つため
   *
   * @param op 比較演算子
   * @param left 左辺値
   * @param right 右辺値
   * @returns 比較結果真偽値
   */
  private applyComparison(op: string, left: EvalValue, right: EvalValue): boolean {
    if (op === '==') return left === right;
    if (op === '!=') return left !== right;
    const lNum = Number(left);
    const rNum = Number(right);
    if (op === '>=') return lNum >= rNum;
    if (op === '<=') return lNum <= rNum;
    if (op === '>') return lNum > rNum;
    return lNum < rNum;
  }

  /**
   * 1. 処理名: 単項演算式解析
   * 2. 処理概要: ! による論理否定を評価する
   * 3. 実装理由: 否定条件式 (!state.inVehicle 等) をサポートするため
   *
   * @returns 評価結果値
   */
  private parseUnary(): EvalValue {
    if (this.peek()?.type === 'op' && this.peek()?.value === '!') {
      this.consume();
      return !this.parseUnary();
    }
    return this.parsePrimary();
  }

  /**
   * 1. 処理名: 一次式解析
   * 2. 処理概要: 括弧・リテラル・識別子・関数呼び出しを評価する
   * 3. 実装理由: 再帰下降パーサーの基本項を処理するため
   *
   * @returns 評価結果値
   */
  private parsePrimary(): EvalValue {
    const tok = this.consume();
    if (tok.type === 'lparen') {
      const inner = this.parseOr();
      const close = this.consume();
      if (close.type !== 'rparen') {
        throw new Error('Expected closing parenthesis');
      }
      return inner;
    }
    if (tok.type === 'number') return Number(tok.value);
    if (tok.type === 'string') return tok.value;
    if (tok.type === 'ident') {
      return this.parseIdentOrCall(tok.value);
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  /**
   * 1. 処理名: 識別子または関数呼び出し解析
   * 2. 処理概要: 後続トークンが ( なら関数呼び出し、それ以外はリテラルまたは変数参照として評価する
   * 3. 実装理由: near() 関数と true/false/変数参照を明確に区別するため
   *
   * @param name 識別子名
   * @returns 評価結果値
   */
  private parseIdentOrCall(name: string): EvalValue {
    if (this.peek()?.type === 'lparen') {
      return this.parseFunctionCall(name);
    }
    if (name === 'true') return true;
    if (name === 'false') return false;
    return this.resolveVariable(name);
  }

  /**
   * 1. 処理名: 許可関数呼び出し評価
   * 2. 処理概要: ホワイトリスト許可された near(actorType, dist) のみを評価する
   * 3. 実装理由: 任意コード実行を防ぎつつ近接条件判定を提供するため
   *
   * @param name 関数名
   * @returns 近接判定結果
   */
  private parseFunctionCall(name: string): boolean {
    if (name !== 'near') {
      throw new Error(`Disallowed function call: ${name}`);
    }
    this.consume();
    const actorArg = this.parseOr();
    const comma = this.consume();
    if (comma.type !== 'comma') {
      throw new Error('Expected comma in near(actorType, dist)');
    }
    const distArg = this.parseOr();
    const close = this.consume();
    if (close.type !== 'rparen') {
      throw new Error('Expected closing parenthesis in near()');
    }
    return this.ctx.nearChecker(String(actorArg), Number(distArg));
  }

  /**
   * 1. 処理名: 許可変数参照解決
   * 2. 処理概要: state.* および player.* の変数参照のみをコンテキストから取得する
   * 3. 実装理由: グローバルオブジェクトや想定外プロパティへのアクセスを遮断するため
   *
   * @param path ドット区切り変数パス
   * @returns 変数値
   */
  private resolveVariable(path: string): EvalValue {
    const [root, ...rest] = path.split('.');
    const key = rest.join('.');
    if (root === 'state' && key.length > 0) {
      return this.ctx.state[key] ?? false;
    }
    if (root === 'player' && key.length > 0) {
      return this.ctx.player[key] ?? false;
    }
    throw new Error(`Disallowed variable reference: ${path}`);
  }
}

/**
 * 1. 処理名: 条件式安全評価関数
 * 2. 処理概要: visibleWhen や stateOverrides.when の条件式を安全に評価し真偽値を返す
 * 3. 実装理由: eval() / new Function() を禁止するセキュリティ原則を遵守しつつ宣言的制御を実現するため
 *
 * @param expr 条件式文字列（空文字・空白のみの場合は true）
 * @param ctx 評価コンテキスト
 * @returns 条件式の評価結果（boolean）
 */
export function evaluateExpression(expr: string, ctx: ExpressionContext): boolean {
  const trimmed = expr.trim();
  if (trimmed.length === 0) {
    return true;
  }
  const tokens = tokenize(trimmed);
  const parser = new ExpressionParser(tokens, ctx);
  return Boolean(parser.parse());
}
