import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useListTemplates, getListTemplatesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Sparkles, FileText, Printer, ExternalLink, CheckCircle2, Upload, ImagePlus, Mail, Download, Linkedin } from "lucide-react";
import { Link } from "wouter";
import Papa from "papaparse";
import { DesignEditor } from "@/components/design-editor";
import { apiUrl } from "@/lib/utils";

interface Created {
  id: number;
  certificateId: string;
  recipientName: string;
  recipientEmail?: string;
  eventName: string;
  issueDate: string;
  certificateUrl: string;
  pdfUrl?: string;
  pngUrl?: string;
  verificationUrl?: string;
  linkedInUrl?: string;
}

interface Row {
  name: string;
  email?: string;
  event?: string;
  issueDate?: string;
}

function parseRows(text: string): Row[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, rest] = line.split(/[,\t;]/).map((part) => part.trim());
      const email = rest && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rest) ? rest : undefined;
      return { name: name || "", email };
    })
    .filter((row) => row.name.length > 0);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Work out which CSV column is the name, email, event and date. */
function detectColumns(fields: string[]) {
  const pick = (aliases: string[]) => fields.find((f) => aliases.includes(norm(f)));
  return {
    name: pick(["name", "fullname", "recipientname", "studentname", "participant", "participantname", "candidate"]),
    email: pick(["email", "emailaddress", "mail", "recipientemail", "emailid"]),
    event: pick(["event", "course", "eventname", "coursename", "program", "workshop", "eventtitle"]),
    date: pick(["issuedate", "date", "issued", "dateissued", "issue"]),
  };
}

function isValidDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00.000Z`).valueOf()) &&
    new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

/** Measure and optionally resize an oversized design image before uploading it to storage. */
function prepareDesignBlob(file: File, maxWidth = 2000): Promise<{ blob: Blob; contentType: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.width;
      const height = img.height;
      // Keep original file as-is if already within max dimensions and under 3 MB
      if (width <= maxWidth && file.size <= 3 * 1024 * 1024) {
        URL.revokeObjectURL(url);
        resolve({ blob: file, contentType: file.type, width, height });
        return;
      }
      const scale = Math.min(1, maxWidth / width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error("Canvas not available")); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const targetMime = file.type === "image/png" ? "image/png" : "image/jpeg";
      canvas.toBlob(
        (blob) => {
          if (!blob) { reject(new Error("Could not process image")); return; }
          resolve({ blob, contentType: targetMime, width, height });
        },
        targetMime,
        0.9,
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image")); };
    img.src = url;
  });
}

export default function Generate() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });

  const [mode, setMode] = useState<"type" | "csv">("type");
  const [templateId, setTemplateId] = useState<string>("");
  const [eventName, setEventName] = useState("");
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [names, setNames] = useState("");
  const [csvRows, setCsvRows] = useState<Row[]>([]);
  const [csvFields, setCsvFields] = useState<string[]>([]);
  const [csvError, setCsvError] = useState("");
  const [csvFileName, setCsvFileName] = useState("");
  const [sendEmails, setSendEmails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [designBusy, setDesignBusy] = useState(false);
  const [designDraft, setDesignDraft] = useState<{ imageUrl: string; previewUrl: string; width: number; height: number; name: string } | null>(null);
  const [created, setCreated] = useState<Created[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [emailResult, setEmailResult] = useState<{ sent: number; failed: number } | null>(null);

  const typedRows = useMemo(() => parseRows(names), [names]);
  const rows = mode === "csv" ? csvRows : typedRows;

  async function onCsvFile(file: File) {
    setCsvError("");
    setCsvFileName(file.name);
    if (!file.name.toLowerCase().endsWith(".csv") && file.type !== "text/csv") {
      setCsvError("That is not a CSV file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) { setCsvError("CSV is larger than 5 MB."); return; }
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const fields = (results.meta.fields || []).filter(Boolean);
        setCsvFields(fields);
        const cols = detectColumns(fields);
        if (!cols.name) {
          setCsvRows([]);
          setCsvError(`No "name" column found. Columns seen: ${fields.join(", ") || "(none)"}. Rename one to "name" and try again.`);
          return;
        }
        const parsed: Row[] = [];
        results.data.forEach((row) => {
          const name = (row[cols.name!] || "").trim();
          if (!name) return;
          const email = cols.email ? (row[cols.email] || "").trim() : "";
          const event = cols.event ? (row[cols.event] || "").trim() : "";
          const date = cols.date ? (row[cols.date] || "").trim() : "";
          parsed.push({
            name: name.slice(0, 200),
            email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined,
            event: event || undefined,
            issueDate: isValidDate(date) ? date : undefined,
          });
        });
        if (parsed.length === 0) { setCsvError("No rows with a name found in that CSV."); return; }
        if (parsed.length > 1000) { setCsvError("That CSV has more than 1000 rows — split it."); return; }
        setCsvRows(parsed);
        toast({ title: `${parsed.length} recipients read from CSV` });
      },
      error: () => setCsvError("Could not parse that CSV."),
    });
  }

  async function onDesignFile(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      toast({ title: "Upload a PNG, JPG or WEBP design", variant: "destructive" });
      return;
    }
    setDesignBusy(true);
    try {
      const prepared = await prepareDesignBlob(file);
      if (prepared.blob.size > 5 * 1024 * 1024) {
        toast({ title: "Image is still larger than 5 MB after compression", variant: "destructive" });
        return;
      }
      const uploadRes = await fetch(apiUrl("/api/storage/design-images"), {
        method: "POST",
        headers: { "Content-Type": prepared.contentType },
        body: prepared.blob,
      });
      const uploaded = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok || !uploaded.url) {
        toast({ title: uploaded?.error || "Could not upload design image", variant: "destructive" });
        return;
      }
      setDesignDraft({
        imageUrl: uploaded.url,
        previewUrl: apiUrl(uploaded.url),
        width: prepared.width,
        height: prepared.height,
        name: (file.name.replace(/\.[^.]+$/, "") || "Uploaded design").slice(0, 120),
      });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "Could not upload that design", variant: "destructive" });
    } finally {
      setDesignBusy(false);
    }
  }

  async function saveDesign(payload: { name: string; templateHtml: string; backgroundImageUrl: string }) {
    setDesignBusy(true);
    try {
      const res = await fetch(apiUrl("/api/templates"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payload.name.slice(0, 120),
          description: "Design uploaded from the Generate page",
          templateHtml: payload.templateHtml,
          backgroundImageUrl: payload.backgroundImageUrl,
          primaryColor: "#1a2b4c",
          fontFamily: "Georgia, serif",
        }),
      });
      const data = await res.json();
      if (!res.ok) { toast({ title: data?.error || "Could not save the design", variant: "destructive" }); return; }
      await queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
      setTemplateId(String(data.id));
      setDesignDraft(null);
      toast({ title: "Design saved and selected" });
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setDesignBusy(false);
    }
  }

  async function generate() {
    if (rows.length === 0) { toast({ title: "Add at least one name", variant: "destructive" }); return; }
    setBusy(true);
    setEmailResult(null);
    try {
      const res = await fetch(apiUrl("/api/certificates/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows,
          templateId: templateId ? Number(templateId) : null,
          eventName: eventName.trim() || "Certificate",
          issueDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) { toast({ title: data?.error || "Could not generate certificates", variant: "destructive" }); return; }
      const made: Created[] = data.created || [];
      setCreated(made);
      setSkipped(data.skipped || 0);
      toast({ title: `${made.length} certificate(s) generated` });

      if (sendEmails) {
        const ids = made.filter((c) => c.recipientEmail).map((c) => c.id);
        if (ids.length === 0) {
          toast({ title: "No recipient has an email address — nothing to send", variant: "destructive" });
          return;
        }
        let sent = 0;
        let failed = 0;
        for (let offset = 0; offset < ids.length; offset += 500) {
          const batch = ids.slice(offset, offset + 500);
          const mailRes = await fetch(apiUrl("/api/certificates/send-bulk"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ certificateIds: batch }),
          });
          const mailData = await mailRes.json().catch(() => ({}));
          if (mailRes.status === 429) {
            toast({ title: mailData?.error || "Daily email quota reached", variant: "destructive" });
            break;
          }
          if (mailRes.ok) { sent += mailData.sent || 0; failed += mailData.failed || 0; }
          else failed += batch.length;
        }
        setEmailResult({ sent, failed });
        toast({ title: `${sent} email(s) sent${failed ? `, ${failed} failed` : ""}` });
      }
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  function printAll() {
    const win = window.open("", "_blank");
    if (!win) { toast({ title: "Allow pop-ups to print all certificates", variant: "destructive" }); return; }
    const frames = created
      .map((c) => `<iframe src="${c.certificateUrl}" style="width:100%;height:100vh;border:0"></iframe>`)
      .join("");
    win.document.write(`<!doctype html><html><head><title>Certificates</title>
      <style>body{margin:0} iframe{display:block;page-break-after:always}</style></head>
      <body>${frames}<script>setTimeout(function(){window.print();}, 1200);</script></body></html>`);
    win.document.close();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1a2b4c]">Generate certificates</h1>
        <p className="text-muted-foreground mt-1">
          Put the names in (type them or upload a CSV), pick or upload a design, and get the certificates right away — email them too if you want.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Certificate design</CardTitle>
          <CardDescription>Pick a saved template, or upload your own design image — placeholders are added for you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {templates && templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No templates yet. <Link to="/templates" className="text-[#1d4ed8] underline">Create a design</Link> or upload one below.
            </p>
          ) : (
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger data-testid="select-template"><SelectValue placeholder="Select a template" /></SelectTrigger>
              <SelectContent>
                {(templates ?? []).map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="flex items-center gap-3 flex-wrap">
            <label className="inline-flex">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                data-testid="input-design-upload"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onDesignFile(f); e.target.value = ""; }}
              />
              <Button asChild variant="outline" className="gap-2" disabled={designBusy}>
                <span><ImagePlus className="h-4 w-4" /> {designBusy ? "Uploading design…" : "Upload design image"}</span>
              </Button>
            </label>
            <span className="text-xs text-muted-foreground">PNG / JPG / WEBP — upload karke fields ko drag karke apni jagah par lagao.</span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="event-name">Event / course name</Label>
              <Input id="event-name" value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="e.g. Web Development Bootcamp" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="issue-date">Issue date</Label>
              <Input id="issue-date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" /> Recipients</CardTitle>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant={mode === "type" ? "default" : "outline"} onClick={() => setMode("type")} data-testid="tab-type">Type names</Button>
            <Button size="sm" variant={mode === "csv" ? "default" : "outline"} onClick={() => setMode("csv")} data-testid="tab-csv" className="gap-1">
              <Upload className="h-3.5 w-3.5" /> Upload CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {mode === "type" ? (
            <>
              <p className="text-sm text-muted-foreground">
                One person per line: <code className="bg-muted px-1 rounded">Name</code> or <code className="bg-muted px-1 rounded">Name, email</code> — email is optional.
              </p>
              <Textarea
                id="recipients"
                rows={8}
                value={names}
                onChange={(e) => setNames(e.target.value)}
                placeholder={"Aarav Sharma, aarav@example.com\nDiya Patel\nRohan Verma"}
                data-testid="input-recipients"
              />
            </>
          ) : (
            <>
              <div
                className="border-2 border-dashed border-gray-200 rounded-xl p-8 text-center cursor-pointer hover:border-[#1a2b4c] hover:bg-slate-50 transition-colors"
                onClick={() => (document.getElementById("csv-file") as HTMLInputElement | null)?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onCsvFile(f); }}
              >
                <Upload className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                <p className="font-medium text-gray-700">Drop a CSV here or click to choose a file</p>
                <p className="text-xs text-gray-400 mt-1">Columns are detected automatically: name, email, event, issueDate (any order)</p>
                <input id="csv-file" type="file" accept=".csv,text/csv" className="hidden" data-testid="input-csv-file"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) onCsvFile(f); e.target.value = ""; }} />
              </div>
              {csvFileName && (
                <div className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
                  <FileText className="h-4 w-4" /> {csvFileName}
                  {csvFields.length > 0 && <Badge variant="secondary">columns: {csvFields.join(", ")}</Badge>}
                </div>
              )}
              {csvError && <p className="text-sm text-red-600">{csvError}</p>}
              {csvRows.length > 0 && (
                <div className="rounded-lg border border-gray-100 overflow-hidden max-h-56 overflow-y-auto">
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
                    <tbody>
                      {csvRows.slice(0, 50).map((r, i) => (
                        <tr key={i} className="border-t border-gray-100">
                          <td className="px-3 py-1.5 text-gray-400">{i + 1}</td>
                          <td className="px-3 py-1.5 font-medium">{r.name}</td>
                          <td className="px-3 py-1.5 text-gray-500">{r.email || "—"}</td>
                          <td className="px-3 py-1.5 text-gray-500">{r.event || "—"}</td>
                          <td className="px-3 py-1.5 text-gray-500">{r.issueDate || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input type="checkbox" className="mt-1" checked={sendEmails} onChange={(e) => setSendEmails(e.target.checked)} data-testid="check-send-emails" />
            <span>
              <span className="font-medium flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> Email the certificates after generating</span>
              <span className="text-muted-foreground">Goes to every recipient who has an email address (needs SMTP set up in the server).</span>
            </span>
          </label>

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Badge variant="secondary">{rows.length} recipient{rows.length === 1 ? "" : "s"}</Badge>
            <Button onClick={generate} disabled={busy || rows.length === 0} className="bg-[#1a2b4c] text-white" data-testid="button-generate">
              {busy ? "Generating…" : `Generate ${rows.length} certificate${rows.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </CardContent>
      </Card>

      {designDraft && (
        <DesignEditor
          imageUrl={designDraft.imageUrl}
          previewUrl={designDraft.previewUrl}
          imageWidth={designDraft.width}
          imageHeight={designDraft.height}
          defaultName={designDraft.name}
          saving={designBusy}
          onCancel={() => setDesignDraft(null)}
          onSave={saveDesign}
        />
      )}

      {created.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-green-600" /> {created.length} generated</CardTitle>
              <CardDescription>
                {skipped > 0 ? `${skipped} row(s) skipped (missing name or bad email). ` : ""}
                {emailResult ? `${emailResult.sent} emailed${emailResult.failed ? `, ${emailResult.failed} failed` : ""}.` : "Ready to download."}
              </CardDescription>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button asChild variant="outline" className="gap-2" data-testid="button-download-zip">
                <a href={`/api/certificates/export/zip?ids=${created.map((c) => c.id).join(",")}`} target="_blank" rel="noopener noreferrer">
                  <Download className="h-4 w-4" /> PDF ZIP
                </a>
              </Button>
              <Button asChild variant="outline" className="gap-2" data-testid="button-download-photos">
                <a href={`/api/certificates/export/zip?format=png&ids=${created.map((c) => c.id).join(",")}`} target="_blank" rel="noopener noreferrer">
                  <ImagePlus className="h-4 w-4" /> Photo folder (ZIP)
                </a>
              </Button>
              <Button variant="outline" onClick={printAll} className="gap-2" data-testid="button-print-all">
                <Printer className="h-4 w-4" /> Print / Save all as PDF
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {created.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 border rounded-lg px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium truncate">{c.recipientName}</p>
                  <p className="text-xs text-muted-foreground truncate">{c.eventName} · {c.issueDate} · <span className="font-mono">{c.certificateId}</span></p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button asChild size="sm" variant="outline" className="gap-1">
                    <a href={c.certificateUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" /> Open
                    </a>
                  </Button>
                  {c.pdfUrl && (
                    <Button asChild size="sm" variant="outline" className="gap-1" data-testid="button-pdf">
                      <a href={c.pdfUrl} target="_blank" rel="noopener noreferrer">
                        <Download className="h-3.5 w-3.5" /> PDF
                      </a>
                    </Button>
                  )}
                  {c.pngUrl && (
                    <Button asChild size="sm" variant="outline" className="gap-1" data-testid="button-png">
                      <a href={c.pngUrl} target="_blank" rel="noopener noreferrer">
                        <ImagePlus className="h-3.5 w-3.5" /> PNG
                      </a>
                    </Button>
                  )}
                  {c.linkedInUrl && (
                    <Button asChild size="sm" variant="outline" className="gap-1 border-[#0077b5] text-[#0077b5] hover:bg-[#0077b5] hover:text-white" data-testid="button-linkedin">
                      <a href={c.linkedInUrl} target="_blank" rel="noopener noreferrer">
                        <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                      </a>
                    </Button>
                  )}
                  <Button asChild size="sm" className="gap-1 bg-[#1a2b4c] text-white">
                    <a href={c.certificateUrl} target="_blank" rel="noopener noreferrer">
                      <Printer className="h-3.5 w-3.5" /> Print
                    </a>
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
