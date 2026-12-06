import type { ReactNode } from 'react';
import { connection } from 'next/server';

// The root layout of every frontend: app/layout.tsx of an app re-exports it as its default.
export async function RootDocument({ children }: { children: ReactNode }) {
  // Every page renders per request: a nonce exists only for a request, and a prerendered page has none
  // (ADR-011). Placed in the root layout so that no page can opt back into static rendering by forgetting it.
  await connection();
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
