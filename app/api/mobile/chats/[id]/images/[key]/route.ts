import { getMobileSessionImage } from "@/src/server";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; key: string }> }) {
	const { id, key } = await params;
	return getMobileSessionImage(id, key);
}
