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
  'CHAR values that would end in spaces are refused, since comparisons, LENGTH and casts would keep the spaces.': [
    'stage3/create-table/型の書き方（CHAR と VARCHAR）',
    'stage3/create-table/CHAR の比較',
    'dialect/postgresql/text-conversion/長い文字列を短い型に CAST',
  ],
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
  'Sequences are refused, so a case whose setup creates one fails whole.': [
    'dialect/postgresql/serial-sequence/SERIAL で番号が振られる',
    'dialect/postgresql/serial-sequence/nextval',
    'dialect/postgresql/serial-sequence/nextval を続けて',
    'dialect/postgresql/serial-sequence/currval',
    'dialect/postgresql/serial-sequence/nextval の前の currval',
  ],
  'generate_series is refused.': [
    'dialect/postgresql/generate-series/数の並び',
    'dialect/postgresql/generate-series/増やす幅',
    'dialect/postgresql/generate-series/抜けた日を 0 で埋める',
  ],
  'Intervals, timestamp arithmetic and AGE are refused.': [
    'dialect/postgresql/date-functions/INTERVAL を足す',
    'dialect/postgresql/date-functions/AGE（2つの日付）',
    'dialect/postgresql/interval/時刻どうしの引き算',
    'dialect/postgresql/interval/INTERVAL の表記',
    'dialect/postgresql/interval/時刻に INTERVAL を足す',
    'dialect/postgresql/interval/月末に1か月を足す',
    'dialect/postgresql/interval/AGE（年をまたぐ）',
  ],
  'TO_CHAR, TO_DATE, TO_TIMESTAMP and DATE_TRUNC are refused.': [
    'dialect/oracle/conversion-functions/日付の TO_CHAR',
    'dialect/postgresql/date-functions/date_trunc',
    'dialect/postgresql/date-functions/TO_CHAR',
    'dialect/postgresql/date-functions/TO_DATE',
  ],
};

describeDialectCases('postgresql', UNSUPPORTED);
