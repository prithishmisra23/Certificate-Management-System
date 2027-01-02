import { useEffect, useState } from "react";
import {
  useListCertificates,
  useDeleteCertificate,
  useSendCertificateEmail,
  useSendBulkEmails,
  getListCertificatesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  Award,
  Mail,
  Trash2,
  Search,
  ChevronLeft,
  ChevronRight,
  Link2,
  CheckCircle2,
  Clock,
  XCircle,
  Upload,
  SendHorizontal,
  Download,
  ImagePlus,
} from "lucide-react";
import { format } from "date-fns";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/utils";

function EmailStatusBadge({ status }: { status: string }) {
  if (status === "sent")
    return <Badge className="bg-green-100 text-green-700 border-green-200 gap-1"><CheckCircle2 className="h-3 w-3" />Sent</Badge>;
  if (status === "failed")
    return <Badge className="bg-red-100 text-red-700 border-red-200 gap-1"><XCircle className="h-3 w-3" />Failed</Badge>;
  return <Badge className="bg-amber-100 text-amber-700 border-amber-200 gap-1"><Clock className="h-3 w-3" />Pending</Badge>;
}

export default function Certificates() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [exportJob, setExportJob] = useState<{ id: number; status: string; done: number; total: number } | null>(null);
  const [sendingPending, setSendingPending] = useState(false);
  const [quota, setQuota] = useState<{ quota: number; used: number; remaining: number } | null>(null);

  function loadQuota() {
    fetch(apiUrl("/api/certificates/email-quota"))
      .then((r) => (r.ok ? r.json() : null))
      .then((q) => { if (q) setQuota(q); })
      .catch(() => undefined);
  }

  useEffect(() => { loadQuota(); }, []);

  const params = { page, limit: 20, ...(search ? { search } : {}) };
  const { data, isLoading } = useListCertificates(params, {
    query: { queryKey: getListCertificatesQueryKey(params) },
  });

  const deleteMutation = useDeleteCertificate({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey(params) });
        toast({ title: "Certificate revoked" });
      },
      onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
    },
  });

  const sendEmailMutation = useSendCertificateEmail({
    mutation: {
      onSuccess: (result) => {
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey(params) });
        loadQuota();
        toast({ title: result.success ? "Email sent" : "Email failed", variant: result.success ? "default" : "destructive" });
      },
      onError: (err: any) => {
        loadQuota();
        toast({ title: err?.data?.message || err?.message || "Email failed", variant: "destructive" });
      },
    },
  });

  const sendBulkMutation = useSendBulkEmails({
    mutation: {
      onSuccess: (result: any) => {
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey(params) });
        loadQuota();
        setSelectedIds([]);
        const skipped = result?.skippedAlreadySent ? `, ${result.skippedAlreadySent} already sent` : "";
        toast({ title: `${result.sent} sent, ${result.failed} failed${skipped}` });
      },
      onError: (err: any) => {
        loadQuota();
        toast({ title: err?.data?.error || err?.message || "Bulk send failed", variant: "destructive" });
      },
    },
  });

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setSearch(searchInput);
    setPage(1);
  }

  // Sends pending and failed certificate emails 100 at a time, attempting each once per click.
  async function sendPending() {
    setSendingPending(true);
    let sent = 0;
    let failed = 0;
    const excludeIds: number[] = [];
    try {
      for (let i = 0; i < 100; i++) {
        const res = await fetch(apiUrl("/api/certificates/send-pending"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batchSize: 100, excludeIds }),
        });
        const data = await res.json();
        if (data?.quota) setQuota(data.quota);
        if (!res.ok) {
          toast({ title: data?.error || "Could not send emails", variant: "destructive" });
          break;
        }
        sent += data.sent || 0;
        failed += data.failed || 0;
        if (Array.isArray(data.attemptedIds)) excludeIds.push(...data.attemptedIds);
        if (data.quotaExceeded) {
          toast({ title: `Daily email quota reached after ${sent} sent`, variant: "destructive" });
          break;
        }
        if (!data.remaining || data.processed === 0) break;
      }
      if (sent > 0 || failed > 0) {
        toast({ title: `${sent} sent${failed ? `, ${failed} failed` : ""}` });
      }
      queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey(params) });
      loadQuota();
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setSendingPending(false);
    }
  }

  // Small exports go straight to /certificates/export/zip. More than 200 runs as
  // a background job on the server and we poll until the ZIP is ready.
  async function startExport(format: "pdf" | "png" = "pdf") {
    const total = data?.total ?? 0;
    if (total <= 200) {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (format === "png") params.set("format", "png");
      window.open(`/api/certificates/export/zip${params.toString() ? `?${params}` : ""}`, "_blank");
      return;
    }
    try {
      const res = await fetch("/api/certificates/export/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ search: search || undefined, format }),
      });
      const job = await res.json();
      if (!res.ok) {
        toast({ title: job?.error || "Could not start the export", variant: "destructive" });
        return;
      }
      setExportJob({ id: job.id, status: job.status, done: 0, total });
      toast({ title: `Export started for ${total} certificates — you can keep working` });
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    }
  }

  useEffect(() => {
    if (!exportJob || exportJob.status === "done" || exportJob.status === "failed") return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/certificates/export/jobs/${exportJob.id}`);
        if (!res.ok) return;
        const job = await res.json();
        setExportJob({ id: job.id, status: job.status, done: job.done, total: job.total });
        if (job.status === "done") {
          window.open(`/api/certificates/export/jobs/${job.id}/download`, "_blank");
          toast({ title: "ZIP is ready" });
        }
        if (job.status === "failed") {
          toast({ title: job.error || "Export failed", variant: "destructive" });
        }
      } catch {
        /* try again next tick */
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [exportJob?.id, exportJob?.status]);

  function toggleSelect(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  const totalPages = data ? Math.ceil(data.total / data.limit) : 1;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold text-[#1a2b4c] tracking-tight">Certificates</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-2 flex-wrap">
            <span>{data ? `${data.total} total certificate${data.total !== 1 ? "s" : ""}` : ""}</span>
            {quota && (
              <Badge variant="outline" className="text-xs font-normal">
                Daily email quota: {quota.used}/{quota.quota} used ({quota.remaining} left)
              </Badge>
            )}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {selectedIds.length > 0 && (
            <Button
              onClick={() => sendBulkMutation.mutate({ data: { certificateIds: selectedIds } })}
              disabled={sendBulkMutation.isPending}
              className="bg-[#1a2b4c] text-white gap-2"
              data-testid="button-send-bulk"
            >
              <SendHorizontal className="h-4 w-4" />
              Send {selectedIds.length} Email{selectedIds.length !== 1 ? "s" : ""}
            </Button>
          )}
          <Button
            variant="outline"
            className="gap-2"
            onClick={sendPending}
            disabled={sendingPending}
            data-testid="button-send-pending"
          >
            <Mail className="h-4 w-4" />
            {sendingPending ? "Sending…" : "Send pending & failed"}
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => startExport("pdf")}
            disabled={exportJob != null && exportJob.status !== "done" && exportJob.status !== "failed"}
            data-testid="button-export-zip"
          >
            <Download className="h-4 w-4" />
            {exportJob && exportJob.status !== "done" && exportJob.status !== "failed"
              ? `Preparing ZIP… ${exportJob.done}/${exportJob.total || "?"}`
              : "Download all (ZIP)"}
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => startExport("png")}
            disabled={exportJob != null && exportJob.status !== "done" && exportJob.status !== "failed"}
            data-testid="button-export-photos"
          >
            <ImagePlus className="h-4 w-4" />
            Photos (ZIP)
          </Button>
          <Button
            variant="outline"
            onClick={() => setLocation("/certificates/upload")}
            className="gap-2"
            data-testid="button-upload-csv"
          >
            <Upload className="h-4 w-4" />
            Upload CSV
          </Button>
        </div>
      </div>

      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            placeholder="Search by recipient name..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
            data-testid="input-search"
          />
        </div>
        <Button type="submit" variant="outline">Search</Button>
        {search && (
          <Button type="button" variant="ghost" onClick={() => { setSearch(""); setSearchInput(""); }}>
            Clear
          </Button>
        )}
      </form>

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
        </div>
      ) : data && data.data.length > 0 ? (
        <>
          <div className="rounded-xl border border-gray-100 shadow-sm overflow-hidden bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <th className="w-10 px-4 py-3 text-left">
                    <input
                      type="checkbox"
                      checked={data.data.filter((c) => !c.revokedAt).length > 0 && data.data.filter((c) => !c.revokedAt).every((c) => selectedIds.includes(c.id))}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? data.data.filter((c) => !c.revokedAt).map((c) => c.id) : [])
                      }
                      className="rounded"
                    />
                  </th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-600">Recipient</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-600">Event</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-600">Issued</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-600">Email</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-600">ID</th>
                  <th className="px-4 py-3 text-right font-semibold text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {data.data.map((cert) => (
                  <tr
                    key={cert.id}
                    className={`hover:bg-slate-50 transition-colors ${selectedIds.includes(cert.id) ? "bg-blue-50" : ""}`}
                    data-testid={`row-certificate-${cert.id}`}
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(cert.id)}
                        onChange={() => toggleSelect(cert.id)}
                        disabled={!!cert.revokedAt}
                        className="rounded"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        <p className="font-medium text-gray-900">{cert.recipientName}</p>
                        <p className="text-xs text-gray-400">{cert.recipientEmail}</p>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{cert.eventName}</td>
                    <td className="px-4 py-3 text-gray-500">{format(new Date(cert.issueDate), "MMM d, yyyy")}</td>
                    <td className="px-4 py-3">
                      {cert.revokedAt ? <Badge className="bg-red-100 text-red-700">Revoked</Badge> : <EmailStatusBadge status={cert.emailStatus} />}
                    </td>
                    <td className="px-4 py-3">
                      <code className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded">
                        {cert.certificateId.slice(-8)}
                      </code>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 justify-end">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Copy verification link"
                          onClick={() => {
                            navigator.clipboard.writeText(cert.verificationUrl);
                            toast({ title: "Link copied" });
                          }}
                          data-testid={`button-copy-${cert.id}`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Send email"
                          onClick={() => sendEmailMutation.mutate({ id: cert.id })}
                          disabled={sendEmailMutation.isPending || !!cert.revokedAt}
                          data-testid={`button-send-email-${cert.id}`}
                        >
                          <Mail className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-red-400 hover:text-red-600 hover:bg-red-50"
                          title="Revoke certificate"
                          onClick={() => deleteMutation.mutate({ id: cert.id })}
                          disabled={!!cert.revokedAt || deleteMutation.isPending}
                          data-testid={`button-delete-${cert.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-sm text-gray-500">
                Page {page} of {totalPages}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <Card className="border-0 shadow-sm ring-1 ring-gray-100">
          <CardContent className="flex flex-col items-center justify-center py-20 text-center">
            <Award className="h-12 w-12 text-gray-300 mb-4" />
            <h3 className="text-lg font-semibold text-gray-700 mb-1">No certificates yet</h3>
            <p className="text-sm text-gray-500 mb-6 max-w-xs">Upload a CSV to generate your first batch of certificates.</p>
            <Button onClick={() => setLocation("/certificates/upload")} className="bg-[#1a2b4c] text-white gap-2">
              <Upload className="h-4 w-4" /> Upload CSV
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
