import { createContext, useContext, type ReactNode } from "react";

interface ApiContextValue {
  baseUrl: string;
}

const ApiContext = createContext<ApiContextValue>({
  baseUrl: "/api/drones",
});

export function useApiContext(): ApiContextValue {
  return useContext(ApiContext);
}

interface ApiProviderProps {
  baseUrl?: string;
  children: ReactNode;
}

export function ApiProvider({ baseUrl = "/api/drones", children }: ApiProviderProps) {
  return <ApiContext.Provider value={{ baseUrl }}>{children}</ApiContext.Provider>;
}
