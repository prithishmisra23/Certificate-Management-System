import { useState, useRef } from "react";
import { useListTemplates, useUploadCsvCertificates, useSendBulkEmails, getListTemplatesQueryKey, getListCertificatesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Upload, FileText, CheckCircle2, AlertCircle, ChevronRight, X } from "lucide-react";
import { useLocation } from "wouter";
import Papa from "papaparse";

interface CsvRow { name: string; email: string; event: string; issueDate: string; }

type Step = "upload" | "preview" | "done";

export default function UploadCsv() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [step, setStep] = useState<Step>("upload");
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<string>("");
  const [result, setResult] = useState<{ accepted: number; skipped: number } | null>(null);
  const [sendEmails, setSendEmails] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");

  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });

  const sendBulkMutation = useSendBulkEmails({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey({}) }),
    },
  });

  const uploadMutation = useUploadCsvCertificates({
    mutation: {
      onSuccess: async (res) => {
        setResult({ accepted: res.accepted, skipped: res.skipped });
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey({}) });
        if (sendEmails && res.certificateDatabaseIds.length > 0) {
          try {
            let sent = 0;
            let failed = 0;
            for (let offset = 0; offset < res.certificateDatabaseIds.length; offset += 500) {
              const batch = res.certificateDatabaseIds.slice(offset, offset + 500);
              const emailResult = await sendBulkMutation.mutateAsync({ data: { certificateIds: batch } });
              sent += emailResult.sent;
              failed += emailResult.failed;
            }
            toast({ title: `${sent} emails sent, ${failed} failed` });
          } catch {
            toast({ title: "Certificates generated, but email delivery failed", variant: "destructive" });
          }
        }
        setStep("done");
      },
      onError: () => toast({ title: "Upload failed", variant: "destructive" }),
    },
  });

  function parseFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".csv") && file.type !== "text/csv") {
      toast({ title: "Please upload a CSV file", variant: "destructive" });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "CSV exceeds the 5 MB limit", variant: "destructive" });
      return;
    }
    setFileName(file.name);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.data.length > 10_000) {
          toast({ title: "CSV exceeds the 10,000-row limit", variant: "destructive" });
          return;
        }
        const errs: string[] = [];
        const parsed: CsvRow[] = [];

        results.data.forEach((row, i) => {
          const rowNum = i + 2;
          const name = row["name"] || row["Name"] || row["recipient_name"] || "";
          const email = row["email"] || row["Email"] || row["recipient_email"] || "";
          const event = row["event"] || row["Event"] || row["course"] || row["Course"] || row["event_name"] || "";
          const issueDate = row["issueDate"] || row["issue_date"] || row["date"] || row["Date"] || new Date().toISOString().slice(0, 10);

          const validDate = /^\d{4}-\d{2}-\d{2}$/.test(issueDate) &&
            !Number.isNaN(new Date(`${issueDate}T00:00:00.000Z`).valueOf()) &&
            new Date(`${issueDate}T00:00:00.000Z`).toISOString().slice(0, 10) === issueDate;

          if (!name) errs.push(`Row ${rowNum}: missing name`);
          else if (name.trim().length > 200) errs.push(`Row ${rowNum}: name exceeds 200 characters`);
          const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
          if (!validEmail) errs.push(`Row ${rowNum}: invalid email`);
          if (!event) errs.push(`Row ${rowNum}: missing event`);
          else if (event.trim().length > 200) errs.push(`Row ${rowNum}: event exceeds 200 characters`);
          if (!validDate) errs.push(`Row ${rowNum}: issueDate must use YYYY-MM-DD`);

          if (name && name.trim().length <= 200 && validEmail && event && event.trim().length <= 200 && validDate) {
            parsed.push({ name: name.trim(), email: email.trim(), event: event.trim(), issueDate });
          }
        });

        setRows(parsed);
        setErrors(errs);
        if (parsed.length > 0) setStep("preview");
        else toast({ title: "No valid rows found in CSV", variant: "destructive" });
      },
      error: () => toast({ title: "Failed to parse CSV", variant: "destructive" }),
    });
  }

  function handleFileDrop(e: React.DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) parseFile(file);
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) parseFile(file);
  }

  function handleSubmit() {
    uploadMutation.mutate({
      data: {
        rows,
        templateId: templateId ? parseInt(templateId) : undefined,
      },
    });
  }

  if (step === "done" && result) {
    return (
      <div className="max-w-lg mx-auto mt-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <Card className="border-0 shadow-sm ring-1 ring-gray-100 text-center">
          <CardContent className="py-12">
            <CheckCircle2 className="h-16 w-16 text-green-500 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-[#1a2b4c] mb-2">Certificates Generated</h2>
            <p className="text-gray-500 mb-6">
              <span className="font-semibold text-green-600">{result.accepted} generated</span>
              {result.skipped > 0 && <>, <span className="text-amber-600">{result.skipped} skipped</span></>}
            </p>
            <div className="flex gap-3 justify-center">
              <Button variant="outline" onClick={() => { setStep("upload"); setRows([]); setErrors([]); setFileName(""); }}>
                Upload Another
              </Button>
              <Button
                className="bg-[#1a2b4c] text-white gap-2"
                onClick={() => setLocation("/certificates")}
              >
                View Certificates <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold text-[#1a2b4c] tracking-tight">Upload CSV</h1>
        <p className="text-gray-500 mt-1">Bulk generate certificates from a spreadsheet.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="border-0 shadow-sm ring-1 ring-gray-100 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base text-[#1a2b4c]">
              {step === "upload" ? "Upload File" : `Preview — ${rows.length} valid rows`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {step === "upload" ? (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleFileDrop}
                className="border-2 border-dashed border-gray-200 rounded-xl p-12 text-center cursor-pointer hover:border-[#1a2b4c] hover:bg-slate-50 transition-colors"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-10 w-10 text-gray-300 mx-auto mb-3" />
                <p className="font-medium text-gray-700">Drop your CSV here or click to browse</p>
                <p className="text-sm text-gray-400 mt-1">CSV with columns: name, email, event, issueDate</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleFileInput}
                  data-testid="input-file-upload"
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <FileText className="h-4 w-4" />
                  <span>{fileName}</span>
                  <button onClick={() => { setStep("upload"); setRows([]); setErrors([]); }} className="ml-auto text-gray-400 hover:text-gray-600">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {errors.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                    <div className="flex items-center gap-2 text-amber-700 font-medium text-sm">
                      <AlertCircle className="h-4 w-4" />
                      {errors.length} row{errors.length !== 1 ? "s" : ""} skipped
                    </div>
                    {errors.slice(0, 3).map((e, i) => (
                      <p key={i} className="text-xs text-amber-600">{e}</p>
                    ))}
                    {errors.length > 3 && <p className="text-xs text-amber-600">...and {errors.length - 3} more</p>}
                  </div>
                )}

                <div className="rounded-lg border border-gray-100 overflow-hidden max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left text-gray-600 font-semibold">#</th>
                        <th className="px-3 py-2 text-left text-gray-600 font-semibold">Name</th>
                        <th className="px-3 py-2 text-left text-gray-600 font-semibold">Email</th>
                        <th className="px-3 py-2 text-left text-gray-600 font-semibold">Event</th>
                        <th className="px-3 py-2 text-left text-gray-600 font-semibold">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {rows.map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                          <td className="px-3 py-2 font-medium text-gray-800">{row.name}</td>
                          <td className="px-3 py-2 text-gray-500">{row.email}</td>
                          <td className="px-3 py-2 text-gray-700">{row.event}</td>
                          <td className="px-3 py-2 text-gray-500">{row.issueDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="border-0 shadow-sm ring-1 ring-gray-100">
            <CardHeader>
              <CardTitle className="text-base text-[#1a2b4c]">Options</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-sm font-medium text-gray-700 block mb-1.5">Template (optional)</label>
                <Select value={templateId} onValueChange={setTemplateId}>
                  <SelectTrigger data-testid="select-template">
                    <SelectValue placeholder="No template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates?.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg">
                <input
                  type="checkbox"
                  id="send-emails"
                  checked={sendEmails}
                  onChange={(e) => setSendEmails(e.target.checked)}
                  className="rounded"
                  data-testid="checkbox-send-emails"
                />
                <label htmlFor="send-emails" className="text-sm text-gray-700 cursor-pointer">
                  Send emails after generation
                </label>
              </div>

              {step === "preview" && (
                <>
                  <div className="pt-2 border-t border-gray-100">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-gray-500">Valid rows</span>
                      <Badge className="bg-green-100 text-green-700">{rows.length}</Badge>
                    </div>
                    {errors.length > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-500">Skipped rows</span>
                        <Badge className="bg-amber-100 text-amber-700">{errors.length}</Badge>
                      </div>
                    )}
                  </div>

                  <Button
                    className="w-full bg-[#1a2b4c] text-white gap-2"
                    onClick={handleSubmit}
                    disabled={uploadMutation.isPending || rows.length === 0}
                    data-testid="button-generate-certificates"
                  >
                    {uploadMutation.isPending ? "Generating..." : `Generate ${rows.length} Certificate${rows.length !== 1 ? "s" : ""}`}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm ring-1 ring-gray-100">
            <CardContent className="pt-4 pb-4">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">CSV Format</p>
              <code className="text-xs text-gray-600 block leading-relaxed">
                name,email,event,issueDate<br />
                Jane Smith,jane@ex.com,Python Course,2025-05-01<br />
                Bob Lee,bob@ex.com,DevOps Summit,2025-04-20
              </code>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
