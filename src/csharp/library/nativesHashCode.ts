/**
 * `System.HashCode`. .NET seeds it per process, so programs rely only on equal values combining to equal hashes; adding
 * values one by one gives the hash that `Combine` gives them, as in .NET.
 */
import { defineNatives } from '../natives';
import { hashOf } from '../objects';
import type { CsStruct, Value } from '../values';
import { equalityOf } from './nativesCollections';
import { evaluatorOf, fail } from './support';

const HASH_CODE = 'System.HashCode';
const SEED = 17;

function addHash(hash: number, valueHash: number): number {
  // oxlint-disable-next-line unicorn/prefer-math-trunc -- `| 0` wraps to 32 bits, which Math.trunc does not.
  return (Math.imul(hash, 31) + valueHash) | 0;
}

// The struct keeps the hash so far as its native state, a number, which copying the struct shares safely.
const hashSoFar = (receiver: Value): number => ((receiver as CsStruct).native as number | undefined) ?? SEED;

defineNatives({
  [`${HASH_CODE}.Combine`]: (call, _receiver, args) => {
    let hash = SEED;
    for (const value of args as Value[]) hash = addHash(hash, hashOf(evaluatorOf(call), value, call.frame));
    return hash;
  },
  [`${HASH_CODE}.Add`]: (call, receiver, [value, comparer]) => {
    const valueHash =
      value === undefined || comparer === undefined
        ? hashOf(evaluatorOf(call), value as Value, call.frame)
        : equalityOf(call, comparer as Value).hash(value as Value);
    (receiver as CsStruct).native = addHash(hashSoFar(receiver), valueHash);
    return;
  },
  [`${HASH_CODE}.ToHashCode`]: (_call, receiver) => hashSoFar(receiver),
  [`${HASH_CODE}.GetHashCode`]: () =>
    fail(
      'System.NotSupportedException',
      'HashCode is a mutable struct and should not be compared with other HashCodes. Use ToHashCode to retrieve the computed hash code.'
    ),
  [`${HASH_CODE}.Equals`]: () =>
    fail(
      'System.NotSupportedException',
      'HashCode is a mutable struct and should not be compared with other HashCodes.'
    ),
});
