import { describeDialectCases, type UnsupportedQueries } from '../helpers/sqlRecordedCases';

const UNSUPPORTED: UnsupportedQueries = {
  'The rowid pseudo-column is not modelled, so a reference to it is rejected.': [
    'dialect/sqlite/rowid/rowid',
    'dialect/sqlite/rowid/INTEGER PRIMARY KEY は rowid',
  ],
  'The SQLite grammar parses ORDER BY and LIMIT on UPDATE and DELETE into error nodes.': [
    'dialect/mysql/limit-comma/UPDATE の ORDER BY と LIMIT',
    'dialect/mysql/limit-comma/DELETE の ORDER BY と LIMIT',
  ],
  'BLOB values are not modelled, so a cast to BLOB is rejected.': [
    'dialect/sqlite/string-functions/hex と length（バイト）',
  ],
  'A negative scale in a type name, as Oracle writes NUMBER(5, -2), is rejected.': [
    'dialect/oracle/data-types/NUMBER の負の桁',
  ],
};

describeDialectCases('sqlite', UNSUPPORTED);
