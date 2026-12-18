import { textoLlmsCompleto } from "@/lib/llms";

// El texto completo de las páginas públicas para asistentes (`lib/llms.ts`).
export const dynamic = "force-static";

export function GET() {
  return new Response(textoLlmsCompleto(), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
