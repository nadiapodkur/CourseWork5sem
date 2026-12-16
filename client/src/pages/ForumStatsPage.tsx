import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, type ForumStats } from '../api';
import { FormError, useErrorMessage } from '../components/Form';
import { forumUrl } from '../forum';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

export const PERIODS = [7, 30, 90] as const;

/**
 * Owner analytics of one forum (localhost/forums/:id/stats?days=30): totals as stat tiles,
 * daily activity as two separate bar charts (posts and new members have different scales,
 * so they never share an axis), and the busiest sections and members of the period.
 */
export function ForumStatsPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const days = PERIODS.find((d) => String(d) === params.get('days')) ?? 30;
  const { t } = useI18n();
  const toMessage = useErrorMessage();
  const [stats, setStats] = useState<ForumStats | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    api<ForumStats>(`/api/forums/${id}/stats?days=${days}`)
      .then(setStats)
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, days]);

  if (err) {
    return (
      <section className="stack">
        <FormError message={err} />
        <Link to="/dashboard">{t('stats.back')}</Link>
      </section>
    );
  }
  if (!stats) return <p className="muted" role="status">{t('status.loading')}</p>;

  return (
    <section className="stack">
      <Link to="/dashboard" className="small">{t('stats.back')}</Link>
      <div>
        <h1>{t('stats.title').replace('{name}', stats.forum.name)}</h1>
        <a className="small" href={forumUrl(stats.forum.subdomain)} target="_blank" rel="noreferrer">
          {forumUrl(stats.forum.subdomain)}
        </a>
      </div>
      <StatsView stats={stats} days={days} onDays={(d) => setParams(d === 30 ? {} : { days: String(d) })} />
    </section>
  );
}

/**
 * The stats block itself: tiles, period switch, two daily charts and the top lists.
 * Shared by the owner's page on the platform and the forum's own stats and log page.
 */
export function StatsView({ stats, days, onDays }: {
  stats: ForumStats;
  days: number;
  onDays: (days: number) => void;
}) {
  const { t } = useI18n();
  const tiles: [MessageKey, number][] = [
    ['stats.members', stats.totals.members],
    ['stats.topics', stats.totals.topics],
    ['stats.posts', stats.totals.posts],
    ['stats.openReports', stats.totals.openReports],
    ['stats.banned', stats.totals.bannedMembers],
  ];

  return (
    <>
      <div className="stat-tiles">
        {tiles.map(([label, value]) => (
          <div key={label} className="card stat-tile">
            <div className="stat-value">{value}</div>
            <div className="muted small">{t(label)}</div>
          </div>
        ))}
      </div>

      <div className="period-switch" role="group" aria-label={t('stats.period')}>
        {PERIODS.map((d) => (
          <button key={d} type="button" aria-pressed={d === days} onClick={() => onDays(d)}>
            {t('stats.days').replace('{days}', String(d))}
          </button>
        ))}
      </div>

      <div className="chart-grid">
        <BarChart title={t('stats.postsPerDay')} unit={t('stats.posts')}
          data={stats.activity.map((a) => ({ date: a.date, value: a.posts }))} />
        <BarChart title={t('stats.membersPerDay')} unit={t('stats.newMembers')}
          data={stats.activity.map((a) => ({ date: a.date, value: a.members }))} />
      </div>

      <div className="chart-grid">
        <TopList title={t('stats.topSections')} empty={t('stats.noActivity')}
          rows={stats.topSections.map((s) => ({ key: s.id, name: s.title, posts: s.posts }))} />
        <TopList title={t('stats.topMembers')} empty={t('stats.noActivity')}
          rows={stats.topMembers.map((m) => ({ key: m.id, name: m.displayName, posts: m.posts }))} />
      </div>
    </>
  );
}

/**
 * One series of daily counts as thin bars with 4px rounded tops, a recessive baseline,
 * a hover tooltip (the hit area is the whole day column, wider than the bar) and the
 * same numbers as a table for screen readers and copying.
 */
function BarChart({ title, unit, data }: { title: string; unit: string; data: { date: string; value: number }[] }) {
  const { t, lang } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const width = 600;
  const height = 180;
  const top = 12;
  const bottom = 22;
  const plotH = height - top - bottom;
  const max = Math.max(1, ...data.map((d) => d.value));
  const col = width / data.length;
  const bar = Math.max(2, Math.min(18, col - 2)); // 2px surface gap between neighbours
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const fmt = (date: string) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const hovered = hover === null ? null : data[hover];

  return (
    <figure className="card chart">
      <figcaption>
        <strong>{title}</strong>
        <span className="muted small"> · {t('stats.total').replace('{count}', String(total))}</span>
      </figcaption>
      <div className="chart-plot">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
          <line x1="0" x2={width} y1={top + plotH} y2={top + plotH} className="chart-axis" />
          <text x={width} y={top - 2} className="chart-tick" textAnchor="end">{max}</text>
          {data.map((d, i) => {
            const h = (d.value / max) * plotH;
            const x = i * col + (col - bar) / 2;
            const r = Math.min(4, bar / 2, h);
            const y = top + plotH - h;
            return (
              <g key={d.date}>
                {h > 0 && (
                  <path className={hover === i ? 'chart-bar active' : 'chart-bar'}
                    d={`M${x},${top + plotH} V${y + r} Q${x},${y} ${x + r},${y} H${x + bar - r} Q${x + bar},${y} ${x + bar},${y + r} V${top + plotH} Z`} />
                )}
                <rect x={i * col} y={0} width={col} height={height} fill="transparent"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
          <text x="0" y={height - 4} className="chart-tick">{fmt(data[0]!.date)}</text>
          <text x={width} y={height - 4} className="chart-tick" textAnchor="end">{fmt(data[data.length - 1]!.date)}</text>
        </svg>
        {hovered && hover !== null && (
          <div className="chart-tooltip" style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>
            <div className="small muted">{fmt(hovered.date)}</div>
            <strong>{hovered.value}</strong> <span className="small">{unit}</span>
          </div>
        )}
      </div>
      <details className="small">
        <summary>{t('stats.asTable')}</summary>
        <table className="audit-table">
          <thead><tr><th>{t('stats.date')}</th><th>{unit}</th></tr></thead>
          <tbody>
            {data.filter((d) => d.value > 0).map((d) => (
              <tr key={d.date}><td>{fmt(d.date)}</td><td>{d.value}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function TopList({ title, empty, rows }: {
  title: string;
  empty: string;
  rows: { key: string; name: string; posts: number }[];
}) {
  const { t } = useI18n();
  const max = Math.max(1, ...rows.map((r) => r.posts));
  return (
    <div className="card chart">
      <strong>{title}</strong>
      {rows.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ol className="top-list">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="top-row">
                <span>{r.name}</span>
                <span className="muted small">{t('topics.posts').replace('{count}', String(r.posts))}</span>
              </div>
              <div className="top-bar"><span style={{ width: `${(r.posts / max) * 100}%` }} /></div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
