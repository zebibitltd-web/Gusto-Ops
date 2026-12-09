'use client';
import { useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export function InvoiceButton({ sale, farm }: { sale: any, farm: any }) {
  const [busy, setBusy] = useState(false);

  async function generateAndShare() {
    setBusy(true);
    const doc = new jsPDF();
    doc.setFontSize(22); doc.setTextColor(13, 148, 136);
    doc.text(farm.name || 'Gusto Farm', 14, 22);
    doc.setFontSize(10); doc.setTextColor(100);
    doc.text(farm.location || 'Lagos, Nigeria', 14, 28);
    doc.setFontSize(16); doc.setTextColor(0);
    doc.text('INVOICE', 14, 45);
    doc.setFontSize(10);
    doc.text(`Invoice No: ${sale.invoiceNo}`, 14, 52);
    doc.text(`Date: ${new Date(sale.date).toLocaleDateString('en-GB')}`, 14, 58);
    
    // FIX: Handle missing batch for trading sales
    const sourceLabel = sale.batch ? `Pond: ${sale.batch.pond.code}` : (sale.referralSite ? `Referral: ${sale.referralSite.name}` : 'Trading');
    doc.text(`Source: ${sourceLabel} (${sale.saleType})`, 14, 64);

    doc.text('Billed To:', 14, 78);
    doc.setFont('helvetica', 'bold'); doc.text(sale.buyer.name, 14, 84); doc.setFont('helvetica', 'normal');
    if (sale.buyer.phone) doc.text(sale.buyer.phone, 14, 90);

    const tableData = sale.lines.map((l: any) => [l.gradeCode, `${l.weightKg} kg`, `NGN ${l.unitPrice.toLocaleString()}`, `NGN ${l.lineTotal.toLocaleString()}`]);
    autoTable(doc, { startY: 100, head: [['Grade', 'Weight', 'Unit Price', 'Total']], body: tableData, theme: 'striped', headStyles: { fillColor: [13, 148, 136] } });

    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFont('helvetica', 'bold'); doc.text(`Total Amount: NGN ${sale.totalAmount.toLocaleString()}`, 14, finalY);
    doc.setFont('helvetica', 'normal'); doc.text(`Amount Paid: NGN ${sale.paidAmount.toLocaleString()}`, 14, finalY + 6);
    
    if (sale.brokerageFee > 0) {
      doc.setTextColor(100, 50, 150); // Purple
      doc.text(`Brokerage Fee (Farm Revenue): NGN ${sale.brokerageFee.toLocaleString()}`, 14, finalY + 12);
      doc.setTextColor(200, 0, 0);
      doc.text(`Balance Due: NGN ${(sale.totalAmount - sale.paidAmount).toLocaleString()}`, 14, finalY + 20);
    } else {
      doc.setTextColor(200, 0, 0);
      doc.text(`Balance Due: NGN ${(sale.totalAmount - sale.paidAmount).toLocaleString()}`, 14, finalY + 14);
    }

    const pdfBlob = doc.output('blob');
    const file = new File([pdfBlob], `${sale.invoiceNo}.pdf`, { type: 'application/pdf' });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `Invoice ${sale.invoiceNo}` }); } catch (err) {}
    } else {
      doc.save(`${sale.invoiceNo}.pdf`);
    }
    setBusy(false);
  }

  return (
    <button onClick={generateAndShare} disabled={busy} className="btn-secondary text-sm flex items-center justify-center gap-2 w-full sm:w-auto">
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" /></svg>
      {busy ? 'Generating…' : 'Download / Share'}
    </button>
  );
}
