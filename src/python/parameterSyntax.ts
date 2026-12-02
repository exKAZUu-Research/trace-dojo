import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, sourceDiagnostic } from '../interpreter/diagnostics';
import type { Parameter } from './ast';
import { namedChildren, rowOf } from './convertNodes';

interface ParameterSite {
  node: Node;
  name: Node;
  kind: Parameter['kind'];
}

interface ParameterProblem {
  node: Node;
  message: string;
}

export function parameterSyntaxError(node: Node): ParameterProblem | undefined {
  if (node.hasError) return undefined;
  const sites = readParameters(node);
  return Array.isArray(sites) ? undefined : sites;
}

export function parameterSites(node: Node): ParameterSite[] {
  const sites = readParameters(node);
  if (Array.isArray(sites)) return sites;
  throw new CompileError([sourceDiagnostic(rowOf(sites.node), sites.node.startIndex, sites.message)]);
}

function readParameters(node: Node): ParameterSite[] | ParameterProblem {
  const parameters = new ParameterList();
  for (const child of namedChildren(node)) {
    const message = parameters.add(child);
    if (message) return { node: child, message };
  }
  if (parameters.needsKeywordParameter()) return { node, message: '* の後には、名前で渡す引数が必要です。' };
  return parameters.sites;
}

class ParameterList {
  readonly sites: ParameterSite[] = [];
  private keywordOnly = false;
  private sawDefault = false;

  add(child: Node): string | undefined {
    if (child.type === 'positional_separator') return this.markPositionalOnly();
    if (child.type === 'keyword_separator') return this.startKeywordOnly();
    if (child.type === 'tuple_pattern') return 'Python 3 では、引数を ( ) で分解して受け取ることはできません。';
    if (this.sites.at(-1)?.kind === 'varKeywords') return '** を付けた引数の後には、引数を書けません。';
    const parameter = parameterSite(child, this.keywordOnly);
    this.sites.push(parameter);
    if (parameter.kind === 'varArgs') return this.startKeywordOnly();
    if (parameter.kind === 'positional') {
      const hasDefault = child.childForFieldName('value') !== null;
      if (this.sawDefault && !hasDefault)
        return 'デフォルト値のない引数は、デフォルト値のある引数より前に書いてください。';
      this.sawDefault ||= hasDefault;
    }
    return undefined;
  }

  needsKeywordParameter(): boolean {
    return (
      this.keywordOnly &&
      !this.sites.some((parameter) => parameter.kind === 'keywordOnly' || parameter.kind === 'varArgs')
    );
  }

  private markPositionalOnly(): string | undefined {
    if (this.sites.length === 0) return '/ の前には引数が1つ以上必要です。';
    if (this.keywordOnly || this.sites.some((parameter) => parameter.kind === 'positionalOnly'))
      return '/ は * より前に1回だけ書けます。';
    for (const parameter of this.sites) parameter.kind = 'positionalOnly';
    return undefined;
  }

  private startKeywordOnly(): string | undefined {
    if (this.keywordOnly) return '* は1回しか書けません。';
    this.keywordOnly = true;
    return undefined;
  }
}

function parameterSite(child: Node, keywordOnly: boolean): ParameterSite {
  const target = ['identifier', 'list_splat_pattern', 'dictionary_splat_pattern'].includes(child.type)
    ? child
    : (child.childForFieldName('name') ?? namedChildren(child)[0]);
  let kind: Parameter['kind'] = keywordOnly ? 'keywordOnly' : 'positional';
  let name = target;
  if (target.type === 'list_splat_pattern' || target.type === 'dictionary_splat_pattern') {
    kind = target.type === 'list_splat_pattern' ? 'varArgs' : 'varKeywords';
    name = namedChildren(target)[0];
  }
  return { node: child, name, kind };
}
