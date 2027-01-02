import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  useGetMyOrganization,
  useUpdateOrganization,
  getGetMyOrganizationQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Building2, Mail, Image, CheckCircle2 } from "lucide-react";
import { useSearch } from "wouter";
import { apiUrl } from "@/lib/utils";

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email"),
  logoUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
});

type SettingsForm = z.infer<typeof formSchema>;

export default function Settings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: org, isLoading } = useGetMyOrganization({
    query: { queryKey: getGetMyOrganizationQueryKey() },
  });

  const searchString = useSearch();
  const [gmail, setGmail] = useState<{ enabled?: boolean; connected: boolean; email: string | null; configured: boolean } | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);

  function loadGmail() {
    fetch(apiUrl("/api/oauth/gmail/status"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setGmail(d))
      .catch(() => setGmail(null));
  }

  useEffect(() => {
    loadGmail();
    const params = new URLSearchParams(searchString);
    if (params.get("gmail") === "connected") toast({ title: "Gmail connected", description: "Certificates will be sent from this account." });
    if (params.get("gmail") === "error") toast({ title: "Gmail connection failed", variant: "destructive" });
    if (params.get("gmail") === "disabled") toast({ title: "Gmail OAuth is disabled on the server", variant: "destructive" });
  }, [searchString]);

  async function connectGmail() {
    setGmailBusy(true);
    try {
      const res = await fetch(apiUrl("/api/oauth/gmail/start"));
      const data = await res.json();
      if (!res.ok || !data.url) {
        toast({ title: data?.error || "Gmail is not configured", variant: "destructive" });
        return;
      }
      window.location.href = data.url;
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setGmailBusy(false);
    }
  }

  async function disconnectGmail() {
    setGmailBusy(true);
    try {
      await fetch(apiUrl("/api/oauth/gmail/disconnect"), { method: "POST" });
      toast({ title: "Gmail disconnected" });
      loadGmail();
    } finally {
      setGmailBusy(false);
    }
  }

  const form = useForm<SettingsForm>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", email: "", logoUrl: "" },
  });

  useEffect(() => {
    if (org) {
      form.reset({
        name: org.name,
        email: org.email,
        logoUrl: org.logoUrl ?? "",
      });
    }
  }, [org, form]);

  const updateMutation = useUpdateOrganization({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMyOrganizationQueryKey() });
        toast({ title: "Settings saved", description: "Your organization profile has been updated." });
      },
      onError: () => toast({ title: "Failed to save settings", variant: "destructive" }),
    },
  });

  function onSubmit(data: SettingsForm) {
    updateMutation.mutate({
      data: {
        name: data.name,
        email: data.email,
        logoUrl: data.logoUrl || null,
      },
    });
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 max-w-2xl">
      <div>
        <h1 className="text-3xl font-bold text-[#1a2b4c] tracking-tight">Settings</h1>
        <p className="text-gray-500 mt-1">Manage your organization profile.</p>
      </div>

      <Card className="border-0 shadow-sm ring-1 ring-gray-100">
        <CardHeader>
          <CardTitle className="text-lg text-[#1a2b4c] flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Organization Profile
          </CardTitle>
          <CardDescription>
            This information appears on your certificates and verification pages.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5" /> Organization Name
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="Acme University" {...field} data-testid="input-org-name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5" /> Contact Email
                      </FormLabel>
                      <FormControl>
                        <Input type="email" placeholder="admin@acme.edu" {...field} data-testid="input-org-email" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="logoUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="flex items-center gap-1.5">
                        <Image className="h-3.5 w-3.5" /> Logo URL (optional)
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="https://your-domain.com/logo.png" {...field} data-testid="input-logo-url" />
                      </FormControl>
                      <FormMessage />
                      {field.value && (
                        <div className="mt-2 p-3 bg-slate-50 rounded-lg flex items-center gap-3">
                          <img
                            src={field.value}
                            alt="Logo preview"
                            className="h-10 w-10 object-contain rounded"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                          />
                          <span className="text-xs text-gray-500">Logo preview</span>
                        </div>
                      )}
                    </FormItem>
                  )}
                />

                <div className="pt-2">
                  <Button
                    type="submit"
                    className="bg-[#1a2b4c] hover:bg-[#1a2b4c]/90 text-white gap-2"
                    disabled={updateMutation.isPending}
                    data-testid="button-save-settings"
                  >
                    {updateMutation.isPending ? (
                      "Saving..."
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Save Changes
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </Form>
          )}
        </CardContent>
      </Card>

      <Card className="border-0 shadow-sm ring-1 ring-gray-100">
        <CardHeader>
          <CardTitle className="text-lg text-[#1a2b4c] flex items-center gap-2">
            <Mail className="h-5 w-5" />
            Email sending (Gmail)
          </CardTitle>
          <CardDescription>
            Connect your Gmail account and certificates are sent from your own address. Otherwise the server's SMTP settings are used.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {gmail?.connected ? (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm">
                Connected as <span className="font-medium">{gmail.email}</span>
              </p>
              <Button variant="outline" onClick={disconnectGmail} disabled={gmailBusy} data-testid="button-gmail-disconnect">
                Disconnect
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-muted-foreground">
                {gmail?.enabled === false
                  ? "Gmail OAuth is currently disabled on the server. Certificates are sent using the server SMTP settings."
                  : gmail?.configured === false
                  ? "Gmail is not configured on the server yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI)."
                  : "No Gmail account connected."}
              </p>
              <Button
                onClick={connectGmail}
                disabled={gmailBusy || gmail?.enabled === false}
                className="bg-[#1a2b4c] text-white"
                data-testid="button-gmail-connect"
              >
                {gmailBusy ? "Opening…" : "Connect Gmail"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {org && (
        <Card className="border-0 shadow-sm ring-1 ring-gray-100">
          <CardHeader>
            <CardTitle className="text-sm text-gray-500 font-medium">Account Info</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">Organization ID</span>
              <code className="text-xs text-gray-600 bg-gray-100 px-2 py-0.5 rounded">{org.id}</code>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Member since</span>
              <span className="text-gray-700">
                {new Date(org.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long" })}
              </span>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
