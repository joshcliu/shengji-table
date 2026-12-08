import { get, post, failure, PUBLIC_FRIENDS } from "@/lib/rooms-server";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    return await get(request, PUBLIC_FRIENDS);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    return await post(request, PUBLIC_FRIENDS);
  } catch (error) {
    return failure(error);
  }
}
