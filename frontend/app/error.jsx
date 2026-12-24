'use client';

import { useEffect, useState } from 'react';

// Shown when a page cannot be rendered at all, most often because the database
// is unreachable. Asks the health check for the reason instead of leaving a
// blank "application error".
export default function ErrorPage({ reset }) {
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { if (active && d.message) setMessage(d.message); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  return (
    <main className="container">
      <div className="empty-state" role="alert">
        <h3>This page could not load</h3>
        <p>{message || 'Something went wrong on our side. Your posts and settings are safe.'}</p>
        <button className="btn btn-accent" onClick={() => { reset(); window.location.reload(); }}>Try again</button>
      </div>
    </main>
  );
}
