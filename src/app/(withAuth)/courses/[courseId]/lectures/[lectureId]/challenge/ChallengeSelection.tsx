'use client';

import type { Ref } from 'react';
import type { IconType } from 'react-icons';

import { Button, Heading, Icon, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';

import { formatIcons } from '../formatIcons';

export type ChallengeProblemFormat = 'regular' | 'fillInBlank' | 'bugFix';
interface Props {
  formats?: ChallengeProblemFormat[];
  isPending: boolean;
  onSelect: (format: ChallengeProblemFormat) => void | Promise<void>;
  regularButtonRef?: Ref<HTMLButtonElement>;
}

export const ChallengeSelection: React.FC<Props> = ({
  formats = ['regular', 'fillInBlank', 'bugFix'],
  isPending,
  onSelect,
  regularButtonRef,
}) => (
  <SimpleGrid columns={{ base: 1, md: 3 }} gap={5}>
    {formats.includes('regular') && (
      <Choice
        disabled={isPending}
        title="通常問題"
        description="盤面や変数の実行結果を作る問題です。"
        icon={formatIcons.regular}
        onClick={() => onSelect('regular')}
        buttonRef={regularButtonRef}
      />
    )}
    {formats.includes('fillInBlank') && (
      <Choice
        buttonRef={formats[0] === 'fillInBlank' ? regularButtonRef : undefined}
        disabled={isPending}
        title="穴埋め問題"
        description="プログラムの空欄を埋める問題です。"
        icon={formatIcons.fillInBlank}
        onClick={() => onSelect('fillInBlank')}
      />
    )}
    {formats.includes('bugFix') && (
      <Choice
        buttonRef={formats[0] === 'bugFix' ? regularButtonRef : undefined}
        disabled={isPending}
        title="バグ修正"
        description="プログラムの誤りを見つけて直す問題です。"
        icon={formatIcons.bugFix}
        onClick={() => onSelect('bugFix')}
      />
    )}
  </SimpleGrid>
);

const Choice: React.FC<{
  disabled: boolean;
  title: string;
  description: string;
  icon: IconType;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}> = ({ disabled, title, description, icon, onClick, buttonRef }) => (
  <Button
    ref={buttonRef}
    disabled={disabled}
    height="auto"
    minH="9rem"
    bg="white"
    borderWidth="1px"
    borderColor="gray.200"
    color="gray.800"
    _hover={{ borderColor: 'brand.400', bg: 'brand.50', shadow: 'md' }}
    _focusVisible={{ borderColor: 'brand.500', bg: 'brand.50', boxShadow: 'outline' }}
    justifyContent="start"
    p={6}
    textAlign="left"
    whiteSpace="normal"
    onClick={onClick}
  >
    <VStack align="start" spacing={3}>
      <Icon aria-hidden="true" as={icon} color="brand.500" boxSize={7} />
      <VStack align="start" spacing={2}>
        <Heading size="md">{title}</Heading>
        <Text fontWeight="normal">{description}</Text>
      </VStack>
    </VStack>
  </Button>
);
