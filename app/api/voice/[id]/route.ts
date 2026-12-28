import { getVoiceSession } from "@/src/server";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	return getVoiceSession((await params).id);
}
