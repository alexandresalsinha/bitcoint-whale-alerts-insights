import { config } from '../config.js';

// Display-currency helper. Source data stays in USD; conversion happens only
// when rendering. Falls back to USD display if no FX rate is available.
export function makeMoney(fx) {
  const useEur = config.currency === 'EUR' && fx?.usdToEur;
  const rate = useEur ? fx.usdToEur : 1;
  return {
    sym: useEur ? '€' : '$',
    rate,
    conv: (n) => (n === null || n === undefined ? null : n * rate),
  };
}
