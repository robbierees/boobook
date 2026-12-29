// Position size: how many units (shares, contracts, lots) to trade so that hitting the stop loses the money you chose to risk.
export interface SizeIn {
  account: number; riskPct: number; entry: number; stop: number; target?: number;
  /** money made or lost per unit when the price moves by 1.0 (1 for a share; a broker market's point value otherwise) */
  valuePerPoint?: number;
  /** the smallest size step you can trade (1 for whole shares, 0.01 or 0.1 for lots) */
  step?: number;
}
export interface SizeOut {
  side: 'buy' | 'sell'; riskMoney: number; lossPerUnit: number; units: number; actualRisk: number; actualRiskPct: number;
  positionValue: number; pctOfAccount: number; reward?: number; rr?: number; note?: string;
}
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
/** Throws a plain-English reason when the numbers cannot give a size. */
export function positionSize(i: SizeIn): SizeOut {
  if (!fin(i.account) || i.account <= 0) throw new Error('Type your account size');
  if (!fin(i.riskPct) || i.riskPct <= 0 || i.riskPct > 100) throw new Error('Risk must be between 0 and 100 per cent');
  if (!fin(i.entry) || i.entry <= 0) throw new Error('Type the entry price');
  if (!fin(i.stop) || i.stop <= 0) throw new Error('Type the stop price');
  if (i.stop === i.entry) throw new Error('The stop cannot be the same as the entry');
  const vpp = fin(i.valuePerPoint) && i.valuePerPoint > 0 ? i.valuePerPoint : 1, step = fin(i.step) && i.step > 0 ? i.step : 1;
  const side = i.stop < i.entry ? 'buy' : 'sell', riskMoney = (i.account * i.riskPct) / 100, lossPerUnit = Math.abs(i.entry - i.stop) * vpp;
  const units = Math.floor(riskMoney / lossPerUnit / step + 1e-9) * step, tidy = Number(units.toFixed(6));
  const actualRisk = tidy * lossPerUnit, positionValue = tidy * i.entry * vpp;
  const out: SizeOut = { side, riskMoney, lossPerUnit, units: tidy, actualRisk, actualRiskPct: (actualRisk / i.account) * 100, positionValue, pctOfAccount: (positionValue / i.account) * 100 };
  if (fin(i.target) && i.target > 0) {
    const right = side === 'buy' ? i.target > i.entry : i.target < i.entry;
    if (!right) out.note = `For a ${side}, the target should be ${side === 'buy' ? 'above' : 'below'} the entry.`;
    else { out.reward = tidy * Math.abs(i.target - i.entry) * vpp; out.rr = Math.abs(i.target - i.entry) / Math.abs(i.entry - i.stop); }
  }
  if (!tidy) out.note = 'The stop is too far away for this risk: even the smallest size would lose more than you chose.';
  else if (out.pctOfAccount > 100 && vpp === 1 && step === 1) out.note = `This would cost more than the account (${out.pctOfAccount.toFixed(0)}%). Without borrowing, the most you could buy is ${Math.floor(i.account / i.entry)}.`;
  return out;
}
