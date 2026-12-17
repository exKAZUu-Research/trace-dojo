import type { SqlStep } from '@/problems/sql/steps/plan';
import type { SqlClause } from '@/sql/execute';

interface ClauseTexts {
  label: string;
  /** What learners do in a step of a problem that shows the SQL. */
  choosing: string;
  /** What learners do in a step of a problem that asks for the SQL. */
  writing: string;
}

const CLAUSE_TEXTS: Record<SqlClause, ClauseTexts> = {
  from: {
    label: 'FROM',
    choosing: 'つながる行を、それぞれの表から 1 行ずつ押しましょう。',
    writing: '問題文の答えに必要な表と、つなぐ条件を選びましょう。',
  },
  where: {
    label: 'WHERE',
    choosing: '条件に合わない行の「取り除く」を押しましょう。',
    writing: '問題文が求める行だけが残るように、条件を作りましょう。',
  },
  groupBy: {
    label: 'GROUP BY',
    choosing: 'この SQL は、どの列でグループにまとめますか？ 正しい列をすべて選びましょう。',
    writing: '問題文の答えを出すには、どの列でグループにまとめますか？ 正しい列をすべて選びましょう。',
  },
  having: {
    label: 'HAVING',
    choosing: '条件に合わないグループの「取り除く」を押しましょう。',
    writing: '問題文が求めるグループだけが残るように、条件を作りましょう。',
  },
  select: {
    label: 'SELECT',
    choosing: '結果に出す列を、SELECT 句の順に押しましょう。集計した値は、自分で計算して入力します。',
    writing: '結果に出す列を、問題文の順に押しましょう。',
  },
  distinct: {
    label: 'DISTINCT',
    choosing: '重複している行の「取り除く」を押して、1 行だけ残しましょう。',
    writing: '',
  },
  orderBy: {
    label: 'ORDER BY',
    choosing: '先頭にくる行から順に押しましょう。',
    writing: '問題文の順番になるように、基準にする列と並べ方を選びましょう。',
  },
  limit: {
    label: 'LIMIT',
    choosing: '取り出されない行の「取り除く」を押しましょう。',
    writing: '問題文が求める行だけを取り出すように、行の数を入力しましょう。',
  },
};

export function clauseTextsOf({ clause }: Pick<SqlStep, 'clause'>): ClauseTexts {
  return CLAUSE_TEXTS[clause];
}
