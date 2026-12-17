import { textoLlms } from "@/lib/llms";

// Se arma al compilar desde las mismas fuentes que las páginas (`lib/llms.ts`).
export const dynamic = "force-static";

export function GET() {
  return new Response(textoLlms(), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
