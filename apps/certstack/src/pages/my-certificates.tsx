import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Award, ExternalLink, Link2, Trash2, QrCode } from "lucide-react";
import { Link } from "wouter";
import { format } from "date-fns";

interface SavedCert {
  id: number;
  certificateId: string;
  recipientName: string;
  eventName: string;
  issueDate: string;
  verificationUrl: string;
  organizationName?: string | null;
  revokedAt?: string | null;
  savedAt?: string;
}

export default function MyCertificates() {
  const { toast } = useToast();
  const [items, setItems] = useState<SavedCert[]>([]);
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    fetch("/api/me/certificates")
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((d) => setItems(d.data || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  async function remove(cert: SavedCert) {
    const res = await fetch(`/api/me/certificates/${encodeURIComponent(cert.certificateId)}`, { method: "DELETE" });
    if (res.ok) {
      setItems((xs) => xs.filter((x) => x.certificateId !== cert.certificateId));
      toast({ title: "Removed from your profile" });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1a2b4c]">My certificates</h1>
        <p className="text-muted-foreground mt-1">
          Certificates you saved to your profile — open, download, share the link or show the QR.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Award className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="font-medium text-gray-700">No certificates saved yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              Open a certificate's verification page and press “Save to my profile”.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((c) => (
            <Card key={c.certificateId}>
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div className="min-w-0">
                  <CardTitle className="text-base truncate">{c.eventName}</CardTitle>
                  <CardDescription className="truncate">
                    {c.recipientName}{c.organizationName ? ` · ${c.organizationName}` : ""} · {format(new Date(c.issueDate), "MMM d, yyyy")}
                  </CardDescription>
                </div>
                {c.revokedAt ? (
                  <Badge variant="destructive">Revoked</Badge>
                ) : (
                  <Badge className="bg-green-100 text-green-800 border-green-200">Valid</Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground font-mono break-all">{c.certificateId}</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" className="gap-1 bg-[#1a2b4c] text-white">
                    <Link to={`/verify/${encodeURIComponent(c.certificateId)}`}>
                      <ExternalLink className="h-3.5 w-3.5" /> Open certificate
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="gap-1">
                    <a href={`/api/verify/${encodeURIComponent(c.certificateId)}/certificate.pdf`} target="_blank" rel="noopener noreferrer">
                      PDF
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="outline" className="gap-1">
                    <a href={`/api/verify/${encodeURIComponent(c.certificateId)}/certificate.png`} target="_blank" rel="noopener noreferrer">
                      PNG
                    </a>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => {
                      navigator.clipboard.writeText(c.verificationUrl);
                      toast({ title: "Verification link copied" });
                    }}
                  >
                    <Link2 className="h-3.5 w-3.5" /> Copy link
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1"
                    onClick={() => {
                      const qr = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(c.verificationUrl)}`;
                      window.open(qr, "_blank");
                    }}
                  >
                    <QrCode className="h-3.5 w-3.5" /> QR
                  </Button>
                  <Button size="sm" variant="outline" className="gap-1 ml-auto text-red-600" onClick={() => remove(c)}>
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
