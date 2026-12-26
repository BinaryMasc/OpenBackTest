/** Decimal places needed to write a multiple of `step`, e.g. 0.001 -> 3. */
export function decimalsOf(step: number): number {
  const [mantissa, exponent] = String(step).toLowerCase().split('e');
  const fraction = mantissa.split('.')[1]?.length ?? 0;
  return Math.max(0, fraction - Number(exponent ?? 0));
}

const isStep = (step: number | undefined): step is number => step !== undefined && Number.isFinite(step) && step > 0;

/** Nearest valid price. Chart clicks and drags produce arbitrary decimals. */
export function roundToStep(value: number, step?: number): number {
  return isStep(step) ? Number((Math.round(value / step) * step).toFixed(decimalsOf(step))) : value;
}

/** Largest valid quantity that does not exceed `value`. */
export function floorToStep(value: number, step?: number): number {
  // The tolerance keeps 0.3 / 0.1 = 2.9999999999999996 at three steps.
  return isStep(step) ? Number((Math.floor(value / step + 1e-9) * step).toFixed(decimalsOf(step))) : value;
}

/** Plain decimal text for an exchange request, never exponent notation. */
export function toDecimalString(value: number, step?: number): string {
  return isStep(step) ? value.toFixed(decimalsOf(step)) : value.toFixed(12).replace(/\.?0+$/, '');
}
