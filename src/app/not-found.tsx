import Link from 'next/link';
export default function NotFound() {
  return (
    <div className="p-6 max-w-md mx-auto space-y-3">
      <h1 className="text-xl font-bold">Not found</h1>
      <Link href="/dashboard" className="btn inline-block">Go to dashboard</Link>
    </div>
  );
}
