import { Alert, AlertDescription, AlertIcon, AlertTitle, Center, Spinner } from '@/infrastructures/useClient/chakra';

/** Stands for a problem whose tables are still being computed, or could not be. */
export const SqlProblemPreparation: React.FC<{ error: Error | null }> = ({ error }) => {
  if (!error)
    return (
      <Center py={16}>
        <Spinner />
      </Center>
    );
  console.error(error);
  return (
    <Alert alignItems="flex-start" flexDirection="column" status="error">
      <AlertTitle display="flex">
        <AlertIcon />
        問題を準備できませんでした
      </AlertTitle>
      <AlertDescription>ページを読み込み直しても直らないときは、問題の作者に知らせてください。</AlertDescription>
    </Alert>
  );
};
