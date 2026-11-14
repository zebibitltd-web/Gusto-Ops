'use client';
import { useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export function InvoiceButton({ sale, farm }: { sale: any, farm: any }) {
  const [busy, setBusy] = useState(false);

  function generatePDF() {
    setBusy(true);
    const doc = new jsPDF();

    // Header
    doc.setFontSize(22);
    doc.setTextColor(13, 148, 136); // Teal
    doc.text(farm.name || 'Gusto Farm', 14, 22);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(farm.location || 'Lagos, Nigeria', 14, 28);
    
    // Invoice Details
    doc.setFontSize(16);
    doc.setTextColor(0);
    doc.text('INVOICE', 14, 45);
    
    doc.setFontSize(10);
    doc.text(`Invoice No: ${sale.invoiceNo}`, 14, 52);
    doc.text(`Date: ${new Date(sale.date).toLocaleDateString('en-GB')}`, 14, 58);
    doc.text(`Due Date: ${new Date(sale.dueDate).toLocaleDateString('en-GB')}`, 14, 64);

    // Buyer Details
    doc.text('Billed To:', 14, 78);
    doc.setFont('helvetica', 'bold');
    doc.text(sale.buyer.name, 14, 84);
    doc.setFont('helvetica', 'normal');
    if (sale.buyer.phone) doc.text(sale.buyer.phone, 14, 90);

    // Table
    const tableData = sale.lines.map((l: any) => [
      l.gradeCode,
      `${l.weightKg} kg`,
      `NGN ${l.unitPrice.toLocaleString()}`,
      `NGN ${l.lineTotal.toLocaleString()}`
    ]);

    autoTable(doc, {
      startY: 100,
      head: [['Grade', 'Weight', 'Unit Price', 'Total']],
      body: tableData,
      theme: 'striped',
      headStyles: { fillColor: [13, 148, 136] },
      styles: { fontSize: 10 },
    });

    // Totals
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Amount: NGN ${sale.totalAmount.toLocaleString()}`, 14, finalY);
    doc.setFont('helvetica', 'normal');
    doc.text(`Amount Paid: NGN ${sale.paidAmount.toLocaleString()}`, 14, finalY + 6);
    
    doc.setFontSize(12);
    doc.setTextColor(200, 0, 0);
    doc.text(`Balance Due: NGN ${(sale.totalAmount - sale.paidAmount).toLocaleString()}`, 14, finalY + 14);

    doc.save(`${sale.invoiceNo}.pdf`);
    setBusy(false);
  }

  return (
    <button onClick={generatePDF} disabled={busy} className="btn-secondary text-sm">
      {busy ? 'Generating…' : 'Download PDF'}
    </button>
  );
}
