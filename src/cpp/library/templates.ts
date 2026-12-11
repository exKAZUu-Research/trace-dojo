import { type Type, typeName } from '../types';

const programTemplateIds = new WeakMap<object, number>();
let nextProgramTemplateId = 0;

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
      if (!type.template?.program) return typeName(type);
      // Program templates of one name may be declared in different classes or functions.
      let id = programTemplateIds.get(type.template.program);
      if (id === undefined) {
        id = nextProgramTemplateId++;
        programTemplateIds.set(type.template.program, id);
      }
      return `${typeName(type)}#${id}`;
    }
    default: {
      return typeName(type);
    }
  }
}
