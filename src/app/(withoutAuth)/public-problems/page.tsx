import type { Metadata, NextPage } from 'next';

import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import {
  Card,
  CardBody,
  CardHeader,
  Heading,
  Link,
  List,
  ListItem,
  SimpleGrid,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';
import { publicCourses, type PublicProblem } from '@/problems/publicProblems';

export const metadata: Metadata = { title: '公開問題' };

const PublicProblemsPage: NextPage = () => (
  <VStack align="stretch" spacing={10}>
    <VStack align="stretch" spacing={3}>
      <Heading as="h1">公開問題（Python）</Heading>
      <Text>ログインせずに解けますが、結果は記録されません。</Text>
    </VStack>

    {publicCourses.map(({ courseId, name, lectures }) => (
      <VStack key={courseId} align="stretch" spacing={4}>
        <Heading as="h2" size="lg">
          {name}
        </Heading>
        <SimpleGrid columnGap={4} columns={{ base: 1, lg: 2 }} rowGap={6}>
          {lectures.map(({ regularProblems, challengeProblems }, lectureIndex) => (
            <Card key={lectureIndex}>
              <CardHeader pb={0}>
                <Heading as="h3" size="md">
                  第{lectureIndex + 1}回
                </Heading>
              </CardHeader>
              <CardBody as={SimpleGrid} columns={{ base: 1, sm: 2 }} gap={4}>
                <ProblemList label="通常問題" problems={regularProblems} />
                <ProblemList label="チャレンジ問題" problems={challengeProblems} />
              </CardBody>
            </Card>
          ))}
        </SimpleGrid>
      </VStack>
    ))}
  </VStack>
);

const ProblemList: React.FC<{ label: string; problems: PublicProblem[] }> = ({ label, problems }) => (
  <VStack align="stretch" spacing={2}>
    <Heading as="h4" size="sm">
      {label}
    </Heading>
    <List spacing={1}>
      {problems.map(({ id, title }) => (
        <ListItem key={id}>
          <Link as={NextLinkWithoutPrefetch} color="brand.600" href={`/public-problems/python/${id}`}>
            {title}
          </Link>
        </ListItem>
      ))}
    </List>
  </VStack>
);

export default PublicProblemsPage;
