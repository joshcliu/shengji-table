import { get, post, failure } from "@/lib/rooms-server";
import { SHARED_TABLE_CODE } from "@/lib/game/room";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    return await get(request, SHARED_TABLE_CODE);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    return await post(request, SHARED_TABLE_CODE);
  } catch (error) {
    return failure(error);
  }
}
