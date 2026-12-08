import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ApiError, UNAUTHORIZED_EVENT } from "@/api/client";
import { SignedOut } from "./SignedOut";
import { AppShell } from "./AppShell";
import { ExploreWorkspace } from "./ExploreWorkspace";
import { ExperimentWorkspace } from "@/features/experiment/ExperimentWorkspace";
import { ResultsWorkspace } from "@/features/results/ResultsWorkspace";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // a refused window will not be accepted on retry
      // a 4xx (refused window, missing file, bad settings) will not change on retry
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    const onRefused = () => {
      setRefused(true);
      queryClient.cancelQueries();
      queryClient.getQueryCache().clear();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onRefused);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onRefused);
  }, []);
  if (refused) return <SignedOut />;
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<ExploreWorkspace />} />
            <Route path="experiment" element={<ExperimentWorkspace />} />
            <Route path="results/*" element={<ResultsWorkspace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
