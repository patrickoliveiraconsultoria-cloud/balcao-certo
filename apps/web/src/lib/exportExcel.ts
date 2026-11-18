import { loadExportBranding } from "./exportBranding";

/** Linhas que viram um .xlsx com cara de sistema de verdade: logo, nome da loja, cabeçalho em negrito e colunas no tamanho certo — não só uma tabela crua. */
export async function exportRowsToExcel(filename: string, sheetName: string, rows: Record<string, unknown>[]) {
  const ExcelJS = await import("exceljs");
  const branding = await loadExportBranding();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = branding.name;
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 4 }] });

  let headerRowIndex = 1;
  if (branding.logoArrayBuffer) {
    const imageId = workbook.addImage({ buffer: branding.logoArrayBuffer as any, extension: branding.logoExtension ?? "png" });
    sheet.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 48, height: 48 } });
    sheet.getRow(1).height = 36;
  }

  sheet.getCell("B1").value = branding.name;
  sheet.getCell("B1").font = { size: 14, bold: true };
  sheet.getCell("B2").value = sheetName;
  sheet.getCell("B2").font = { size: 10, color: { argb: "FF6B6B6B" } };
  sheet.getCell("B3").value = `Gerado em ${new Date().toLocaleString("pt-BR")}`;
  sheet.getCell("B3").font = { size: 9, italic: true, color: { argb: "FF9A9A9A" } };
  headerRowIndex = 5;

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const headerRow = sheet.getRow(headerRowIndex);
  columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
    cell.alignment = { vertical: "middle" };
  });
  headerRow.commit();

  rows.forEach((row, rIdx) => {
    const excelRow = sheet.getRow(headerRowIndex + 1 + rIdx);
    columns.forEach((col, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = row[col] as any;
      if (typeof row[col] === "number") cell.numFmt = "#,##0.00";
    });
    if (rIdx % 2 === 1) {
      excelRow.eachCell((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F3" } };
      });
    }
  });

  columns.forEach((col, i) => {
    const maxContentLength = Math.max(col.length, ...rows.map((r) => String(r[col] ?? "").length));
    sheet.getColumn(i + 1).width = Math.min(Math.max(maxContentLength + 2, 10), 40);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
