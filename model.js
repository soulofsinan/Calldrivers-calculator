// Amounts and derived totals are integer paise. Round once, after all deductions.
export const money = (p) => '₹' + (p / 100).toFixed(2);
export const total = (amounts) => Math.round((amounts.reduce((sum, p) => sum + p - 5000, 0) * 13) / 100);
export const approved = (d) => d?.status === 'approved' && d.profileComplete === true && !!d.username && typeof d.reviewedAt?.toMillis === 'function';
export const enabled = (status) => ['active', 'pending', 'approved'].includes(status);
export const recent = (location, now = Date.now()) => {
  const age = now - location?.updatedAt?.toMillis();
  return age >= -60000 && age < 300000;
};
export const stamp = (t) =>
  t?.toDate ? t.toDate().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Saving…';
export const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export function periodBounds(date, period) {
  const start = new Date((period === 'month' ? date.slice(0, 7) + '-01' : date) + 'T00:00:00+05:30');
  const days =
    period === 'month' ? new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).getUTCDate() : 1;
  return [start, new Date(start.getTime() + days * 86400000)];
}

export const reference = (number) =>
  Number.isInteger(number) && number > 0 ? 'CD' + String(number).padStart(8, '0') : '';
