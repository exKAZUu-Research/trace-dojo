import { describeDialectCases, type UnsupportedQueries } from '../helpers/sqlRecordedCases';

const UNSUPPORTED: UnsupportedQueries = {
  'Collations are not modelled per expression, so BINARY and COLLATE are rejected.': [
    'dialect/mysql/binary-collate/BINARY で比べる',
    'dialect/mysql/binary-collate/COLLATE で比べる',
    'dialect/mysql/binary-collate/COLLATE で並べる',
  ],
  'SHOW and DESCRIBE, which list the catalog, are rejected.': [
    'dialect/mysql/show-describe/SHOW TABLES',
    'dialect/mysql/show-describe/DESCRIBE',
    'dialect/mysql/show-describe/SHOW COLUMNS',
  ],
  'UPDATE and DELETE change one table without joins, so their multiple-table forms are rejected.': [
    'dialect/mysql/update-join/UPDATE と JOIN',
    'dialect/mysql/update-join/DELETE と JOIN',
  ],
  'INSERT IGNORE skips rows with duplicate keys but still rejects values that do not fit, which MySQL truncates.': [
    'dialect/mysql/upsert/INSERT IGNORE（長すぎる文字列）',
  ],
  'The type of CASE, COALESCE and UNION is that of the value each row gives; MySQL converts them all to text when any branch is text.':
    [
      'stage1/case-expression/結果の型が混ざる',
      'stage1/null-functions/COALESCE で型が混ざる',
      'stage3/set-operations/型の違う列の UNION',
    ],
  'Table names ignore case as column names do. Whether MySQL distinguishes them depends on the platform (lower_case_table_names), which is not reproduced.':
    ['stage1/literals/識別子の大文字と小文字（表名）'],
  'Views are read only.': [
    'stage4/view-update/ビューを通して UPDATE',
    'stage4/view-update/ビューに見えない行の UPDATE',
    'stage4/view-update/ビューを通して INSERT',
    'stage4/view-update/ビューの条件に合わない行を INSERT',
    'stage4/view-update/ビューを通して DELETE',
    'stage4/view-update/WITH CHECK OPTION',
  ],
  "Reserved words are not checked, which would need MySQL's table of about 260 words, so an alias such as rank is accepted.":
    ['stage4/window-ranking/別名に rank'],
};

describeDialectCases('mysql', UNSUPPORTED);
