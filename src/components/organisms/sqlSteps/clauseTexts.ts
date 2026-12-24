import type { SqlStepClause } from '@/problems/sql/steps/columns';
import type { NamedQueryKind } from '@/problems/sql/steps/namedQuery';
import type { SqlStep } from '@/problems/sql/steps/plan';
import type { SqlDialectName } from '@/sql/dialects';

interface ClauseTexts {
  label: string;
  /** What learners do in a step of a problem that shows the SQL. */
  choosing: string;
  /** What learners do in a step of a problem that asks for the SQL. */
  writing: string;
}

const CLAUSE_TEXTS: Record<SqlStepClause, ClauseTexts> = {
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
  targets: {
    label: 'WHERE',
    choosing: 'WHERE 句の条件に合う行はどれですか？ 正しい行をすべて選びましょう。',
    writing: '問題文が求める行だけが選ばれるように、条件を作りましょう。',
  },
  set: {
    label: 'SET',
    choosing: '選ばれた行は、SET 句でどの値になりますか？ 新しい値を入力しましょう。',
    writing: '選ばれた行が問題文のとおりになるように、書き換える列と値を選びましょう。',
  },
  delete: {
    label: 'DELETE',
    choosing: '削除される行の「取り除く」を押しましょう。',
    writing: '選んだ行を、問題文のとおりにするにはどの文にしますか？ 正しいほうを選びましょう。',
  },
  firstSelect: {
    label: 'SELECT（1つ目）',
    choosing: '1つ目の SELECT が取り出す列を、SELECT 句の順に押しましょう。',
    writing: '1つ目の SELECT で、問題文の答えに使う表と列を選びましょう。',
  },
  secondSelect: {
    label: 'SELECT（2つ目）',
    choosing: '2つ目の SELECT が取り出す列を、SELECT 句の順に押しましょう。',
    writing: '2つ目の SELECT で、組み合わせる表と列を選びましょう。',
  },
  exists: {
    label: 'WHERE EXISTS',
    choosing: '副問い合わせの結果に、つながる行がない行の「取り除く」を押しましょう。',
    writing: '副問い合わせの結果につながる行がある行だけが残るように、つなぐ列を選びましょう。',
  },
  partitionBy: {
    label: 'PARTITION BY',
    choosing: 'ウィンドウ関数は、どの列で行をグループに分けますか？ 正しい列をすべて選びましょう。',
    writing: '問題文の「同じ〜の中で」に合うように、ウィンドウ関数が行をグループに分ける列を選びましょう。',
  },
  windowOrder: {
    label: 'OVER の ORDER BY',
    choosing: 'ウィンドウ関数は、行をどの順に見ますか？ グループの中で見る順に、行を選びましょう。',
    writing: 'ウィンドウ関数が行を見る順番を、並べ替えの列と向きで決めましょう。',
  },
  endTransaction: {
    label: 'COMMIT／ROLLBACK',
    choosing: 'この SQL は、変更を確定しますか、取り消しますか？ 正しいほうを選びましょう。',
    writing: '問題文のとおりに、変更を確定するか取り消すかを選びましょう。',
  },
  setOperation: {
    label: '集合演算',
    choosing: 'この SQL は、2つの結果をどう組み合わせますか？ 結果に入る行を、すべて「加える」で加えましょう。',
    writing: '問題文の答えになるように、2つの結果の組み合わせ方を選びましょう。',
  },
};

const PART_LABELS: Record<NamedQueryKind, string> = {
  with: 'WITH',
  view: 'VIEW',
  from: '副問い合わせ',
  scalar: '副問い合わせ',
  exists: '副問い合わせ',
};

export function clauseTextsOf(
  { clause, part }: Pick<SqlStep, 'clause' | 'part'>,
  dialect: SqlDialectName
): ClauseTexts {
  const texts =
    clause === 'limit' && dialect === 'oracle' ? { ...CLAUSE_TEXTS.limit, label: 'FETCH' } : CLAUSE_TEXTS[clause];
  return part ? { ...texts, label: `${texts.label}（${PART_LABELS[part]}）` } : texts;
}
