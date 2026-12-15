'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { Button, Text, VStack } from '@/infrastructures/useClient/chakra';

import type { ChallengeProblemFormat } from './ChallengeSelection';
import { ChallengeSelectionModal } from './ChallengeSelectionModal';

interface ChallengeModeButtonProps {
  /** The challenge page, which receives the chosen format as its `format` query parameter. */
  challengePath: string;
  formats?: readonly ChallengeProblemFormat[];
  note?: string;
}

export const ChallengeModeButton: React.FC<ChallengeModeButtonProps> = ({ challengePath, formats, note }) => {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);

  const select = (format: ChallengeProblemFormat): void => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    router.push(`${challengePath}?format=${format}`);
  };

  return (
    <>
      <VStack align="start" pt={4} spacing={1}>
        <Button colorScheme="brand" onClick={() => setIsOpen(true)}>
          チャレンジモード（任意）
        </Button>
        {note && (
          <Text color="gray.600" fontSize="sm">
            {note}
          </Text>
        )}
      </VStack>
      <ChallengeSelectionModal
        isOpen={isOpen}
        formats={formats}
        isPending={isPending}
        onClose={() => {
          pendingRef.current = false;
          setIsOpen(false);
          setIsPending(false);
        }}
        onSelect={select}
      />
    </>
  );
};
