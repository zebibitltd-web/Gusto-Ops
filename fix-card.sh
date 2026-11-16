#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Fixing Card Component (Adding trend and icon support)..."

cat > src/app/components/Card.tsx << 'EOF_CARD'
import { ReactNode } from 'react';

export function Card({ 
  label, 
  value, 
  sub, 
  icon, 
  trend 
}: { 
  label: string; 
  value: string; 
  sub?: string; 
  icon?: ReactNode; 
  trend?: 'up' | 'down' | 'neutral' 
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] hover:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)] transition-all duration-200 relative overflow-hidden group">
      {/* Decorative gradient blob */}
      <div className="absolute top-0 right-0 -mr-4 -mt-4 w-16 h-16 bg-gradient-to-br from-slate-50 to-slate-100 rounded-full opacity-50 group-hover:scale-150 transition-transform duration-500"></div>
      
      <div className="flex justify-between items-start relative z-10">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            {label}
            {icon && <span className="text-slate-400">{icon}</span>}
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">{value}</div>
          {sub && (
            <div className={`text-xs font-medium mt-1.5 flex items-center gap-1 ${trend === 'up' ? 'text-emerald-600' : trend === 'down' ? 'text-rose-600' : 'text-slate-500'}`}>
              {trend === 'up' && <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>}
              {trend === 'down' && <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 17h8m0 0V9m0 8l-8-8-4 4-6-6" /></svg>}
              {sub}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
EOF_CARD

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi