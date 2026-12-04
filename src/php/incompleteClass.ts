import { activeFunctionName } from './calls';
import { throwError, warn } from './errors';
import type { PhpObject } from './values';
import { Ref } from './values';

export function incompleteObject(object: PhpObject): boolean {
  return object.cls.name === '__PHP_Incomplete_Class';
}

export function incompleteMessage(
  object: PhpObject,
  action: 'access a property' | 'modify a property' | 'call a method'
): string {
  const slot = object.props.get('__PHP_Incomplete_Class_Name');
  const name = slot instanceof Ref ? slot.v : slot;
  return `The script tried to ${action} on an incomplete object. Please ensure that the class definition "${typeof name === 'string' ? name : ''}" of the object you are trying to operate on was loaded _before_ unserialize() gets called or provide an autoloader to load the class definition`;
}

export function warnIncompleteProperty(object: PhpObject, functionName = activeFunctionName()): void {
  warn(`${functionName}(): ${incompleteMessage(object, 'access a property')}`);
}

export function rejectIncomplete(object: PhpObject, action: 'modify a property' | 'call a method'): void {
  if (incompleteObject(object)) throwError('Error', incompleteMessage(object, action));
}
