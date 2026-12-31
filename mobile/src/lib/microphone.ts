import { Platform } from "react-native";
import { AudioDeviceModule, AudioEngineMuteMode } from "@livekit/react-native";

/**
 * Mutes in the call's own mixer. By default WebRTC mutes through iOS, which
 * keeps that state after the call: hanging up mutes, and the next call in the
 * same run of the app starts, and stays, deaf.
 */
export async function muteInMixer(): Promise<void> {
  if (Platform.OS !== "ios") return;
  await AudioDeviceModule.setMuteMode(AudioEngineMuteMode.InputMixer);
}
