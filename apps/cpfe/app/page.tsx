import { auth0 } from '../lib/auth0';

// Plain <a>, not <Link>: /auth/* are SDK routes that redirect to Auth0, and a client-side prefetch must not start them.
export default async function Page() {
  const session = await auth0.getSession();

  if (!session) {
    return (
      <main>
        <a href="/auth/login">Log in</a>
      </main>
    );
  }

  return (
    <main>
      <p>Logged in as {session.user.email}</p>
      <a href="/auth/logout">Log out</a>
    </main>
  );
}
