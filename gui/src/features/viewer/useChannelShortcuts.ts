import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { useApp } from "@/app/store";
import { percentileRange } from "./maths";

/** 1–9 and A: show or hide a channel, and stretch every shown channel to its 0.1–99.9 % range, as Display's Auto does. */
export function useChannelShortcuts(path: string) {
  const client = useQueryClient();
  const toggle = useCallback((i: number) => {
    const c = useApp.getState().channels[i];
    if (c) useApp.getState().updateChannel(i, { visible: !c.visible });
  }, []);
  const auto = useCallback(() => {
    useApp.getState().channels.forEach((c, i) => {
      if (!c.visible) return;
      client
        .fetchQuery({ queryKey: keys.histogram(path, i), queryFn: () => api.histogram(path, i), staleTime: Infinity })
        .then((h) => {
          const [min, max] = percentileRange(h.counts, 0.001, 0.999);
          useApp.getState().updateChannel(i, { min, max });
        })
        // Display says why a histogram could not be loaded; the key just leaves that channel as it was.
        .catch(() => undefined);
    });
  }, [client, path]);
  return { toggle, auto };
}
