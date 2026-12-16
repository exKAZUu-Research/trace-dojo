'use client';

import { Button, Heading, HStack, Text, VStack } from '@/infrastructures/useClient/chakra';

interface Props {
  title: string;
  message: string;
  actions?: { label: string; onClick: () => void; isDisabled?: boolean }[];
}

export const ReloadNotice: React.FC<Props> = ({
  title,
  message,
  actions = [{ label: 'ページを再読み込み', onClick: () => globalThis.location.reload() }],
}) => (
  <VStack align="stretch" role="alert" spacing={4}>
    <Heading size="md">{title}</Heading>
    <Text>{message}</Text>
    <HStack spacing={3}>
      {actions.map(({ label, onClick, isDisabled }, index) => (
        <Button
          key={label}
          colorScheme={index === 0 ? 'brand' : undefined}
          variant={index === 0 ? undefined : 'outline'}
          isDisabled={isDisabled}
          onClick={onClick}
        >
          {label}
        </Button>
      ))}
    </HStack>
  </VStack>
);
