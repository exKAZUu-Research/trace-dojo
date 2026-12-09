import { describeDialectCases, type UnsupportedQueries } from '../helpers/sqlRecordedCases';

const UNSUPPORTED: UnsupportedQueries = {
  'PostgreSQL records truth values as t and f, which the comparison with recordings does not equate with true and false.':
    [
      'dialect/postgresql/boolean/IS TRUE と IS NOT TRUE',
      'dialect/postgresql/boolean/文字列で真偽値を入れる',
      'dialect/postgresql/boolean/BOOL_AND と BOOL_OR',
      'dialect/postgresql/boolean/真偽値で並べる',
      'dialect/postgresql/column-names/定数',
      'dialect/postgresql/column-names/関数と副問い合わせ',
      'dialect/postgresql/column-names/演算子',
      'stage1/in/IN の結果を列に',
      'stage1/is-null/NULL どうしの等号を列に',
      'stage1/literals/TRUE と FALSE の値',
      'stage1/where-compare/NULL との比較の結果を列に',
      'stage1/where-logic/AND と OR の結果を列に',
      'stage3/create-table/型の書き方（真偽値）',
      'stage3/subquery-exists/EXISTS の結果を列に',
    ],
  'Result cells hold exact decimals as JavaScript numbers, which keep about 16 significant digits.': [
    'stage1/arithmetic/定数の割り算',
    'stage2/conditional-aggregate/正答率（小数を掛ける）',
    'stage2/join-aggregate/結合してから平均',
    'stage3/subquery-from/集計した結果をさらに集計',
    'stage4/window-aggregate/グループの平均',
    'stage4/window-frame/前後の行の移動平均',
  ],
  'Dividing exact numbers keeps 20 significant digits, where PostgreSQL picks the scale from the leading digits.': [
    'stage1/arithmetic/小数どうしの割り算',
    'stage4/window-aggregate/割合',
  ],
  'Exact decimals do not keep their display scale, so 1.50 converts to text as 1.5.': [
    'stage1/cast/数を文字列に',
    'dialect/postgresql/text-conversion/小数の連結',
  ],
  'The types of CASE and COALESCE results, UNION columns and LIKE operands are not resolved before running.': [
    'stage1/case-expression/結果の型が混ざる',
    'stage1/null-functions/COALESCE で型が混ざる',
    'stage3/set-operations/型の違う列の UNION',
    'stage1/date/日付の列を文字列と LIKE',
    'stage1/like/数の列に LIKE',
  ],
  'Integer arithmetic is 64-bit whatever the operands’ types, so INTEGER does not overflow at 32 bits.': [
    'stage1/arithmetic/整数の上限を超える',
    'stage1/arithmetic/整数の上限を超える掛け算',
  ],
  'CHAR values are padded text, so comparisons, LENGTH and casts to text keep the trailing spaces.': [
    'stage3/create-table/型の書き方（CHAR と VARCHAR）',
    'stage3/create-table/CHAR の比較',
    'dialect/postgresql/text-conversion/長い文字列を短い型に CAST',
  ],
  'SELECT DISTINCT accepts ORDER BY terms outside its select list.': ['stage1/distinct/SELECT にない列で並べる'],
  'INSERT needs a value for every column it names or the table has.': ['stage1/insert/値の数が足りない'],
  'FETCH FIRST ... WITH TIES is not supported.': ['stage1/limit/同順位も含めて先頭の1行'],
  'The PostgreSQL grammar does not parse SELECT ALL, which only restates the default.': ['stage1/distinct/ALL'],
  'Views are read-only.': [
    'stage4/view-update/ビューを通して UPDATE',
    'stage4/view-update/ビューに見えない行の UPDATE',
    'stage4/view-update/ビューを通して INSERT',
    'stage4/view-update/ビューの条件に合わない行を INSERT',
    'stage4/view-update/ビューを通して DELETE',
    'stage4/view-update/WITH CHECK OPTION',
  ],
  'Dropping a table that a view reads is not rejected.': ['stage4/view/もとの表を消してからビューを使う'],
  'DISTINCT ON is not supported.': ['dialect/postgresql/distinct-on/グループごとの最高点の行'],
  'A function in FROM, such as generate_series, is not supported.': [
    'dialect/postgresql/generate-series/数の並び',
    'dialect/postgresql/generate-series/増やす幅',
    'dialect/postgresql/generate-series/抜けた日を 0 で埋める',
  ],
  'CREATE SEQUENCE, nextval and currval are not supported.': [
    'dialect/postgresql/serial-sequence/SERIAL で番号が振られる',
    'dialect/postgresql/serial-sequence/nextval',
    'dialect/postgresql/serial-sequence/nextval を続けて',
    'dialect/postgresql/serial-sequence/currval',
    'dialect/postgresql/serial-sequence/nextval の前の currval',
  ],
};

describeDialectCases('postgresql', UNSUPPORTED);
