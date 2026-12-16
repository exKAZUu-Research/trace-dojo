'use client';

import type { Ref } from 'react';
import type { IconType } from 'react-icons';

import { Button, Heading, Icon, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';
import { type ExerciseFormat, exerciseFormats } from '@/problems/courses/manifest';

import { formatIcons } from '../formatIcons';

export type ChallengeProblemFormat = ExerciseFormat;

const choices: Record<ExerciseFormat, { title: string; description: string }> = {
  regular: { title: '通常問題', description: '盤面や変数の実行結果を作る問題です。' },
  fillInBlank: { title: '穴埋め問題', description: 'プログラムの空欄を埋める問題です。' },
  bugFix: { title: 'バグ修正', description: 'プログラムの誤りを見つけて直す問題です。' },
};

interface Props {
  formats?: readonly ExerciseFormat[];
  isPending: boolean;
  onSelect: (format: ExerciseFormat) => void | Promise<void>;
  firstChoiceRef?: Ref<HTMLButtonElement>;
}

export const ChallengeSelection: React.FC<Props> = ({
  formats = exerciseFormats,
  isPending,
  onSelect,
  firstChoiceRef,
}) => {
  const visible = visibleExerciseFormats(formats);
  return (
    <SimpleGrid columns={{ base: 1, md: Math.max(1, visible.length) }} gap={5}>
      {visible.map((format, index) => (
        <Choice
          key={format}
          disabled={isPending}
          title={choices[format].title}
          description={choices[format].description}
          icon={formatIcons[format]}
          onClick={() => onSelect(format)}
          buttonRef={index === 0 ? firstChoiceRef : undefined}
        />
      ))}
    </SimpleGrid>
  );
};

export function visibleExerciseFormats(formats: readonly ExerciseFormat[]): ExerciseFormat[] {
  return exerciseFormats.filter((format) => formats.includes(format));
}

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
