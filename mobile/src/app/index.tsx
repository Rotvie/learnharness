import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SessionList } from "../components/SessionList";
import { useSplit } from "../state/useSplit";
import { ui } from "../theme";

export default function SessionsScreen() {
  // On a wide iPad the list is already beside this page.
  if (useSplit())
    return (
      <View style={[ui.screen, styles.choose]}>
        <Text style={[ui.label, ui.muted]}>Choose a session.</Text>
      </View>
    );
  return (
    <SafeAreaView style={ui.screen} edges={["top", "left", "right"]}>
      <SessionList />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  choose: { alignItems: "center", justifyContent: "center" },
});
