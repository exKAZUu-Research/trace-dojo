import { fma as fusedMultiplyAdd } from '../../interpreter/binaryFloat';
import { pyError } from '../types';

/** `math.fma(x, y, z)`: x * y + z rounded once, with math_fma_impl's errors. */
export function fma(x: number, y: number, z: number): number {
  const result = fusedMultiplyAdd(x, y, z);
  const isFiniteInput = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
  if (Number.isNaN(result) && !Number.isNaN(x) && !Number.isNaN(y) && !Number.isNaN(z)) {
    throw pyError('ValueError', 'invalid operation in fma');
  }
  if (!Number.isFinite(result) && isFiniteInput) throw pyError('OverflowError', 'overflow in fma');
  return result;
}
