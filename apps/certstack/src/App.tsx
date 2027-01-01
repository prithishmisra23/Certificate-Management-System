import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ClerkProvider, SignIn, SignUp, useClerk, useAuth } from "@clerk/react";
import { useEffect, useRef } from "react";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Templates from "@/pages/templates";
import Certificates from "@/pages/certificates";
import UploadCsv from "@/pages/upload-csv";
import Generate from "@/pages/generate";
import MyCertificates from "@/pages/my-certificates";
import Verify from "@/pages/verify";
import Settings from "@/pages/settings";
import Setup from "@/pages/setup";
import { AppLayout } from "@/components/layout";

const queryClient = new QueryClient();
const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    return addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        client.clear();
      }
      prevUserIdRef.current = userId;
    });
  }, [addListener, client]);
  return null;
}

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-4">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-4">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

function HomeRedirect() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation("/dashboard");
  }, [setLocation]);
  return null;
}

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { isSignedIn, isLoaded } = useAuth();
  if (!isLoaded) return null;
  if (!isSignedIn) return <SignInPage />;
  return <AppLayout>{children}</AppLayout>;
}

function App() {
  if (!clerkPubKey) {
    return <div className="p-8 text-red-600">Missing VITE_CLERK_PUBLISHABLE_KEY</div>;
  }

  return (
    <WouterRouter base={basePath}>
      <ClerkProvider
        publishableKey={clerkPubKey}
        signInUrl={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      >
        <QueryClientProvider client={queryClient}>
          <ClerkQueryClientCacheInvalidator />
          <TooltipProvider>
            <Switch>
              <Route path="/sign-in/*?" component={SignInPage} />
              <Route path="/sign-up/*?" component={SignUpPage} />
              <Route path="/verify/:certificateId" component={Verify} />
              <Route path="/setup" component={Setup} />
              <Route path="/" component={() => <ProtectedLayout><HomeRedirect /></ProtectedLayout>} />
              <Route path="/dashboard" component={() => <ProtectedLayout><Dashboard /></ProtectedLayout>} />
              <Route path="/templates" component={() => <ProtectedLayout><Templates /></ProtectedLayout>} />
              <Route path="/generate" component={() => <ProtectedLayout><Generate /></ProtectedLayout>} />
              <Route path="/my-certificates" component={() => <ProtectedLayout><MyCertificates /></ProtectedLayout>} />
              <Route path="/certificates/upload" component={() => <ProtectedLayout><UploadCsv /></ProtectedLayout>} />
              <Route path="/certificates" component={() => <ProtectedLayout><Certificates /></ProtectedLayout>} />
              <Route path="/settings" component={() => <ProtectedLayout><Settings /></ProtectedLayout>} />
              <Route component={NotFound} />
            </Switch>
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ClerkProvider>
    </WouterRouter>
  );
}

export default App;
