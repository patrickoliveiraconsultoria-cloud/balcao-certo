import type {
  AbcCurveRow,
  AcquirerFeeRow,
  CashClosingHistoryRow,
  SalesByEmployee,
  SalesByHour,
  SalesByWeekday,
  SalesSummary,
  SupplierPaymentRow,
} from "./reports";
import { formatDateOnly } from "./api";
import { loadExportBranding } from "./exportBranding";

export interface ReportExportData {
  from: string;
  to: string;
  summary: SalesSummary | null;
  byEmployee: SalesByEmployee[];
  byHour: SalesByHour[];
  byWeekday: SalesByWeekday[];
  abcCurve: AbcCurveRow[];
  paymentMethods: { method: string; cardBrand?: string | null; total: number }[];
  acquirerFees: AcquirerFeeRow[];
  supplierPayments: SupplierPaymentRow[];
  cashClosings: CashClosingHistoryRow[];
}

const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

function periodLabel(data: ReportExportData) {
  return `${formatDateOnly(data.from)} a ${formatDateOnly(data.to)}`;
}

export async function exportReportsToExcel(data: ReportExportData) {
  const ExcelJS = await import("exceljs");
  const branding = await loadExportBranding();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = branding.name;
  workbook.created = new Date();

  function addSheet(name: string, columns: string[], rows: (string | number)[][]) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    const header = sheet.getRow(1);
    columns.forEach((col, i) => {
      const cell = header.getCell(i + 1);
      cell.value = col;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
    });
    rows.forEach((row, rIdx) => {
      const excelRow = sheet.getRow(rIdx + 2);
      row.forEach((value, cIdx) => {
        const cell = excelRow.getCell(cIdx + 1);
        cell.value = value;
        if (typeof value === "number") cell.numFmt = "#,##0.00";
      });
      if (rIdx % 2 === 1) {
        excelRow.eachCell((cell) => {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F3" } };
        });
      }
    });
    columns.forEach((col, i) => {
      const maxLen = Math.max(col.length, ...rows.map((r) => String(r[i] ?? "").length));
      sheet.getColumn(i + 1).width = Math.min(Math.max(maxLen + 2, 10), 40);
    });
    return sheet;
  }

  const cover = workbook.addWorksheet("Resumo");
  let row = 1;
  if (branding.logoArrayBuffer) {
    const imageId = workbook.addImage({ buffer: branding.logoArrayBuffer as any, extension: branding.logoExtension ?? "png" });
    cover.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 56, height: 56 } });
    cover.getRow(1).height = 42;
  }
  cover.getCell(`B${row}`).value = branding.name;
  cover.getCell(`B${row}`).font = { size: 16, bold: true };
  row++;
  cover.getCell(`B${row}`).value = "Relatório de vendas";
  cover.getCell(`B${row}`).font = { size: 11, color: { argb: "FF6B6B6B" } };
  row++;
  cover.getCell(`B${row}`).value = `Período: ${periodLabel(data)}`;
  cover.getCell(`B${row}`).font = { size: 10 };
  row += 2;

  const summaryRows: [string, string | number][] = [
    ["Faturamento", data.summary?.total ?? 0],
    ["Vendas", data.summary?.saleCount ?? 0],
    ["Ticket médio", data.summary?.averageTicket ?? 0],
  ];
  for (const [label, value] of summaryRows) {
    cover.getCell(`B${row}`).value = label;
    cover.getCell(`B${row}`).font = { bold: true };
    cover.getCell(`C${row}`).value = value;
    if (typeof value === "number") cover.getCell(`C${row}`).numFmt = "#,##0.00";
    row++;
  }
  cover.getColumn(2).width = 20;
  cover.getColumn(3).width = 16;

  addSheet(
    "Por funcionário",
    ["Funcionário", "Faturamento", "Vendas"],
    data.byEmployee.map((r) => [r.name, r.total, r.saleCount]),
  );

  addSheet(
    "Por horário",
    ["Hora", "Faturamento", "Vendas"],
    data.byHour.map((r) => [`${r.hour}h`, r.total, r.saleCount]),
  );

  addSheet(
    "Por dia da semana",
    ["Dia", "Faturamento", "Vendas"],
    data.byWeekday.map((r) => [WEEKDAY_NAMES[r.weekday], r.total, r.saleCount]),
  );

  addSheet(
    "Curva ABC",
    ["Produto", "Quantidade", "Faturamento", "% acumulado", "Classe"],
    data.abcCurve.map((r) => [r.name, r.quantity, r.total, r.cumulativePercent, r.abcClass]),
  );

  addSheet(
    "Formas de pagamento",
    ["Método", "Bandeira", "Faturamento"],
    data.paymentMethods.map((r) => [r.method, r.cardBrand ?? "", r.total]),
  );

  addSheet(
    "Taxas de adquirente",
    ["Adquirente", "Bruto", "Líquido", "Taxa", "% taxa", "Transações"],
    data.acquirerFees.map((r) => [r.acquirerName ?? "", r.gross, r.net, r.fee, r.feePercent, r.transactionCount]),
  );

  addSheet(
    "Pagamentos a fornecedores",
    ["Data", "Fornecedor", "Valor", "Método"],
    data.supplierPayments.map((r) => [new Date(r.paidAt).toLocaleString("pt-BR"), r.supplierName ?? "", r.amount, r.method ?? ""]),
  );

  addSheet(
    "Fechamento de caixa",
    ["Data", "Terminal", "Aberto por", "Troco inicial", "Fechado por", "Forma", "Bandeira", "Esperado", "Contado", "Diferença", "Justificativa"],
    data.cashClosings.flatMap((c) =>
      c.lines.map((l) => [
        new Date(c.createdAt).toLocaleString("pt-BR"),
        c.terminalLabel,
        c.openedByName ?? "",
        c.openingAmount ?? "",
        c.employeeName ?? "",
        l.method,
        l.cardBrand ?? "",
        l.expectedAmount,
        l.countedAmount,
        l.difference,
        c.note ?? "",
      ]),
    ),
  );

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `relatorio-${data.from}-a-${data.to}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportReportsToPdf(data: ReportExportData) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const branding = await loadExportBranding();

  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 15;

  if (branding.logoDataUrl) {
    try {
      doc.addImage(branding.logoDataUrl, 14, y - 6, 16, 16);
    } catch {
      // formato de imagem que o jsPDF não decodifica — segue sem logo, não trava o relatório
    }
  }
  doc.setFontSize(16);
  doc.text(branding.name, branding.logoDataUrl ? 34 : 14, y + 2);
  doc.setFontSize(10);
  doc.setTextColor(120);
  doc.text("Relatório de vendas", branding.logoDataUrl ? 34 : 14, y + 8);
  doc.setTextColor(0);
  y += 16;

  doc.setDrawColor(225);
  doc.line(14, y, pageWidth - 14, y);
  y += 7;

  doc.setFontSize(10);
  doc.text(`Período: ${periodLabel(data)}`, 14, y);
  y += 7;

  doc.setFontSize(11);
  doc.text(
    `Faturamento: R$ ${(data.summary?.total ?? 0).toFixed(2)}   Vendas: ${data.summary?.saleCount ?? 0}   Ticket médio: R$ ${(data.summary?.averageTicket ?? 0).toFixed(2)}`,
    14,
    y,
  );
  y += 8;

  function section(title: string, head: string[], rows: (string | number)[][]) {
    if (rows.length === 0) return;
    doc.setFontSize(12);
    doc.text(title, 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [head],
      body: rows,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [20, 20, 20] },
      alternateRowStyles: { fillColor: [245, 245, 243] },
      margin: { left: 14, right: 14 },
    });
    // @ts-expect-error -- jspdf-autotable augments doc with lastAutoTable at runtime
    y = doc.lastAutoTable.finalY + 10;
    if (y > 260) {
      doc.addPage();
      y = 15;
    }
  }

  section(
    "Vendas por funcionário",
    ["Funcionário", "Faturamento", "Vendas"],
    data.byEmployee.map((r) => [r.name, `R$ ${r.total.toFixed(2)}`, r.saleCount]),
  );

  section(
    "Vendas por horário",
    ["Hora", "Faturamento", "Vendas"],
    data.byHour.filter((r) => r.total > 0).map((r) => [`${r.hour}h`, `R$ ${r.total.toFixed(2)}`, r.saleCount]),
  );

  section(
    "Vendas por dia da semana",
    ["Dia", "Faturamento", "Vendas"],
    data.byWeekday.filter((r) => r.total > 0).map((r) => [WEEKDAY_NAMES[r.weekday], `R$ ${r.total.toFixed(2)}`, r.saleCount]),
  );

  section(
    "Curva ABC de produtos",
    ["Produto", "Qtd", "Faturamento", "% acumulado", "Classe"],
    data.abcCurve.map((r) => [r.name, r.quantity, `R$ ${r.total.toFixed(2)}`, `${r.cumulativePercent.toFixed(1)}%`, r.abcClass]),
  );

  section(
    "Formas de pagamento",
    ["Método", "Bandeira", "Faturamento"],
    data.paymentMethods.map((r) => [r.method, r.cardBrand ?? "—", `R$ ${r.total.toFixed(2)}`]),
  );

  section(
    "Taxas de adquirente",
    ["Adquirente", "Bruto", "Líquido", "Taxa", "% taxa"],
    data.acquirerFees.map((r) => [r.acquirerName ?? "—", `R$ ${r.gross.toFixed(2)}`, `R$ ${r.net.toFixed(2)}`, `R$ ${r.fee.toFixed(2)}`, `${r.feePercent.toFixed(2)}%`]),
  );

  section(
    "Pagamentos a fornecedores",
    ["Data", "Fornecedor", "Valor", "Método"],
    data.supplierPayments.map((r) => [new Date(r.paidAt).toLocaleString("pt-BR"), r.supplierName ?? "—", `R$ ${r.amount.toFixed(2)}`, r.method ?? "—"]),
  );

  section(
    "Fechamento de caixa",
    ["Data", "Terminal", "Forma", "Esperado", "Contado", "Diferença"],
    data.cashClosings.flatMap((c) =>
      c.lines.map((l) => [
        new Date(c.createdAt).toLocaleString("pt-BR"),
        c.terminalLabel,
        l.cardBrand ? `${l.method} (${l.cardBrand})` : l.method,
        `R$ ${l.expectedAmount.toFixed(2)}`,
        `R$ ${l.countedAmount.toFixed(2)}`,
        `R$ ${l.difference.toFixed(2)}`,
      ]),
    ),
  );

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")}`, 14, 290);
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, 290, { align: "right" });
  }

  doc.save(`relatorio-${data.from}-a-${data.to}.pdf`);
}
