import { get, post, failure } from "@/lib/rooms-server";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ code: string }> };
export async function GET(request: Request, context: Context) {
  try {
    return await get(request, (await context.params).code.toUpperCase());
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request, context: Context) {
  try {
    return await post(request, (await context.params).code.toUpperCase());
  } catch (error) {
    return failure(error);
  }
}
