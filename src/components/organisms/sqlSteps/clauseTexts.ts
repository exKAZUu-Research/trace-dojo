import type { SqlStep } from '@/problems/sql/steps/plan';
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
    description: 'FROM 句の JOIN が、条件に合う行どうしをつないで 1 つの表にします。',
    choosing: 'それぞれの表から、つながる行を 1 行ずつ押しましょう。すべての表で選ぶと、つないだ行が下の表に入ります。',
    writing: '元になる表と、つなぐ表、つなぐ条件を選びましょう。',
  },
  where: {
    label: 'WHERE',
    description: 'WHERE 句が、条件に合わない行を取り除きます。',
    choosing: 'WHERE 句の条件に合わない行を押して、取り除きましょう。',
    writing: '列・比較のしかた・値を組み合わせて、残す行の条件を作りましょう。',
  },
  groupBy: {
    label: 'GROUP BY',
    description:
      'GROUP BY 句が、指定した列の値が同じ行を 1 つのグループにまとめます。同じ色の行が 1 つのグループです。',
    choosing: 'グループの基準にする列を選びましょう。値が同じ行が、同じ色のグループにまとまります。',
    writing: 'グループの基準にする列を選びましょう。値が同じ行が、同じ色のグループにまとまります。',
  },
  having: {
    label: 'HAVING',
    description: 'HAVING 句が、条件に合わないグループを取り除きます。',
    choosing: 'HAVING 句の条件に合わないグループを押して、取り除きましょう。',
    writing: '集計や列・比較のしかた・値を組み合わせて、残すグループの条件を作りましょう。',
  },
  select: {
    label: 'SELECT',
    description: 'SELECT 句が、取り出す列を選びます。グループがあるときは、グループごとに 1 行にまとめます。',
    choosing: 'SELECT 句のとおりに列の部品を並べましょう。集計した値は、自分で計算して入力します。',
    writing: '取り出す列の部品を、問題文の順に並べましょう。',
  },
  distinct: {
    label: 'DISTINCT',
    description: 'DISTINCT が、すべての列の値が同じ行を 1 行だけ残して取り除きます。',
    choosing: '重複している行を押して、同じ値の行が 1 行だけ残るようにしましょう。',
    writing: '',
  },
  orderBy: {
    label: 'ORDER BY',
    description: 'ORDER BY 句が、行を並べ替えます。',
    choosing: 'ORDER BY 句の順になるように、先頭にくる行から順に押しましょう。',
    writing: '並べ替えの基準にする列と、順番を選びましょう。',
  },
  limit: {
    label: 'LIMIT',
    description: 'LIMIT や OFFSET が、取り出す行の数を絞ります。',
    choosing: '取り出されない行を押して、取り除きましょう。',
    writing: '取り出す行の数と、必要なら先頭から読み飛ばす行の数を入力しましょう。',
  },
};

export function clauseTextsOf({ clause }: Pick<SqlStep, 'clause'>): ClauseTexts {
  return CLAUSE_TEXTS[clause];
}
