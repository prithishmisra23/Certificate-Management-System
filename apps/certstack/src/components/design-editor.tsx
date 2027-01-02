import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Move } from "lucide-react";

export interface DesignField {
  key: string;
  label: string;
  x: number; // percent of the design width
  y: number; // percent of the design height
  size: number; // font size in px on a 1000px-wide design
  weight: number;
  color: string;
}

export interface DesignEditorProps {
  imageUrl: string;
  previewUrl?: string;
  imageWidth: number;
  imageHeight: number;
  defaultName: string;
  saving?: boolean;
  onCancel: () => void;
  onSave: (payload: { name: string; templateHtml: string; backgroundImageUrl: string }) => void;
}

const DESIGN_WIDTH = 1000;

const DEFAULT_FIELDS: DesignField[] = [
  { key: "name", label: "Name", x: 50, y: 44, size: 46, weight: 700, color: "#1a2b4c" },
  { key: "event", label: "Event", x: 50, y: 58, size: 26, weight: 400, color: "#1a2b4c" },
  { key: "date", label: "Date", x: 42, y: 88, size: 14, weight: 400, color: "#475569" },
  { key: "certId", label: "Certificate ID", x: 62, y: 88, size: 12, weight: 400, color: "#475569" },
  { key: "org", label: "Organization", x: 50, y: 76, size: 18, weight: 400, color: "#1a2b4c" },
];

const SAMPLE: Record<string, string> = {
  name: "Aarav Sharma",
  event: "Web Development Bootcamp",
  date: "1 January 2027",
  certId: "CERT-2027-1-AB12CD",
  org: "CertStack Academy",
};

function escapeAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Build the template HTML: the uploaded image URL plus the fields where they were dropped. */
export function buildTemplateHtml(
  imageUrl: string,
  imageWidth: number,
  imageHeight: number,
  fields: DesignField[],
): string {
  const height = Math.max(1, Math.round(DESIGN_WIDTH * (imageHeight / Math.max(1, imageWidth))));
  const boxes = fields
    .map(
      (f) =>
        `  <div style="position:absolute;left:${f.x}%;top:${f.y}%;transform:translate(-50%,-50%);font-size:${f.size}px;font-weight:${f.weight};color:${f.color};white-space:nowrap;text-align:center;">{{${f.key}}}</div>`,
    )
    .join("\n");
  return `<div style="position:relative;width:${DESIGN_WIDTH}px;height:${height}px;background:#fff;overflow:hidden;font-family:Georgia,serif;">\n  <img src="${escapeAttr(imageUrl)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;">\n${boxes}\n</div>`;
}

export function DesignEditor({ imageUrl, previewUrl, imageWidth, imageHeight, defaultName, saving, onCancel, onSave }: DesignEditorProps) {
  const [fields, setFields] = useState<DesignField[]>(() => DEFAULT_FIELDS.map((f) => ({ ...f })));
  const [name, setName] = useState(defaultName);
  const [scale, setScale] = useState(1);
  const areaRef = useRef<HTMLDivElement | null>(null);

  // The preview is drawn at a smaller width than the 1000px template, so text
  // sizes are scaled to match.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / DESIGN_WIDTH);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const height = useMemo(
    () => Math.round(DESIGN_WIDTH * (imageHeight / Math.max(1, imageWidth))),
    [imageWidth, imageHeight],
  );

  const startDrag = useCallback((e: React.PointerEvent, key: string) => {
    e.preventDefault();
    const area = areaRef.current;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const x = Math.min(100, Math.max(0, ((ev.clientX - rect.left) / rect.width) * 100));
      const y = Math.min(100, Math.max(0, ((ev.clientY - rect.top) / rect.height) * 100));
      setFields((fs) => fs.map((f) => (f.key === key ? { ...f, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } : f)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, []);

  function setField(key: string, patch: Partial<DesignField>) {
    setFields((fs) => fs.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }

  function save() {
    onSave({
      name: name.trim() || "Uploaded design",
      templateHtml: buildTemplateHtml(imageUrl, imageWidth, imageHeight, fields),
      backgroundImageUrl: imageUrl,
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl max-h-[94vh] overflow-auto">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b sticky top-0 bg-white z-10">
          <div>
            <h2 className="font-bold text-[#1a2b4c]">Place the fields on your design</h2>
            <p className="text-xs text-muted-foreground">Drag a field to where it should print. Change the size next to each field.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving} className="bg-[#1a2b4c] text-white" data-testid="button-save-design">
              {saving ? "Saving…" : "Save design"}
            </Button>
          </div>
        </div>

        <div className="p-5 grid lg:grid-cols-[1fr_240px] gap-5">
          <div
            ref={areaRef}
            className="relative w-full select-none rounded-lg overflow-hidden border border-gray-200 bg-gray-50"
            style={{ aspectRatio: `${imageWidth} / ${imageHeight}` }}
            data-testid="design-editor-area"
          >
            <img src={previewUrl || imageUrl} alt="Certificate design" className="absolute inset-0 w-full h-full object-cover pointer-events-none" draggable={false} />
            {fields.map((f) => (
              <div
                key={f.key}
                onPointerDown={(e) => startDrag(e, f.key)}
                className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing rounded px-1 border border-dashed border-blue-400/70 bg-blue-500/10 hover:bg-blue-500/20 touch-none"
                style={{ left: `${f.x}%`, top: `${f.y}%` }}
                title={`Drag ${f.label}`}
                data-testid={`design-field-${f.key}`}
              >
                <span
                  className="block whitespace-nowrap leading-tight"
                  style={{ fontSize: `${Math.max(8, f.size * scale)}px`, fontWeight: f.weight, color: f.color }}
                >
                  {SAMPLE[f.key] || `{{${f.key}}}`}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="design-name">Design name</Label>
              <Input id="design-name" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-design-name" />
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium flex items-center gap-1"><Move className="h-4 w-4" /> Fields</p>
              {fields.map((f) => (
                <div key={f.key} className="border rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{f.label}</span>
                    <code className="text-[10px] text-muted-foreground">{`{{${f.key}}}`}</code>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Size
                    <input
                      type="number"
                      min={8}
                      max={120}
                      value={f.size}
                      onChange={(e) => setField(f.key, { size: Math.max(8, Math.min(120, Number(e.target.value) || 8)) })}
                      className="w-16 border rounded px-1.5 py-0.5 text-xs"
                      data-testid={`design-size-${f.key}`}
                    />
                    px
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
