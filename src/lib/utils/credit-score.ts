import { daysBetween, todayFarm } from './date';

export function calculateSuggestedLimit(buyer: any): { limit: number, reasoning: string } {
  const sales = buyer.sales || [];
  
  // 1. New Buyers get a base limit of 0 (must pay cash for first month)
  if (sales.length === 0) {
    return { limit: 0, reasoning: 'New buyer. Requires cash history before credit is extended.' };
  }

  // 2. Calculate Tenure (Months active)
  const firstSaleDate = sales[sales.length - 1].date;
  const daysActive = daysBetween(firstSaleDate, todayFarm());
  if (daysActive < 30) {
    return { limit: 50000, reasoning: 'Less than 30 days active. Issued starter limit of ₦50,000.' };
  }

  // 3. Calculate Total Volume and Average Monthly Spend
  const totalVolume = sales.reduce((sum: number, s: any) => sum + s.totalAmount, 0);
  const monthsActive = Math.max(daysActive / 30, 1);
  const avgMonthlySpend = totalVolume / monthsActive;

  // 4. Calculate Reliability (On-time vs Overdue)
  const paidSales = sales.filter((s: any) => s.status === 'PAID');
  const overdueSales = sales.filter((s: any) => s.status === 'OVERDUE');
  
  const onTimeRate = paidSales.length > 0 
    ? paidSales.length / (paidSales.length + overdueSales.length) 
    : 0.5; // Fallback if no completed cycles

  // 5. Type Multiplier
  const typeMultiplier = 
    buyer.type === 'wholesaler' ? 1.5 :
    buyer.type === 'restaurant' ? 1.2 :
    buyer.type === 'retailer' ? 1.0 : 0.5;

  // 6. Final Calculation
  // (Avg Spend * 0.5) ensures they don't exceed 50% of their monthly buying power in debt
  let suggested = (avgMonthlySpend * 0.5) * onTimeRate * typeMultiplier;
  
  // Round to nearest 10,000
  suggested = Math.round(suggested / 10000) * 10000;
  
  // Enforce minimums and maximums
  suggested = Math.max(50000, Math.min(suggested, 2000000)); 

  let reasoning = `Avg Monthly Spend: ₦${avgMonthlySpend.toLocaleString(undefined, { maximumFractionDigits: 0 })}. `;
  reasoning += `On-time rate: ${(onTimeRate * 100).toFixed(0)}%. `;
  if (overdueSales.length > 0) reasoning += `⚠️ Buyer has ${overdueSales.length} overdue invoice(s).`;

  return { limit: suggested, reasoning };
}
