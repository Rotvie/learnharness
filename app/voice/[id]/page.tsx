import { VoiceRecapScreen } from "@/components/voice-recap";

/** One spoken conversation, saved by the phone and read here. */
export default async function VoicePage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	return <VoiceRecapScreen key={id} id={id} />;
}
