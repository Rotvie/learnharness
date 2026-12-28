import { listVoiceSessions, startVoiceSession } from "@/src/server";
export const dynamic = "force-dynamic";
export const GET = listVoiceSessions;
// Next.js passes a second argument, which is not a planner.
export const POST = (request: Request) => startVoiceSession(request);
