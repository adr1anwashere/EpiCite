import { getSampleBibText } from "@/server/store";


export async function GET() {
  return new Response(getSampleBibText(), {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
