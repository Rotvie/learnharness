import { deleteVoiceSession, getVoiceSession, updateVoiceSession } from "@/src/server";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
	return getVoiceSession((await params).id);
}
export async function POST(request: Request, { params }: Context) {
	return updateVoiceSession((await params).id, request);
}
export async function DELETE(_request: Request, { params }: Context) {
	return deleteVoiceSession((await params).id);
}
