import { dur, hrs } from '../lib/format';

/** One lane marking per hour. Marks light up as the day fills; anything past the limit turns orange. */
export function RoadStrip({ sec, hours, ready }: { sec: number; hours: number; ready: boolean }) {
  const used = sec / 3600, n = Math.max(Math.ceil(hours), Math.ceil(used - 0.05), 1);
  return (
    <div className="strip" role="img" aria-label={ready ? `${dur(sec)} of ${hrs(hours)}` : 'Working out the time'} data-loading={!ready || undefined}>
      {Array.from({ length: Math.min(n, 30) }, (_, i) => (
        <i key={i} data-over={i >= hours || undefined}><b style={{ width: `${Math.max(0, Math.min(1, used - i)) * 100}%` }} /></i>
      ))}
    </div>
  );
}
