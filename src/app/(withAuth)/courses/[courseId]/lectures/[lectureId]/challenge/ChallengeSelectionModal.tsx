'use client';

import { useRef } from 'react';

import {
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Text,
} from '@/infrastructures/useClient/chakra';
import { type ExerciseFormat, exerciseFormats } from '@/problems/courses/manifest';

import { ChallengeSelection, visibleExerciseFormats } from './ChallengeSelection';

interface ChallengeSelectionModalProps {
  formats?: readonly ExerciseFormat[];
  title?: string;
  isOpen: boolean;
  isPending: boolean;
  message?: string;
  messageRole?: 'alert' | 'status';
  onClose: () => void;
  onSelect: (format: ExerciseFormat) => void | Promise<void>;
}

export const ChallengeSelectionModal: React.FC<ChallengeSelectionModalProps> = ({
  formats = exerciseFormats,
  title = 'チャレンジ形式を選択',
  isOpen,
  isPending,
  message,
  messageRole = 'alert',
  onClose,
  onSelect,
}) => {
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const visible = visibleExerciseFormats(formats);
  const size = visible.length <= 1 ? 'md' : visible.length === 2 ? '2xl' : '3xl';

  return (
    <Modal initialFocusRef={initialFocusRef} isOpen={isOpen} onClose={onClose} size={size}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{title}</ModalHeader>
        <ModalCloseButton aria-label="閉じる" />
        <ModalBody pb={6}>
          {message && (
            <Text color={messageRole === 'alert' ? 'red.600' : undefined} mb={4} role={messageRole}>
              {message}
            </Text>
          )}
          <ChallengeSelection
            formats={visible}
            isPending={isPending}
            onSelect={onSelect}
            firstChoiceRef={initialFocusRef}
          />
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
