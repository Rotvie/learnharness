import { requireOptionalNativeModule } from "expo";

const native = requireOptionalNativeModule<{ isInputMuted(): boolean }>(
  "InputMute",
);

/** Whether iOS is muting this app's microphone: it records, but only silence.
 * A development build older than the module cannot tell. */
export const isInputMuted = () => native?.isInputMuted() ?? false;
