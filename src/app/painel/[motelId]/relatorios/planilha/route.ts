import { NextResponse, type NextRequest } from "next/server";
import { can, requireMotel } from "@/lib/motel-access";
import { loadReport } from "@/lib/reports-data";
import { reportCsv } from "@/lib/reports-calc";

export const dynamic = "force-dynamic";

// Baixa o relatorio do periodo em planilha (CSV). Mesma checagem da tela:
// so o proprietario do motel, conferido no banco.
export async function GET(request: NextRequest, { params }: { params: Promise<{ motelId: string }> }) {
  const { motelId } = await params;
  const ctx = await requireMotel(motelId);
  if (!ctx || !can(ctx.role).reports) return new NextResponse("Não encontrado", { status: 404 });

  const sp = request.nextUrl.searchParams;
  const r = await loadReport(ctx, sp.get("de") ?? undefined, sp.get("ate") ?? undefined);
  const slug = ctx.motel.slug.replace(/[^a-z0-9-]/gi, "") || "motel";
  return new NextResponse(reportCsv(ctx.motel.name, r), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="relatorio-${slug}-${r.from}-a-${r.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
