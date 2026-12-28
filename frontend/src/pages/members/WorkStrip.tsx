import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf, type Session } from '../../api/component5';
import type { TabKey } from '../../App';
import { Notice, type NoticeState } from '../../components/Notice';
import { CouponHead, CouponSign, couponDay } from '../../components/objects/Coupon';
import { play, rise, sendStub } from '../../lib/motion';
import { useLoad } from '../../lib/useLoad';
import { daysFromToday, loadWork, type WorkItem } from '../../lib/work';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHOWN = 6;

/** What each member saw last time, so work finished on another page lands in Done when they come back. */
const lastSeen = new Map<number, WorkItem[]>();
const finished = new Map<number, WorkItem[]>();

interface Range { from: number; to: number }

function rangeOf(items: WorkItem[]): Range {
  const days = items.flatMap((i) => (i.date ? [daysFromToday(i.date)] : []));
  return { from: Math.min(0, ...days) - 3, to: Math.max(14, ...days) + 3 };
}

const percent = (day: number, range: Range) => ((day - range.from) / (range.to - range.from)) * 100;

function monthTicks(range: Range) {
  const today = new Date();
  const ticks: { at: number; name: string }[] = [];
  for (let day = range.from; day <= range.to; day += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + day);
    if (date.getDate() === 1) ticks.push({ at: percent(day, range), name: MONTHS[date.getMonth()] });
  }
  return ticks;
}

interface Props {
  session: Session;
  onNavigate?: (tab: TabKey, view?: string) => void;
}

export function WorkStrip({ session, onNavigate }: Props) {
  const work = useLoad(() => loadWork(session), [session.memberId, session.roles.join()]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [links, setLinks] = useState<{ id: string; d: string; x: number; y: number; late: boolean }[]>([]);
  const stage = useRef<HTMLElement>(null);
  const leaving = useRef(new Map<string, DOMRect>());
  const entered = useRef(false);

  const items = work.data?.items ?? [];
  const shown = items.slice(0, SHOWN);
  const range = rangeOf(shown);
  const shownKey = shown.map((i) => i.id).join('|');

  // Whatever was on the strip before and is gone now has been finished.
  const done = finished.get(session.memberId) ?? [];
  if (work.data && !work.data.partial) {
    const before = lastSeen.get(session.memberId) ?? [];
    const gone = before.filter((i) => !i.passing && !items.some((x) => x.id === i.id) && !done.some((x) => x.id === i.id));
    if (gone.length > 0) finished.set(session.memberId, [...done, ...gone]);
    if (before !== items) lastSeen.set(session.memberId, items);
  }
  const stubs = finished.get(session.memberId) ?? [];

  const drawLinks = useCallback(() => {
    const el = stage.current;
    const pad = el?.querySelector('.cp');
    const base = el?.querySelector<HTMLElement>('.base');
    if (!el || !pad || !base) return;
    const o = pad.getBoundingClientRect();
    // The rail is still growing when this first runs, so its full width comes from the layout.
    const rail = base.getBoundingClientRect();
    const narrow = window.innerWidth <= 900;
    const next = [...el.querySelectorAll<HTMLElement>('.coup')].flatMap((coupon) => {
      const item = shown.find((i) => i.id === coupon.dataset.i);
      if (!item?.date) return [];
      const day = daysFromToday(item.date);
      const at = percent(day, range) / 100;
      const c = coupon.getBoundingClientRect();
      const late = item.kind === 'due' && day < 0;
      if (narrow) {
        const x = rail.left + 2 - o.left;
        const y = rail.top + rail.height * at - o.top;
        const X = c.left - o.left - 3;
        const Y = c.top - o.top + 29;
        return [{ id: item.id, x, y, late, d: `M${x} ${y}C${x + 30} ${y} ${X - 26} ${Y} ${X} ${Y}` }];
      }
      const x = rail.left + base.offsetWidth * at - o.left;
      const y = rail.top + 2 - o.top;
      const X = c.left - o.left + 40;
      const Y = c.top - o.top - 4;
      return [{ id: item.id, x, y, late, d: `M${x} ${y}C${x} ${y + 38} ${X} ${Y - 38} ${X} ${Y}` }];
    });
    setLinks(next);
    // `shown` and `range` follow from shownKey.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  useLayoutEffect(() => {
    drawLinks();
    if (typeof ResizeObserver === 'undefined' || !stage.current) return;
    const observer = new ResizeObserver(drawLinks);
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [drawLinks]);

  useEffect(() => {
    const el = stage.current;
    if (!el || !shownKey || entered.current) return;
    entered.current = true;
    rise(el.querySelectorAll('.coup'), 70);
    void play(el.querySelector('.base'), [
      { transform: 'scaleX(0)', transformOrigin: '0 50%' },
      { transform: 'none', transformOrigin: '0 50%' },
    ], { duration: 900 });
  }, [shownKey]);

  // The torn coupon travels to its stub in the Done tray.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    for (const [id, from] of leaving.current) {
      const stub = [...el.querySelectorAll<HTMLElement>('.stub')].find((s) => s.dataset.s === id);
      if (!stub) continue;
      leaving.current.delete(id);
      void play(stub, [{ opacity: 0 }, { opacity: 1 }], { delay: 560, duration: 220 });
      void sendStub(el, from, stub.getBoundingClientRect(), ['#fff4cc', '#f5c93b']);
      rise(el.querySelectorAll('.coup'), 40);
    }
  });

  async function complete(item: WorkItem) {
    if (!item.milestone) return;
    setBusy(item.id);
    try {
      const result = await component4Api.completeMilestone(item.milestone.initiativeId, item.milestone.seqNo);
      const coupon = [...(stage.current?.querySelectorAll<HTMLElement>('.coup') ?? [])].find((c) => c.dataset.i === item.id);
      if (coupon) leaving.current.set(item.id, coupon.getBoundingClientRect());
      setNotice({ kind: 'success', text: result.message });
      work.reload();
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    } finally {
      setBusy(null);
      setAsking(null);
    }
  }

  const today = percent(0, range);

  return (
    <div className="gx">
      <section className="req" aria-labelledby="my-work">
        <div className="page-title"><h2 id="my-work" className="big">My work</h2>{items.length > SHOWN && <span className="live">{SHOWN} of {items.length}, oldest first</span>}</div>
        <Notice notice={notice} onClose={() => setNotice(null)} />
        {work.data?.partial && <p className="live" role="status">Some of your work could not be loaded. Reload the page to try again.</p>}
        <section className="lstage stage" ref={stage}>
          <div className="cp">
            <div className="crail" aria-hidden="true">
              <div className="base" />
              {monthTicks(range).map((tick) => (
                <span key={tick.at}>
                  <span className="tk" style={{ '--p': `${tick.at}%` } as CSSProperties} />
                  {tick.at < 93 && Math.abs(tick.at - today) > 6 && <span className="mo" style={{ '--p': `${tick.at}%` } as CSSProperties}>{tick.name}</span>}
                </span>
              ))}
              <span className="now" style={{ '--p': `${today}%` } as CSSProperties} />
              <span className="mo td" style={{ '--p': `${today}%` } as CSSProperties}>Today</span>
            </div>
            <svg className="links" aria-hidden="true">
              {links.map((link) => (
                <g key={link.id} className={link.late ? 'o' : link.id === shown[0]?.id ? 'n' : ''}>
                  <path d={link.d} />
                  <circle cx={link.x} cy={link.y} r="5" />
                </g>
              ))}
            </svg>
            <div className="strip" style={{ '--k': Math.max(3, shown.length) } as CSSProperties}>
              {work.loading && !work.data && <p className="none">Loading your work…</p>}
              {work.data && shown.length === 0 && <p className="none">Nothing is waiting for you.</p>}
              {shown.map((item, index) => (
                <article key={item.id} className={index === 0 ? 'coup first' : 'coup'} data-i={item.id}>
                  <CouponHead item={item} />
                  <strong>{item.title}</strong>
                  <p>{item.sub}</p>
                  <div className="ft">
                    <CouponSign item={item} />
                    {asking === item.id ? (
                      <button type="button" className="btn btn-primary sm" disabled={busy !== null} onClick={() => void complete(item)}>
                        {busy === item.id ? 'Saving…' : 'Yes, it is done'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary sm"
                        aria-label={`${item.action}: ${item.title}`}
                        onClick={() => (item.milestone ? setAsking(item.id) : onNavigate?.(item.tab, item.view))}
                      >
                        {item.action}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
          <div className="stubs">
            <h3>Done</h3>
            {stubs.length === 0 && <p className="no">Nothing yet.</p>}
            {stubs.map((item) => (
              <div key={item.id} className="stub" data-s={item.id}><div>{item.title}<span>{couponDay(item.date)}</span></div></div>
            ))}
          </div>
        </section>
      </section>
    </div>
  );
}
