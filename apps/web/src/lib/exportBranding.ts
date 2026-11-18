import { getBranding } from "./branding";

export interface ExportBranding {
  name: string;
  logoArrayBuffer: ArrayBuffer | null;
  logoExtension: "png" | "jpeg" | null;
  logoDataUrl: string | null;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

/** Loja + logo carregados uma vez, prontos tanto pro exceljs (ArrayBuffer) quanto pro jsPDF (data URL). */
export async function loadExportBranding(): Promise<ExportBranding> {
  const branding = await getBranding();
  const name = branding?.name ?? "Pata Beer";
  if (!branding?.logoUrl) return { name, logoArrayBuffer: null, logoExtension: null, logoDataUrl: null };

  try {
    const url = branding.logoUrl.startsWith("http") ? branding.logoUrl : `${API_URL}${branding.logoUrl}`;
    const res = await fetch(url);
    if (!res.ok) return { name, logoArrayBuffer: null, logoExtension: null, logoDataUrl: null };
    const blob = await res.blob();
    const extension: "png" | "jpeg" = blob.type.includes("png") ? "png" : "jpeg";
    const arrayBuffer = await blob.arrayBuffer();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { name, logoArrayBuffer: arrayBuffer, logoExtension: extension, logoDataUrl: dataUrl };
  } catch {
    return { name, logoArrayBuffer: null, logoExtension: null, logoDataUrl: null };
  }
}
