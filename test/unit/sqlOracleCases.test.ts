import { describeDialectCases, type UnsupportedQueries } from '../helpers/sqlRecordedCases';

const UNSUPPORTED: UnsupportedQueries = {
  'The types of COALESCE results and UNION columns are not resolved before running, so mixing numbers and text is not rejected as Oracle rejects it.':
    ['stage1/null-functions/COALESCE で型が混ざる', 'stage3/set-operations/型の違う列の UNION'],
  'CHAR values are padded text compared as any text, so a CHAR column does not equal the unpadded literal as Oracle pads it.':
    ['stage3/create-table/CHAR の比較'],
  'Views are read-only.': [
    'stage4/view-update/ビューを通して UPDATE',
    'stage4/view-update/ビューに見えない行の UPDATE',
    'stage4/view-update/ビューを通して INSERT',
    'stage4/view-update/ビューの条件に合わない行を INSERT',
    'stage4/view-update/ビューを通して DELETE',
    'stage4/view-update/WITH CHECK OPTION',
  ],
};

describeDialectCases('oracle', UNSUPPORTED);
