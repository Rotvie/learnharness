import { continueVoiceSession } from "@/src/server";
export const dynamic = "force-dynamic";
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	return continueVoiceSession((await params).id);
}
