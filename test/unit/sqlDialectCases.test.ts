import { describeDialectCases, type UnsupportedQueries } from '../helpers/sqlRecordedCases';

const UNSUPPORTED: UnsupportedQueries = {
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
  'CREATE SEQUENCE, nextval and currval are not supported.': [
    'dialect/postgresql/serial-sequence/SERIAL で番号が振られる',
    'dialect/postgresql/serial-sequence/nextval',
    'dialect/postgresql/serial-sequence/nextval を続けて',
    'dialect/postgresql/serial-sequence/currval',
    'dialect/postgresql/serial-sequence/nextval の前の currval',
  ],
};

describeDialectCases('postgresql', UNSUPPORTED);
