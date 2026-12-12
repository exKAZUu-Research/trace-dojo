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

import { type ChallengeProblemFormat, ChallengeSelection } from './ChallengeSelection';

interface ChallengeSelectionModalProps {
  formats?: ChallengeProblemFormat[];
  mode?: 'practice' | 'challenge';
  isOpen: boolean;
  isPending: boolean;
  message?: string;
  messageRole?: 'alert' | 'status';
  onClose: () => void;
  onSelect: (format: ChallengeProblemFormat) => void | Promise<void>;
}

export const ChallengeSelectionModal: React.FC<ChallengeSelectionModalProps> = ({
  isOpen,
  formats,
  mode = 'challenge',
  isPending,
  message,
  messageRole = 'alert',
  onClose,
  onSelect,
}) => {
  const initialFocusRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal initialFocusRef={initialFocusRef} isOpen={isOpen} onClose={onClose} size="3xl">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{mode === 'practice' ? '練習形式を選択' : 'チャレンジ形式を選択'}</ModalHeader>
        <ModalCloseButton aria-label="閉じる" />
        <ModalBody pb={6}>
          {message && (
            <Text color={messageRole === 'alert' ? 'red.600' : undefined} mb={4} role={messageRole}>
              {message}
            </Text>
          )}
          <ChallengeSelection
            formats={formats}
            isPending={isPending}
            onSelect={onSelect}
            regularButtonRef={initialFocusRef}
          />
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
