import type { SqlStep, SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlProblem } from '@/problems/sql/types';
import type { SqlClause } from '@/sql/execute';

interface ClauseTexts {
  label: string;
  /** What the clause does. */
  description: string;
  /** What learners do in a step of a problem that shows the SQL. */
  choosing: string;
  /** What learners do in a step of a problem that asks for the SQL. */
  writing: string;
}

const CLAUSE_TEXTS: Record<SqlClause, ClauseTexts> = {
  from: {
    label: 'FROM',
    description: 'FROM 句の JOIN が、条件に合う行どうしをつなぎます。',
    choosing: 'つながる行を、それぞれの表から 1 行ずつ押しましょう。つないだ行は下の表に入ります。',
    writing: 'つなぐ表と、つなぐ条件を選びましょう。',
  },
  where: {
    label: 'WHERE',
    description: 'WHERE 句が、条件に合う行だけを残します。',
    choosing: '条件に合わない行の「取り除く」を押しましょう。',
    writing: '残す行の条件を作りましょう。',
  },
  groupBy: {
    label: 'GROUP BY',
    description: '選んだ列の値が同じ行が、1 つのグループ（同じ色）になります。',
    choosing: 'どの列でグループにまとめますか？ 列を押して選びましょう。',
    writing: 'どの列でグループにまとめますか？ 列を押して選びましょう。',
  },
  having: {
    label: 'HAVING',
    description: 'HAVING 句が、条件に合うグループだけを残します。',
    choosing: '条件に合わないグループの「取り除く」を押しましょう。',
    writing: '残すグループの条件を作りましょう。',
  },
  select: {
    label: 'SELECT',
    description: 'SELECT 句が、結果に出す列を決めます。グループがあれば、1 つのグループが 1 行になります。',
    choosing: '結果に出す列を、SELECT 句の順に押しましょう。集計した値は、自分で計算して入力します。',
    writing: '結果に出す列を、問題文の順に押しましょう。',
  },
  distinct: {
    label: 'DISTINCT',
    description: 'DISTINCT が、同じ内容の行を 1 行だけ残します。',
    choosing: '重複している行の「取り除く」を押して、1 行だけ残しましょう。',
    writing: '',
  },
  orderBy: {
    label: 'ORDER BY',
    description: 'ORDER BY 句が、行を並べ替えます。',
    choosing: '先頭にくる行から順に押しましょう。',
    writing: '並べ替えの基準にする列と、順番を選びましょう。',
  },
  limit: {
    label: 'LIMIT',
    description: 'LIMIT と OFFSET が、取り出す行の数を絞ります。',
    choosing: '取り出されない行の「取り除く」を押しましょう。',
    writing: '取り出す行の数を入力しましょう。',
  },
};

/** The step after the clauses of a problem that shows the SQL, which asks what the problem itself asks. */
export const CHOICE_TEXTS = {
  label: '表を選ぶ',
  description: 'ここまでのステップで作った最後の表と、見比べましょう。',
  choosing: 'SQL が返す表を選びましょう。',
};

export function stepLabelsOf({ steps }: SqlStepPlan, kind: SqlProblem['kind']): string[] {
  const labels = steps.map((step) => clauseTextsOf(step).label);
  return kind === 'chooseTable' ? [...labels, CHOICE_TEXTS.label] : labels;
}

export function clauseTextsOf({ clause }: Pick<SqlStep, 'clause'>): ClauseTexts {
  return CLAUSE_TEXTS[clause];
}
