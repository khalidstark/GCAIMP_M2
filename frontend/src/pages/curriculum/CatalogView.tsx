import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { component3Api } from '../../api/component3';
import { gcaimpApi } from '../../api/gcaimp';
import { Notice } from '../../components/Notice';
import { SqlDataPanel } from '../../components/SqlDataPanel';
import { bookColours } from '../../lib/book';
import { play, reducedMotion } from '../../lib/motion';
import { useLoad } from '../../lib/useLoad';

/** Every course is a book. A thicker one carries more credit hours. */
function Shelf() {
  const courses = useLoad(component3Api.courses, []);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const shelf = useRef<HTMLDivElement>(null);

  const words = query.trim().toLowerCase();
  const books = (courses.data ?? []).filter((c) => `${c.CourseCode} ${c.Title} ${c.Level ?? ''}`.toLowerCase().includes(words));
  const loaded = courses.data !== null;

  useEffect(() => {
    if (!loaded) return;
    [...(shelf.current?.querySelectorAll('.book') ?? [])].forEach((book, i) => {
      void play(book, [
        { transform: 'translateY(-60px) rotate(-3deg)', opacity: 0 },
        { opacity: 1, offset: 0.4 },
        { transform: 'none' },
      ], { delay: i * 32, duration: 480 });
    });
  }, [loaded]);

  function toggle(code: string, book: HTMLElement) {
    setOpen((current) => (current === code ? null : code));
    if (open !== code) {
      window.setTimeout(() => book.scrollIntoView?.({ behavior: reducedMotion() ? 'instant' : 'smooth', inline: 'center', block: 'nearest' }), 350);
    }
  }

  return (
    <section aria-label="Courses">
      <div className="note-tools shelf-tools">
        <span className="muted">{courses.data ? `${books.length} ${books.length === 1 ? 'course' : 'courses'}. A thicker book carries more credit hours.` : 'Loading the courses…'}</span>
        <input className="pill-field" type="search" placeholder="Course code or title" aria-label="Find a course" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {courses.error && <Notice notice={{ kind: 'error', problem: courses.error }} />}
      <div className="gx">
        <div className="shelf">
          <div className="books" ref={shelf}>
            {books.map((course, i) => {
              const [cover, text] = bookColours(course.CourseCode);
              return (
                <button
                  key={course.CourseCode}
                  type="button"
                  className="book"
                  aria-expanded={open === course.CourseCode}
                  aria-label={`${course.CourseCode} ${course.Title}, ${course.CreditHours} credit hours`}
                  style={{ '--w': `${30 + course.CreditHours * 6}px`, '--h': `${244 + ((i * 37) % 70)}px`, '--c': cover, '--t': text } as CSSProperties}
                  onClick={(event) => toggle(course.CourseCode, event.currentTarget)}
                >
                  <span className="spine"><span>{course.CourseCode}</span></span>
                  <span className="cover">
                    <b>{course.Title}</b>
                    <small>{course.Description}</small>
                    <em>{course.CreditHours} credit hours{course.Level && <><br />{course.Level}</>}</em>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export function CatalogView() {
  return (
    <div className="page-stack">
      <Shelf />
      <SqlDataPanel
        title="Academic Programs"
        endpointLabel="GET /api/curriculum/programs → dbo.Program"
        loader={gcaimpApi.getPrograms}
      />
    </div>
  );
}
