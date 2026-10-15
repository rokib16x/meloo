import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>Everything connects.</h1>
      <p className="lead">
        Meloo is one simple system for shops, kitchens, pharmacies, warehouses and studios. Switch on the features you
        need; leave the rest off.
      </p>
      <p>
        <Link href="/apps">See the apps →</Link>
      </p>
      <p className="note">Phase 0: the platform skeleton. Sign-in and the business apps come next.</p>
    </main>
  );
}
