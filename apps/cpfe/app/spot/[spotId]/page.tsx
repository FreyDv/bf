import Link from 'next/link';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { auth0 } from '../../../lib/auth0';
import { spotQuery } from '../../../lib/cpbe';

// The printed address of a plate (specs/spot-lifecycle, Interface contracts; qr-entry.md): a guest gets the home page
// for any plate, a signed-in customer the card while the plate is ACTIVE, else the same "not available" for a hidden
// and an unknown plate. Rendered on every request, never cached: a paused plate must close on the next open.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SpotPage({ params }: { params: Promise<{ spotId: string }> }) {
  await connection();
  const session = await auth0.getSession();
  if (!session) redirect('/');

  const { spotId } = await params;
  // Text in place of the UUID is an unknown plate, not an error (Interface contracts).
  const view = UUID.test(spotId)
    ? await spotQuery('view', { spotId })
    : { available: false as const };

  if (!view.available) {
    return (
      <main>
        <p>This checkpoint is not available.</p>
        <Link href="/">Home</Link>
      </main>
    );
  }

  return (
    <main>
      {view.name !== null && <h1>{view.name}</h1>}
      {view.location.address !== null && <p>{view.location.address}</p>}
      <p>{view.description}</p>
      <h2>How to find it</h2>
      <p>{view.findingInstructions}</p>
      {view.photos.map((url, index) => (
        // A signed link to the private bucket, valid for 10 minutes; next/image would cache it.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={url} src={url} alt={`Photo ${index + 1}`} />
      ))}
    </main>
  );
}
