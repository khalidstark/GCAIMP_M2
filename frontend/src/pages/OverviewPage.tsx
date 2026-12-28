import { useEffect, useRef, useState } from 'react';
import { problemOf, type ApiProblem, type Session } from '../api/component5';
import { gcaimpApi } from '../api/gcaimp';
import type { TabKey } from '../App';
import { Icon, type IconName } from '../components/Icon';
import { Notice } from '../components/Notice';
import { CouponHead } from '../components/objects/Coupon';
import { PageSign } from '../components/objects/PageSign';
import { rise } from '../lib/motion';
import { useLoad } from '../lib/useLoad';
import { loadWork, pageLine } from '../lib/work';
import type { HealthStatus } from '../types/gcaimp';

export interface Shortcut {
  key: TabKey;
  label: string;
  icon: IconName;
}

interface Props {
  session: Session;
  shortcuts?: Shortcut[];
  onNavigate?: (tab: TabKey, view?: string) => void;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function OverviewPage({ session, shortcuts = [], onNavigate }: Props) {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<ApiProblem | null>(null);
  const [lit, setLit] = useState<{ top: number; height: number; key: string } | null>(null);
  const work = useLoad(() => loadWork(session), [session.memberId, session.roles.join()]);
  const next = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    gcaimpApi.getHealth().then(setHealth).catch((err: unknown) => setError(problemOf(err)));
  }, []);

  useEffect(() => {
    if (list.current) rise(list.current.querySelectorAll('.ix'), 45);
  }, []);

  const loaded = work.data !== null;
  useEffect(() => {
    if (loaded && next.current) rise(next.current.querySelectorAll('.coup'), 70);
  }, [loaded]);

  const links = shortcuts.filter((s) => s.key !== 'overview');
  const allGood = health?.status === 'ok' && health.databaseConnected;
  const coupons = (work.data?.items ?? []).slice(0, 3);

  return (
    <div>
      <div className="page-title">
        <h1>{greeting()}, {session.fullName}</h1>
        {health && (
          <span className={allGood ? 'live' : 'live bad'}><i />{allGood ? 'Everything is running' : 'Something needs attention'}</span>
        )}
      </div>
      {error && <Notice notice={{ kind: 'error', problem: error }} />}
      {health && !health.databaseConnected && health.databaseError && <p className="muted">Database note: {health.databaseError}</p>}

      <div className="gx">
        <div className="home">
          <section className="next3" aria-label="Next for you" ref={next}>
            {coupons.map((item, index) => (
              <button key={item.id} type="button" className={index === 0 ? 'coup first' : 'coup'} onClick={() => onNavigate?.(item.tab, item.view)}>
                <CouponHead item={item} />
                <strong>{item.title}</strong>
                <p>{item.sub}</p>
              </button>
            ))}
            {coupons.length === 0 && <p className="next3-empty">{loaded ? 'Nothing is waiting for you.' : 'Loading your work…'}</p>}
          </section>

          <section className="lstage index" aria-label="Pages" ref={list} onPointerLeave={() => setLit(null)}>
            <i className="slip1" style={lit ? { transform: `translateY(${lit.top}px)`, height: lit.height, opacity: 1 } : undefined} />
            {links.map((page) => {
              const light = (el: HTMLElement) => setLit({ top: el.offsetTop, height: el.offsetHeight, key: page.key });
              return (
                <button
                  key={page.key}
                  type="button"
                  className={lit?.key === page.key ? 'ix on' : 'ix'}
                  onPointerEnter={(event) => light(event.currentTarget)}
                  onFocus={(event) => light(event.currentTarget)}
                  onBlur={() => setLit(null)}
                  onClick={() => onNavigate?.(page.key)}
                >
                  <b>{page.label}</b>
                  <span>{pageLine(page.key, session.roles, work.data)}</span>
                  <PageSign tab={page.key} unread={work.data?.counts.unread ?? 0} />
                  <i className="ar"><Icon name="arrow" /></i>
                </button>
              );
            })}
          </section>
        </div>
      </div>
    </div>
  );
}
