import type { Units } from './types';

export const KM = 1.609344;
export function dist(mi: number, u: Units): string {
  const v = u === 'km' ? mi * KM : mi;
  return `${v < 10 && v > 0 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')} ${u}`;
}
export function dur(sec: number): string {
  const m = Math.round(sec / 60), h = Math.floor(m / 60);
  return h ? (m % 60 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`;
}
export const hrs = (h: number) => `${Number(h.toFixed(1))}h`;
export const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const signed = (n: number, f: (v: number) => string) => (n < 0 ? `−${f(-n)}` : `+${f(n)}`);
