'use client';

import { Button, Heading, Text, VStack } from '@/infrastructures/useClient/chakra';

interface Props {
  title: string;
  message: string;
}

export const reloadPage = (): void => {
  globalThis.location.reload();
};

export const ReloadNotice: React.FC<Props> = ({ title, message }) => (
  <VStack align="stretch" role="alert" spacing={4}>
    <Heading size="md">{title}</Heading>
    <Text>{message}</Text>
    <Button alignSelf="start" colorScheme="brand" onClick={reloadPage}>
      ページを再読み込み
    </Button>
  </VStack>
);
