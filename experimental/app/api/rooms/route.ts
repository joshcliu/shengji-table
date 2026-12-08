import { create, failure } from "@/lib/rooms-server";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    return await create(request);
  } catch (error) {
    return failure(error);
  }
}
