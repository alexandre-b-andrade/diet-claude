import { Suspense, lazy, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import Layout from "./components/Layout";
import DashboardPage from "./pages/Dashboard";
import { getProfile } from "./lib/db";
import { useSettings } from "./lib/settings";

// Só a tela Hoje vem no pacote inicial; as outras são carregadas em separado.
const TELAS = {
  chat: () => import("./pages/Chat"),
  registros: () => import("./pages/Registros"),
  rapido: () => import("./pages/Rapido"),
  config: () => import("./pages/Settings"),
  combinados: () => import("./pages/Combinados"),
  onboarding: () => import("./pages/Onboarding"),
  relatorio: () => import("./pages/Relatorio"),
  setup: () => import("./pages/Setup"),
};
const ChatPage = lazy(TELAS.chat);
const RegistrosPage = lazy(TELAS.registros);
const RapidoPage = lazy(TELAS.rapido);
const SettingsPage = lazy(TELAS.config);
const CombinadosPage = lazy(TELAS.combinados);
const OnboardingPage = lazy(TELAS.onboarding);
const RelatorioPage = lazy(TELAS.relatorio);
const SetupPage = lazy(TELAS.setup);

export default function App() {
  const { apiKey } = useSettings();
  // undefined = carregando; null = ainda não existe perfil.
  const profile = useLiveQuery(async () => (await getProfile()) ?? null, []);

  // Com a tela inicial pronta, adianta as abas para a troca ser imediata.
  useEffect(() => {
    if (!apiKey) return;
    const id = setTimeout(() => void Promise.allSettled([TELAS.chat(), TELAS.registros(), TELAS.rapido(), TELAS.config()]), 1500);
    return () => clearTimeout(id);
  }, [apiKey]);

  if (apiKey && profile === undefined) return null; // aguardando IndexedDB

  // Primeiro uso: vai direto para a entrevista. Depois de pular ou concluir, entra pelo dashboard.
  const home = apiKey && !profile ? "/onboarding" : "/hoje";

  return (
    <HashRouter>
      <Suspense fallback={null}>
      <Routes>
        {!apiKey ? (
          <>
            <Route path="/setup" element={<SetupPage />} />
            <Route path="*" element={<Navigate to="/setup" replace />} />
          </>
        ) : (
          <Route element={<Layout />}>
            <Route index element={<Navigate to={home} replace />} />
            <Route path="/hoje" element={<DashboardPage />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/combinados" element={<CombinadosPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/chat/:conversationId" element={<ChatPage />} />
            <Route path="/rapido" element={<RapidoPage />} />
            <Route path="/registros/*" element={<RegistrosPage />} />
            <Route path="/config" element={<SettingsPage />} />
            <Route path="/relatorio" element={<div className="h-full overflow-y-auto"><RelatorioPage /></div>} />
            <Route path="*" element={<Navigate to={home} replace />} />
          </Route>
        )}
      </Routes>
      </Suspense>
    </HashRouter>
  );
}
