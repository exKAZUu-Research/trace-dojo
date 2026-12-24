'use client';

import { useId, useState } from 'react';
import { FaJava, FaJsSquare, FaPhp, FaPython, FaRust } from 'react-icons/fa';
import { SiC, SiDart, SiGnubash, SiGo, SiHaskell, SiKotlin, SiRuby, SiTypescript, SiZig } from 'react-icons/si';

import { CourseCardGrid } from '@/components/course/CourseCardGrid';
import { Flex, HStack, Icon, VisuallyHiddenInput } from '@/infrastructures/useClient/chakra';
import type { CourseManifest } from '@/problems/courses/manifest';

type Language = CourseManifest['language'];
const languages = {
  java: { label: 'Java', icon: FaJava },
  javascript: { label: 'JavaScript', icon: FaJsSquare },
  python: { label: 'Python', icon: FaPython },
  rust: { label: 'Rust', icon: FaRust },
  typescript: { label: 'TypeScript', icon: SiTypescript },
  kotlin: { label: 'Kotlin', icon: SiKotlin },
  php: { label: 'PHP', icon: FaPhp },
  haskell: { label: 'Haskell', icon: SiHaskell },
  bash: { label: 'Bash', icon: SiGnubash },
  c: { label: 'C', icon: SiC },
  ruby: { label: 'Ruby', icon: SiRuby },
  dart: { label: 'Dart', icon: SiDart },
  zig: { label: 'Zig', icon: SiZig },
  go: { label: 'Go', icon: SiGo },
} satisfies Record<Language, { label: string; icon: typeof FaJava }>;

interface Props {
  courses: readonly { id: string; title: string; language: Language }[];
}

export const CourseList: React.FC<Props> = ({ courses }) => {
  const groupName = useId();
  const [selection, setSelection] = useState('all');
  const available = Object.entries(languages).filter(([language]) =>
    courses.some((course) => course.language === language)
  );
  const selectedLanguage = available.some(([language]) => language === selection) ? selection : 'all';
  const choices = [['all', { label: 'すべて', icon: undefined }], ...available] as const;
  return (
    <>
      {available.length > 1 && (
        <Flex aria-label="プログラミング言語" gap={2} role="radiogroup" wrap="wrap">
          {choices.map(([value, { label, icon }]) => {
            const checked = selectedLanguage === value;
            return (
              <HStack
                key={value}
                as="label"
                bg={checked ? 'brand.50' : 'white'}
                borderColor={checked ? 'brand.500' : 'gray.300'}
                borderWidth="1px"
                color={checked ? 'brand.700' : 'gray.800'}
                cursor="pointer"
                fontWeight={checked ? 'bold' : 'normal'}
                px={4}
                py={2}
                rounded="md"
                _focusWithin={{ boxShadow: 'outline' }}
                _hover={{ borderColor: 'brand.400' }}
              >
                <VisuallyHiddenInput
                  checked={checked}
                  name={groupName}
                  type="radio"
                  value={value}
                  onChange={() => setSelection(value)}
                />
                {icon && <Icon aria-hidden as={icon} />}
                <span>{label}</span>
              </HStack>
            );
          })}
        </Flex>
      )}

      <CourseCardGrid
        courses={courses
          .filter(({ language }) => selectedLanguage === 'all' || selectedLanguage === language)
          .map(({ id, title }) => ({ href: `/courses/${id}`, name: title }))}
      />
    </>
  );
};
