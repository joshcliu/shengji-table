import { get, post, failure, PUBLIC_CLASSIC } from "@/lib/rooms-server";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    return await get(request, PUBLIC_CLASSIC);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    return await post(request, PUBLIC_CLASSIC);
  } catch (error) {
    return failure(error);
  }
}
