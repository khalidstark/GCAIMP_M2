import { useEffect } from 'react';
import { Letters } from './personal/Letters';

/**
 * Plays once right after signing in: the GIU tricolour sweeps up and reveals the app.
 * It is decorative, so it ignores the pointer and removes itself when done.
 */
export function WelcomeCurtain({ name, onDone }: { name: string; onDone: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, 2100);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <div className="curtain" aria-hidden="true">
      <i className="curtain-band b1" />
      <i className="curtain-band b2" />
      <i className="curtain-band b3" />
      <div className="curtain-panel">
        <p className="curtain-word">Willkommen,</p>
        <p className="curtain-name"><Letters text={`${name}.`} delay={260} /></p>
        <span className="curtain-flag"><i /><i /><i /></span>
      </div>
    </div>
  );
}
