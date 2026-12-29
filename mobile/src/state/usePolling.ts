import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { RpcError } from "../lib/transport";
import { useConnection } from "./Connection";

export function usePolling<T extends object>(path: string) {
  const { status, scope, request } = useConnection();
  const key = `${scope}:${path}`;
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: string | null;
    gone?: boolean;
  }>({ key: "", data: null, error: null });
  const generation = useRef(0);
  const pending = useRef(false);
  const dataRef = useRef<T | null>(null);
  useEffect(() => {
    generation.current++;
    pending.current = false;
    dataRef.current = null;
  }, [key]);
  const refresh = useCallback(async () => {
    if (status !== "connected" || pending.current) return;
    const version = generation.current;
    pending.current = true;
    try {
      const response = await request<T>("GET", path);
      if (version === generation.current) {
        setState({ key, data: response, error: null });
        dataRef.current = response;
      }
    } catch (e) {
      if (version === generation.current)
        setState({
          key,
          data: dataRef.current,
          error: e instanceof Error ? e.message : "Could not refresh.",
          gone: e instanceof RpcError && e.status === 404,
        });
    } finally {
      if (version === generation.current) pending.current = false;
    }
  }, [request, status, path, key]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let timer: ReturnType<typeof setTimeout>;
      const tick = async () => {
        if (AppState.currentState === "active") await refresh();
        if (alive)
          timer = setTimeout(
            tick,
            (dataRef.current as { busy?: boolean } | null)?.busy ? 1000 : 4000,
          );
      };
      void tick();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [refresh]),
  );
  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : null,
    /** The computer no longer has it: `data` is only what was read before. */
    gone: state.key === key && !!state.gone,
    refresh,
  };
}
