import { LinkCard } from '@/components/molecules/LinkCard';
import { SimpleGrid } from '@/infrastructures/useClient/chakra';

interface Props {
  courses: { href: string; name: string }[];
}

export const CourseCardGrid: React.FC<Props> = ({ courses }) => (
  <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
    {courses.map(({ href, name }) => (
      <LinkCard key={href} href={href} title={name} />
    ))}
  </SimpleGrid>
);
