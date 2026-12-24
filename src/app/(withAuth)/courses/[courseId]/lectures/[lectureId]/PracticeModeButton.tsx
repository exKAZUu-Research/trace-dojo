'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { Button } from '@/infrastructures/useClient/chakra';
import type { ExerciseFormat } from '@/problems/courses/manifest';

import { visibleExerciseFormats } from './challenge/ChallengeSelection';
import { ChallengeSelectionModal } from './challenge/ChallengeSelectionModal';

interface PracticeModeButtonProps {
  courseId: string;
  lectureId: string;
  formats: readonly ExerciseFormat[];
}

export const PracticeModeButton: React.FC<PracticeModeButtonProps> = ({ courseId, lectureId, formats }) => {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);
  const visible = visibleExerciseFormats(formats);

  if (visible.length === 0) return;
  if (visible.length === 1) {
    return (
      <Button
        alignSelf="start"
        as={NextLinkWithoutPrefetch}
        colorScheme="brand"
        href={`/courses/${courseId}/lectures/${lectureId}/practice`}
      >
        練習する（成績に影響しません）
      </Button>
    );
  }

  const select = (format: ExerciseFormat): void => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    router.push(`/courses/${courseId}/lectures/${lectureId}/practice?format=${format}`);
  };

  return (
    <>
      <Button alignSelf="start" colorScheme="brand" onClick={() => setIsOpen(true)}>
        練習する（成績に影響しません）
      </Button>
      <ChallengeSelectionModal
        title="練習形式を選択"
        formats={visible}
        isOpen={isOpen}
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
