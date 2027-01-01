import { useMemo, useState } from "react";
import { useListTemplates, getListTemplatesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Sparkles, FileText, Printer, ExternalLink, CheckCircle2 } from "lucide-react";
import { Link } from "wouter";

interface Created {
  id: number;
  certificateId: string;
  recipientName: string;
  eventName: string;
  issueDate: string;
  certificateUrl: string;
}

interface Row {
  name: string;
  email?: string;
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

export default function Generate() {
  const { toast } = useToast();
  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });
  const [templateId, setTemplateId] = useState<string>("");
  const [eventName, setEventName] = useState("");
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created[]>([]);
  const [skipped, setSkipped] = useState(0);

  const rows = useMemo(() => parseRows(names), [names]);

  async function generate() {
    if (rows.length === 0) {
      toast({ title: "Add at least one name", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/certificates/generate", {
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
      if (!res.ok) {
        toast({ title: data?.error || "Could not generate certificates", variant: "destructive" });
        return;
      }
      setCreated(data.created || []);
      setSkipped(data.skipped || 0);
      toast({ title: `${(data.created || []).length} certificate(s) generated` });
    } catch {
      toast({ title: "Could not reach the server", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  function printAll() {
    const win = window.open("", "_blank");
    if (!win) {
      toast({ title: "Allow pop-ups to print all certificates", variant: "destructive" });
      return;
    }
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
          Type the names (one per line), pick a design and generate — download or print them right away.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Certificate design</CardTitle>
          <CardDescription>Pick the template the certificates will use.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {templates && templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No templates yet. <Link to="/templates" className="text-[#1d4ed8] underline">Create a design</Link> first.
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
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" /> Recipients</CardTitle>
          <CardDescription>
            One person per line: <code className="bg-muted px-1 rounded">Name</code> or{" "}
            <code className="bg-muted px-1 rounded">Name, email</code> — email is optional.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            id="recipients"
            rows={8}
            value={names}
            onChange={(e) => setNames(e.target.value)}
            placeholder={"Aarav Sharma, aarav@example.com\nDiya Patel\ngroup leader"}
            data-testid="input-recipients"
          />
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Badge variant="secondary">{rows.length} recipient{rows.length === 1 ? "" : "s"}</Badge>
            <Button onClick={generate} disabled={busy || rows.length === 0} className="bg-[#1a2b4c] text-white" data-testid="button-generate">
              {busy ? "Generating…" : `Generate ${rows.length} certificate${rows.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </CardContent>
      </Card>

      {created.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-green-600" /> {created.length} generated</CardTitle>
              <CardDescription>{skipped > 0 ? `${skipped} row(s) skipped (missing name or bad email).` : "Ready to download."}</CardDescription>
            </div>
            <Button variant="outline" onClick={printAll} className="gap-2" data-testid="button-print-all">
              <Printer className="h-4 w-4" /> Print / Save all as PDF
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {created.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 border rounded-lg px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium truncate">{c.recipientName}</p>
                  <p className="text-xs text-muted-foreground truncate">{c.eventName} · {c.issueDate} · {c.certificateId}</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button asChild size="sm" variant="outline" className="gap-1">
                    <a href={c.certificateUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" /> Open
                    </a>
                  </Button>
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
