import type { MyAuthorizedNextPageOrLayout } from '@/app/utils/withAuth';
import { withAuthorizationOnServer } from '@/app/utils/withAuth';
import { isInLearningPeriod } from '@/learningPeriod';

import { db } from '../../../../../infrastructures/database';
import { logger } from '../../../../../infrastructures/pino';
import { Box, Heading, Table, Tbody, Td, Th, Thead, Tr, VStack } from '../../../../../infrastructures/useClient/chakra';
import type { ProblemId } from '../../../../../problems/problemData';
import { getLecture } from '../../../../../problems/problemData';
import { getEmailFromSession } from '../../../../../utils/session';
import { dayjs } from '../../../../utils/dayjs';

interface UserProblemInfo {
  userId: string;
  email?: string;
  courseId: string;
  lectureIndex: number;
  problemId: string;
  completedAt: Date | null;
  elapsedMilliseconds: number;
  incorrectSubmissionCount: number;
}

const StatisticsPage: MyAuthorizedNextPageOrLayout<{ problemId: ProblemId }> = async ({ params }) => {
  const userInfos = await fetchUserProblemInfo(params.problemId);

  return (
    <VStack align="stretch" spacing={6}>
      <Heading as="h1">問題: {params.problemId}</Heading>
      <Box overflowX="auto">
        <Table size="sm">
          <Thead>
            <Tr>
              <Th>ユーザーID</Th>
              <Th>Email</Th>
              <Th>コース</Th>
              <Th>講義</Th>
              <Th>完了日時</Th>
              <Th>所要時間</Th>
              <Th>不正解回数</Th>
            </Tr>
          </Thead>
          <Tbody>
            {userInfos.map((info) => (
              <Tr key={info.userId}>
                <Td>{info.userId}</Td>
                <Td>{info.email || 'N/A'}</Td>
                <Td>{info.courseId}</Td>
                <Td>{info.lectureIndex + 1}</Td>
                <Td>{info.completedAt ? dayjs(info.completedAt).format('YYYY-MM-DD HH:mm:ss') : '未完了'}</Td>
                <Td>{info.elapsedMilliseconds ? dayjs.duration(info.elapsedMilliseconds).humanize() : 'N/A'}</Td>
                <Td>{info.incorrectSubmissionCount}</Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Box>
    </VStack>
  );
};

// code-gauge-allow duplicateLines -- The statistics page and the score script build similar session queries but filter and select differently.
async function fetchUserProblemInfo(problemId: ProblemId): Promise<UserProblemInfo[]> {
  try {
    const allSessions = await db.query.problemSessions.findMany({
      where: {
        problemId,
        completedAt: { isNotNull: true },
        submissions: { isCorrect: true },
      },
      orderBy: {
        completedAt: 'asc',
      },
      with: {
        submissions: { where: { isCorrect: false }, columns: { id: true } },
      },
    });
    const sessions = allSessions.filter((session) => isInLearningPeriod(session));

    return await Promise.all(
      sessions
        .filter((session, index) => sessions.findIndex((candidate) => candidate.userId === session.userId) === index)
        .map(async (session) => ({
          userId: session.userId,
          email: await getEmailFromSession(session.userId),
          courseId: session.courseId,
          lectureIndex: getLectureIndex(session.courseId, session.lectureId),
          problemId: session.problemId,
          completedAt: session.completedAt,
          elapsedMilliseconds: session.elapsedMilliseconds,
          incorrectSubmissionCount: session.submissions.length,
        }))
    );
  } catch (error) {
    logger.error(`Failed to fetch user problem info for ${problemId}: %o`, error as object);
    return [];
  }
}

function getLectureIndex(courseId: string, lectureId: string): number {
  const lecture = getLecture(courseId, lectureId);
  if (lecture) return lecture.index;
  logger.warn(`Lecture (${lectureId}) not found in course (${courseId}).`);
  return -1;
}

export default withAuthorizationOnServer(StatisticsPage, { admin: true });
