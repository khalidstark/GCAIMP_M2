import type { CSSProperties } from 'react';

/** A name whose letters fly in and line up. Joined scripts such as Arabic move word by word. */
export function Letters({ text, delay = 0 }: { text: string; delay?: number }) {
  const parts = /^[\p{Script=Latin}\p{P}\p{Z}\p{N}\p{M}]*$/u.test(text) ? text.split(/(?=\s)|(?<=\s)/).map((word) => [...word]) : text.split(/(?=\s)|(?<=\s)/).map((word) => [word]);
  return (
    <span className="letters">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {parts.map((word, w) => (word.join('').trim() === '' ? ' ' : (
          <span className="letters-word" key={w}>
            {word.map((letter, l) => {
              const i = parts.slice(0, w).join().replaceAll(',', '').length + l;
              const style = {
                '--d': `${delay + i * 32}ms`,
                '--x': `${((i * 47) % 90) - 30}px`,
                '--y': `${i % 2 ? 46 : -46}px`,
                '--r': `${((i * 67) % 80) - 40}deg`,
              } as CSSProperties;
              return <i key={l} style={style}>{letter}</i>;
            })}
          </span>
        )))}
      </span>
    </span>
  );
}
