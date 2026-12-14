import { type Type, typeName } from '../types';

/** An id for each program template and enumeration, which a key names since several may share one name. */
const declarationIds = new WeakMap<object, number>();
let nextDeclarationId = 0;

function declarationId(declaration: object): number {
  let id = declarationIds.get(declaration);
  if (id === undefined) {
    id = nextDeclarationId++;
    declarationIds.set(declaration, id);
  }
  return id;
}

/** A key that tells template arguments apart, including different classes with the same name. */
export function typeKey(type: Type): string {
  switch (type.kind) {
    case 'class': {
      return `${type.cls.name}#${type.cls.id}${type.isConst ? ' const' : ''}`;
    }
    case 'pointer': {
      return `${typeKey(type.to)}*${type.isConst ? ' const' : ''}`;
    }
    case 'reference': {
      return `${typeKey(type.to)}${type.isRvalue ? '&&' : '&'}`;
    }
    case 'array': {
      return `${typeKey(type.of)}[${type.length ?? ''}]`;
    }
    case 'memberPointer': {
      return `${typeKey(type.to)} ${type.cls.name}#${type.cls.id}::*${type.isConst ? ' const' : ''}`;
    }
    case 'void': {
      return type.template?.program ? `${typeName(type)}#${declarationId(type.template.program)}` : typeName(type);
    }
    case 'int': {
      return type.enumeration ? `${typeName(type)}#${declarationId(type.enumeration)}` : typeName(type);
    }
    case 'function': {
      const params = [...type.params.map(typeKey), ...(type.isVariadic ? ['...'] : [])].join(', ');
      return `${typeKey(type.ret)}(${params})${type.isConstMember ? ' const' : ''}`;
    }
    default: {
      return typeName(type);
    }
  }
}
