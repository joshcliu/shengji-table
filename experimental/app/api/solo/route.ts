import { failure, get, post, SOLO_TABLE } from "@/lib/rooms-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    return await get(request, SOLO_TABLE);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    return await post(request, SOLO_TABLE);
  } catch (error) {
    return failure(error);
  }
}
