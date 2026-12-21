'use client';

import { useId, useState } from 'react';
import { FaJava, FaJsSquare } from 'react-icons/fa';
import { TbBrandCSharp } from 'react-icons/tb';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import {
  Card,
  Flex,
  Heading,
  HStack,
  Icon,
  LinkBox,
  LinkOverlay,
  SimpleGrid,
  VisuallyHiddenInput,
} from '@/infrastructures/useClient/chakra';
import type { CourseManifest } from '@/problems/courses/manifest';

type Language = CourseManifest['language'];
const languages = {
  java: { label: 'Java', icon: FaJava },
  javascript: { label: 'JavaScript', icon: FaJsSquare },
  csharp: { label: 'C#', icon: TbBrandCSharp },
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

      <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
        {courses
          .filter(({ language }) => selectedLanguage === 'all' || selectedLanguage === language)
          .map(({ id, title }) => (
            <LinkBox
              key={id}
              _hover={{ shadow: 'md' }}
              as={Card}
              p={6}
              transitionDuration="normal"
              transitionProperty="box-shadow"
            >
              <Heading as="h3" size="md">
                <LinkOverlay passHref as={NextLinkWithoutPrefetch} href={`/courses/${id}`}>
                  {title}
                </LinkOverlay>
              </Heading>
            </LinkBox>
          ))}
      </SimpleGrid>
    </>
  );
};
