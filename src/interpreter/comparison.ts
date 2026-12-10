/** Whether a comparison `operator` holds between two values whose three-way comparison gives `order`. */
// code-gauge-allow duplicateLines -- Other operator switches share this shape but apply each operator to operand values, not to an order.
export function holdsForOrder(operator: string, order: number): boolean {
  switch (operator) {
    case '==': {
      return order === 0;
    }
    case '!=': {
      return order !== 0;
    }
    case '<': {
      return order < 0;
    }
    case '<=': {
      return order <= 0;
    }
    case '>': {
      return order > 0;
    }
    case '>=': {
      return order >= 0;
    }
  }
  throw new Error(`Invalid comparison ${operator}`);
}
