import { getLoginNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ pin?: string }> }) {
  const sp = await searchParams;
  const notices = await getLoginNotices().catch(() => []);
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-teal-600 via-teal-700 to-slate-900 p-12 text-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center font-bold text-lg">G</div>
          <span className="text-lg font-semibold">Gusto Ops</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-bold leading-tight mb-4">Run your catfish farm with confidence.</h1>
          <p className="text-teal-100 text-lg">Track every feed, weigh-in, harvest and sale. Real-time alerts. Cycle profitability.</p>
        </div>
        <div className="text-xs text-teal-200">© Gusto Farm · Lagos, Nigeria</div>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Sign in</h2>
            <p className="text-sm text-slate-500 mt-1">Use your phone number and PIN</p>
          </div>
          {sp.pin === 'changed' && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">PIN changed. Sign in with your new PIN. Other devices were signed out.</p>}
          <NoticeBanner notices={notices} />
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
