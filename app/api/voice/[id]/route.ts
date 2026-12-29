import { deleteVoiceSession, getVoiceSession } from "@/src/server";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	return getVoiceSession((await params).id);
}
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	return deleteVoiceSession((await params).id);
}
