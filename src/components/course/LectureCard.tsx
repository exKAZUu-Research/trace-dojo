'use client';

import { MdOutlineVerified, MdVerified } from 'react-icons/md';

import {
  Box,
  Button,
  Card,
  CardBody,
  CardHeader,
  Heading,
  HStack,
  Icon,
  Link,
  Progress,
  Spacer,
  Text,
  VStack,
} from '@/infrastructures/useClient/chakra';

interface Props {
  lectureIndex: number;
  problemCount: number;
  completedProblemCount: number;
  href: string;
  isDisabled?: boolean;
}

/** A course page's card that shows how much of a lecture is solved. */
export const LectureCard: React.FC<Props> = ({
  lectureIndex,
  problemCount,
  completedProblemCount,
  href,
  isDisabled = false,
}) => {
  const isLectureCompleted = completedProblemCount >= problemCount;
  return (
    <Card p={2}>
      <CardHeader as={HStack} gap={3}>
        <Icon
          as={isLectureCompleted ? MdVerified : MdOutlineVerified}
          color={isLectureCompleted ? 'brand.500' : 'gray.200'}
          fontSize="3xl"
          mx="-0.125em"
        />
        <Heading size="md">第{lectureIndex + 1}回</Heading>
        <Spacer />
        <Link href={isDisabled ? '#' : href}>
          <Button colorScheme="brand" isDisabled={isDisabled} mt={4}>
            課題を解く
          </Button>
        </Link>
      </CardHeader>

      <CardBody align="stretch" as={VStack}>
        {isDisabled && (
          <Text color="red.500" fontSize="sm">
            第{lectureIndex + 1}回の配布資料のURLから問題を一度開くと、ボタンが有効になります。
          </Text>
        )}
        <Progress
          colorScheme="brand"
          max={problemCount}
          rounded="sm"
          size="sm"
          title={`${completedProblemCount}/${problemCount} 問題完了`}
          value={completedProblemCount}
        />
        <Box textAlign="right">
          解答状況: {completedProblemCount}/{problemCount} 問 (
          {Math.round((completedProblemCount / problemCount) * 100)}%)
        </Box>
      </CardBody>
    </Card>
  );
};
