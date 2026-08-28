import Dashboard from './dashboard';

export const dynamic = 'force-dynamic';

export default function Page() {
  const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

  return <Dashboard apiBase={apiBase} />;
}
