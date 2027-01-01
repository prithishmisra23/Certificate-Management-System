import { useState } from "react";
import { useRoute } from "wouter";
import { useAuth } from "@clerk/react";
import { useVerifyCertificate, getVerifyCertificateQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ShieldCheck,
  ShieldX,
  Download,
  Link2,
  Linkedin,
  Award,
  CalendarDays,
  Building2,
  User,
} from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";

export default function Verify() {
  const [, params] = useRoute("/verify/:certificateId");
  const { toast } = useToast();
  const certificateId = params?.certificateId ?? "";
  const { isSignedIn } = useAuth();
  const [saving, setSaving] = useState(false);

  async function saveToProfile() {
    if (!isSignedIn) return;
    setSaving(true);
    try {
      const res = await fetch("/api/me/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ certificateId }),
      });
      if (res.ok) toast({ title: "Saved to your profile" });
      else toast({ title: "Could not save the certificate", variant: "destructive" });
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const { data, isLoading, isError } = useVerifyCertificate(certificateId, {
    query: {
      enabled: !!certificateId,
      queryKey: getVerifyCertificateQueryKey(certificateId),
      retry: false,
    },
  });

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-[#1a2b4c] text-white py-4 px-6 flex items-center gap-3 shadow-sm">
        <div className="h-7 w-7 bg-[#f5b027] rounded flex items-center justify-center text-[#1a2b4c] font-bold text-base">
          C
        </div>
        <span className="text-lg font-bold tracking-tight">CertStack</span>
        <span className="ml-2 text-gray-400 text-sm">Certificate Verification</span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {isLoading ? (
          <Card className="w-full max-w-xl border-0 shadow-lg">
            <CardContent className="py-12 space-y-4">
              <Skeleton className="h-16 w-16 rounded-full mx-auto" />
              <Skeleton className="h-6 w-48 mx-auto" />
              <Skeleton className="h-4 w-72 mx-auto" />
              <div className="grid grid-cols-2 gap-4 mt-6">
                {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
              </div>
            </CardContent>
          </Card>
        ) : isError || !data || !data.valid ? (
          <Card className="w-full max-w-md border-0 shadow-lg text-center">
            <CardContent className="py-12">
              <ShieldX className="h-16 w-16 text-red-400 mx-auto mb-4" />
              <h2 className="text-xl font-bold text-gray-800 mb-2">Certificate Not Found</h2>
              <p className="text-gray-500 text-sm mb-2">
                This certificate could not be verified. It may have been revoked or the ID is invalid.
              </p>
              <code className="text-xs text-gray-400 bg-gray-100 px-3 py-1 rounded mt-2 inline-block">
                {certificateId}
              </code>
            </CardContent>
          </Card>
        ) : (
          <div className="w-full max-w-xl space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <Card className="certificate-print border-0 shadow-lg overflow-hidden">
              <div className="no-print bg-[#1a2b4c] px-6 py-5 flex items-center gap-4">
                <div className="h-14 w-14 bg-green-500 rounded-full flex items-center justify-center flex-shrink-0">
                  <ShieldCheck className="h-8 w-8 text-white" />
                </div>
                <div>
                  <Badge className="bg-green-100 text-green-800 border-green-200 mb-1">Verified</Badge>
                  <h1 className="text-white font-bold text-lg leading-tight">{data.eventName}</h1>
                </div>
              </div>

              <CardContent className="py-6 space-y-5">
                <section className="certificate-sheet rounded-lg border-[5px] border-double border-[#c49a45] bg-[#fffdf7] px-8 py-10 text-center text-[#1a2b4c]">
                  <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#9a762f]">CertStack Verified Credential</p>
                  <h2 className="mt-5 font-serif text-3xl font-bold tracking-wide">Certificate of Completion</h2>
                  <p className="mt-6 text-sm text-slate-500">This certificate is proudly presented to</p>
                  <p className="mt-3 break-words font-serif text-4xl font-semibold">{data.recipientName}</p>
                  <div className="mx-auto mt-4 h-px w-3/4 bg-[#c49a45]" />
                  <p className="mt-5 text-sm text-slate-500">for successfully completing</p>
                  <p className="mt-2 font-serif text-2xl font-semibold">{data.eventName}</p>
                  <p className="mt-8 text-sm">Issued by <strong>{data.issuerOrganization}</strong></p>
                  <p className="mt-2 text-xs text-slate-500">{format(new Date(data.issueDate), "MMMM d, yyyy")}</p>
                  <p className="mt-7 break-all font-mono text-[10px] text-slate-500">Credential ID · {data.certificateId}</p>
                </section>

                <div className="verification-details grid grid-cols-2 gap-4">
                  <InfoBlock icon={User} label="Recipient" value={data.recipientName} />
                  <InfoBlock icon={Building2} label="Issued By" value={data.issuerOrganization} />
                  <InfoBlock icon={Award} label="Certificate ID" value={data.certificateId} mono />
                  <InfoBlock
                    icon={CalendarDays}
                    label="Issue Date"
                    value={format(new Date(data.issueDate), "MMMM d, yyyy")}
                  />
                </div>

                <div className="no-print flex flex-col sm:flex-row gap-3 pt-2 border-t border-gray-100">
                  {data.fileUrl ? (
                    <Button
                      asChild
                      className="flex-1 bg-[#1a2b4c] text-white gap-2"
                      data-testid="button-download"
                    >
                      <a href={data.fileUrl} download>
                        <Download className="h-4 w-4" />
                        Download Certificate
                      </a>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      className="flex-1 bg-[#1a2b4c] text-white gap-2"
                      data-testid="button-print-certificate"
                    >
                      <a href={`/api/verify/${encodeURIComponent(data.certificateId)}/certificate.pdf`} target="_blank" rel="noopener noreferrer">
                        <Download className="h-4 w-4" />
                        Download PDF
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    className="flex-1 gap-2"
                    onClick={() => {
                      navigator.clipboard.writeText(window.location.href);
                      toast({ title: "Verification link copied" });
                    }}
                    data-testid="button-copy-link"
                  >
                    <Link2 className="h-4 w-4" />
                    Copy Link
                  </Button>
                  {isSignedIn ? (
                    <Button
                      variant="outline"
                      className="flex-1 gap-2"
                      onClick={saveToProfile}
                      disabled={saving}
                      data-testid="button-save-profile"
                    >
                      <Award className="h-4 w-4" />
                      {saving ? "Saving…" : "Save to my profile"}
                    </Button>
                  ) : (
                    <Button asChild variant="outline" className="flex-1 gap-2" data-testid="button-signin-save">
                      <a href="/sign-in">
                        <Award className="h-4 w-4" />
                        Sign in to save
                      </a>
                    </Button>
                  )}
                  <Button
                    asChild
                    variant="outline"
                    className="flex-1 gap-2 border-[#0077b5] text-[#0077b5] hover:bg-[#0077b5] hover:text-white"
                    data-testid="button-linkedin"
                  >
                    <a href={data.linkedInUrl} target="_blank" rel="noopener noreferrer">
                      <Linkedin className="h-4 w-4" />
                      Add to LinkedIn
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <p className="text-center text-xs text-gray-400">
              Powered by CertStack — Secure certificate verification
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function InfoBlock({
  icon: Icon,
  label,
  value,
  mono,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="bg-slate-50 rounded-lg px-4 py-3">
      <div className="flex items-center gap-1.5 text-gray-400 mb-1">
        <Icon className="h-3.5 w-3.5" />
        <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
      </div>
      <p className={`text-sm font-semibold text-gray-800 break-all ${mono ? "font-mono text-xs" : ""}`}>
        {value}
      </p>
    </div>
  );
}
