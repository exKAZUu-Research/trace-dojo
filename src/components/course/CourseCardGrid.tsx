import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { Card, Heading, LinkBox, LinkOverlay, SimpleGrid } from '@/infrastructures/useClient/chakra';

interface Props {
  courses: { href: string; name: string }[];
}

export const CourseCardGrid: React.FC<Props> = ({ courses }) => (
  <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
    {courses.map(({ href, name }) => (
      <LinkBox
        key={href}
        _hover={{ shadow: 'md' }}
        as={Card}
        p={6}
        transitionDuration="normal"
        transitionProperty="box-shadow"
      >
        <Heading as="h3" size="md">
          <LinkOverlay passHref as={NextLinkWithoutPrefetch} href={href}>
            {name}
          </LinkOverlay>
        </Heading>
      </LinkBox>
    ))}
  </SimpleGrid>
);
