import { Alert, AlertIcon } from '@/infrastructures/useClient/chakra';

export const SqlProblemRecordLoadAlert: React.FC = () => (
  <Alert status="error">
    <AlertIcon />
    解いた問題を読み込めませんでした。ページを読み込み直してください。
  </Alert>
);
