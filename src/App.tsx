import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { NotificationProvider } from "@/contexts/NotificationContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import TrainingDevGuard from "./pages/training/TrainingDevGuard";
import TrainingCatalog from "./pages/training/TrainingCatalog";
import TrainingComingSoon from "./pages/TrainingComingSoon";
import TrainingManagement from "./pages/training/TrainingManagement";
import TrainingProgress from "./pages/training/TrainingProgress";
import ErrorBoundary from "@/components/ErrorBoundary";
import MeetingErrorBoundary from "@/components/MeetingErrorBoundary";
import { useUserPresence } from "@/hooks/useUserPresence";
import MandatoryLocationGate from "@/components/MandatoryLocationGate";
import Index from "./pages/Index";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";

import Products from "./pages/Products";
import ProductDetails from "./pages/ProductDetails";

import Users from "./pages/Users";
import InactiveUsers from "./pages/InactiveUsers";
import Downloads from "./pages/Downloads";
import FileManagement from "./pages/FileManagement";
import RecoveredFiles from "./pages/RecoveredFiles";
import Notifications from "./pages/Notifications";
import Reports from "./pages/Reports";
import Profile from "./pages/Profile";
import Help from "./pages/Help";
import Tickets from "./pages/Tickets";
import NewTicket from "./pages/NewTicket";
import TicketDetails from "./pages/TicketDetails";
import NotFound from "./pages/NotFound";
import Team from "./pages/Team";
import TimeClock from "./pages/TimeClock";
import Goals from "./pages/Goals";
import Updates from "./pages/Updates";
import Localizar from "./pages/Localizar";
import Prices from "./pages/Prices";
import Meetings from "./pages/Meetings";
import MeetingRoom from "./pages/MeetingRoom";
import GuestJoin from "./pages/GuestJoin";
import GuestMeetingRoom from "./pages/GuestMeetingRoom";

import CreationMaterials from "./pages/CreationMaterials";
import CRM from "./pages/CRM";
import CRMFeeder from "./pages/CRMFeeder";
import DigitaleAI from "./pages/DigitaleAI";
import ProspectingAI from "./pages/ProspectingAI";
import CddLeads from "./pages/CddLeads";
import Agendor from "./pages/Agendor";

import Agendamentos from "./pages/Agendamentos";
import AgendamentosCRM from "./pages/AgendamentosCRM";
import CrmCalendario from "./pages/CrmCalendario";
import CrmAgendamentos from "./pages/CrmAgendamentos";
import CrmAtendimento from "./pages/CrmAtendimento";


import Marketing from "./pages/Marketing";
import Depoimentos from "./pages/Depoimentos";
import RoomReservations from "./pages/RoomReservations";
import Recordings from "./pages/Recordings";
import Solicitacoes from "./pages/Solicitacoes";
import Reembolsos from "./pages/Reembolsos";
import FinanceiroReembolsos from "./pages/FinanceiroReembolsos";
import FinanceiroPontos from "./pages/FinanceiroPontos";
import FinanceiroRegistros from "./pages/FinanceiroRegistros";
import ErpSettings from "./pages/ErpSettings";
import AtendimentoDev from "./pages/AtendimentoDev";
import SAC from "./pages/SAC";
import SACDetails from "./pages/SACDetails";

const queryClient = new QueryClient();

// Component to track user presence and location
const PresenceTracker = ({ children }: { children: React.ReactNode }) => {
  useUserPresence();

  return (
    <MandatoryLocationGate>
      {children}
    </MandatoryLocationGate>
  );
};

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AuthProvider>
            <NotificationProvider>
              <PresenceTracker>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/login" element={<Login />} />
                  
                  {/* Protected Routes */}

                  {/* Treinamentos — acesso exclusivo DEV */}
                  <Route path="/treinamentos" element={<ProtectedRoute><TrainingCatalog /></ProtectedRoute>} />
                  <Route path="/treinamentos/gerenciamento" element={<ProtectedRoute><TrainingDevGuard><TrainingManagement /></TrainingDevGuard></ProtectedRoute>} />
                  <Route path="/treinamentos/progresso" element={<ProtectedRoute><TrainingDevGuard><TrainingProgress /></TrainingDevGuard></ProtectedRoute>} />
                  {/* DIGITALE_COMERCIAL_TREINAMENTO_V1 */}
                  <Route
                    path="/comercial/treinamento"
                    element={
                      <ProtectedRoute>
                        <TrainingComingSoon />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                  <Route path="/consulta-cnpj/*" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/produtos" element={<ProtectedRoute><Products /></ProtectedRoute>} />
                  <Route path="/produtos/:id" element={<ProtectedRoute><ProductDetails /></ProtectedRoute>} />
                  <Route path="/categorias" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'criacao', 'diretoria', 'gerente']}><Navigate to="/arquivos" replace /></ProtectedRoute>} />
                  <Route path="/usuarios" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'diretoria', 'gerente']}><Users /></ProtectedRoute>} />
                  <Route path="/inativos" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'diretoria', 'gerente']}><InactiveUsers /></ProtectedRoute>} />
                  <Route path="/equipe" element={<ProtectedRoute><Team /></ProtectedRoute>} />
                  <Route path="/arquivos" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'criacao', 'diretoria', 'gerente']}><FileManagement /></ProtectedRoute>} />
                  <Route path="/arquivos-recuperados" element={<ProtectedRoute allowedRoles={['dev', 'diretoria', 'gerente']}><RecoveredFiles /></ProtectedRoute>} />
                  <Route path="/material-criacao" element={<ProtectedRoute allowedRoles={['dev', 'criacao', 'marketing', 'diretoria', 'gerente']}><CreationMaterials /></ProtectedRoute>} />
                  <Route path="/downloads" element={<ProtectedRoute><Downloads /></ProtectedRoute>} />
                  <Route path="/notificacoes" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
                  <Route path="/relatorios" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'gerente', 'diretoria']}><Reports /></ProtectedRoute>} />
                  <Route path="/perfil" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
                  <Route path="/ajuda" element={<ProtectedRoute><Help /></ProtectedRoute>} />
                  <Route path="/tickets" element={<ProtectedRoute><Tickets /></ProtectedRoute>} />
                  <Route path="/tickets/novo" element={<ProtectedRoute><NewTicket /></ProtectedRoute>} />
                  <Route path="/tickets/:id" element={<ProtectedRoute><TicketDetails /></ProtectedRoute>} />
                  <Route path="/ponto" element={<ProtectedRoute><TimeClock /></ProtectedRoute>} />
                  <Route path="/localizar" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'diretoria', 'gerente']}><Localizar /></ProtectedRoute>} />
                  <Route path="/metas" element={<ProtectedRoute><Goals /></ProtectedRoute>} />
                  <Route path="/crm-alimentador" element={<ProtectedRoute allowedRoles={['dev', 'sdr', 'admin', 'diretoria', 'gerente']}><CRMFeeder /></ProtectedRoute>} />
                  <Route path="/crm" element={<ProtectedRoute allowedRoles={['dev', 'vendedor', 'gerente', 'admin', 'diretoria']}><CRM /></ProtectedRoute>} />
                  <Route path="/ia-digitale" element={<ProtectedRoute allowedEmails={['marketing@digitaletextil.com.br']}><DigitaleAI /></ProtectedRoute>} />
                  <Route path="/prospeccao-ia" element={<ProtectedRoute allowedEmails={['marketing@digitaletextil.com.br']}><ProspectingAI /></ProtectedRoute>} />
                  <Route path="/prospeccao-ia/cdd-leads" element={<ProtectedRoute allowedEmails={['marketing@digitaletextil.com.br']}><CddLeads /></ProtectedRoute>} />
                  <Route path="/agendor" element={<ProtectedRoute><Agendor /></ProtectedRoute>} />

                  <Route path="/agendamentos" element={<ProtectedRoute allowedRoles={['dev', 'vendedor', 'gerente', 'admin', 'diretoria']}><Agendamentos /></ProtectedRoute>} />
                  <Route path="/agendamentos-crm" element={<ProtectedRoute allowedRoles={['dev', 'sdr', 'diretoria', 'gerente']}><AgendamentosCRM /></ProtectedRoute>} />
                  <Route path="/crm-calendario" element={<ProtectedRoute allowedRoles={['dev', 'sdr', 'diretoria', 'gerente']}><CrmCalendario /></ProtectedRoute>} />
                  <Route path="/crm-agendamentos" element={<ProtectedRoute allowedRoles={['dev', 'sdr', 'diretoria', 'gerente']}><CrmAgendamentos /></ProtectedRoute>} />
            <Route path="/crm-atendimento" element={<ProtectedRoute allowedRoles={['dev', 'sdr', 'diretoria', 'gerente', 'vendedor', 'admin']}><CrmAtendimento /></ProtectedRoute>} />


                  <Route path="/precos" element={<ProtectedRoute><Prices /></ProtectedRoute>} />
                  <Route path="/atualizacoes" element={<ProtectedRoute><Updates /></ProtectedRoute>} />
                  <Route path="/marketing" element={<ProtectedRoute allowedRoles={['dev', 'marketing', 'diretoria', 'gerente']}><Marketing /></ProtectedRoute>} />
                  <Route path="/depoimentos" element={<ProtectedRoute allowedRoles={['dev', 'marketing', 'diretoria', 'gerente']}><Depoimentos /></ProtectedRoute>} />
                  <Route path="/reunioes" element={<ProtectedRoute><Meetings /></ProtectedRoute>} />
                  <Route path="/reserva-salas" element={<ProtectedRoute><RoomReservations /></ProtectedRoute>} />
                  <Route path="/gravacoes" element={<ProtectedRoute allowedRoles={['dev', 'diretoria', 'gerente']}><><Recordings /></></ProtectedRoute>} />
                  <Route path="/solicitacoes" element={<ProtectedRoute allowedRoles={['dev', 'marketing', 'diretoria', 'gerente']}><Solicitacoes /></ProtectedRoute>} />
                  <Route path="/reembolsos" element={<ProtectedRoute allowedRoles={['dev', 'admin', 'vendedor', 'diretoria', 'gerente']}><Reembolsos /></ProtectedRoute>} />
                  <Route path="/financeiro/reembolsos" element={<ProtectedRoute allowedRoles={['dev', 'financeiro', 'admin', 'diretoria', 'gerente']}><FinanceiroReembolsos /></ProtectedRoute>} />
                  <Route path="/financeiro/pontos" element={<ProtectedRoute allowedRoles={['dev', 'financeiro', 'admin', 'diretoria', 'gerente']}><FinanceiroPontos /></ProtectedRoute>} />
                   <Route path="/financeiro/registros" element={<ProtectedRoute allowedRoles={['dev', 'financeiro', 'admin', 'diretoria', 'gerente']}><FinanceiroRegistros /></ProtectedRoute>} />
                  <Route path="/atendimento-dev" element={<ProtectedRoute><TrainingDevGuard><AtendimentoDev /></TrainingDevGuard></ProtectedRoute>} />
                  <Route path="/configuracoes" element={<ProtectedRoute allowedRoles={['dev']}><ErpSettings /></ProtectedRoute>} />
                  <Route path="/sac" element={<ProtectedRoute><SAC /></ProtectedRoute>} />
                  <Route path="/sac/:id" element={<ProtectedRoute><SACDetails /></ProtectedRoute>} />
                  <Route path="/reuniao/:code" element={<ProtectedRoute><MeetingErrorBoundary><MeetingRoom /></MeetingErrorBoundary></ProtectedRoute>} />
                  
                  <Route path="/entrar/:code" element={<GuestJoin />} />
                  <Route path="/convidado/:code" element={<MeetingErrorBoundary><GuestMeetingRoom /></MeetingErrorBoundary>} />
                  
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </PresenceTracker>
            </NotificationProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
