import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  useListTemplates,
  useCreateTemplate,
  useUpdateTemplate,
  useDeleteTemplate,
  getListTemplatesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { Plus, Pencil, Trash2, FileText, Award } from "lucide-react";
import { format } from "date-fns";

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
  templateHtml: z.string().min(10, "Template HTML is required"),
  primaryColor: z.string().optional(),
  fontFamily: z.string().optional(),
});

type TemplateForm = z.infer<typeof formSchema>;

export default function Templates() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [previewHtml, setPreviewHtml] = useState("");

  const { data: templates, isLoading } = useListTemplates({
    query: { queryKey: getListTemplatesQueryKey() },
  });

  const form = useForm<TemplateForm>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      description: "",
      templateHtml: `<div style="border: 8px solid #1e40af; padding: 60px; text-align: center; font-family: Georgia, serif; min-height: 500px; background: #fafafa;">
  <h1 style="color: #1e40af; font-size: 32px; letter-spacing: 2px;">CERTIFICATE OF COMPLETION</h1>
  <p style="font-size: 20px; margin-top: 30px;">This is to certify that</p>
  <h2 style="font-size: 40px; color: #1e40af; margin: 16px 0; border-bottom: 2px solid #1e40af; display: inline-block; padding-bottom: 8px;">{{name}}</h2>
  <p style="font-size: 18px; margin-top: 20px;">has successfully completed</p>
  <h3 style="font-size: 28px; margin: 12px 0;">{{event}}</h3>
  <p style="font-size: 14px; color: #6b7280; margin-top: 40px;">Issued on {{date}} &bull; Certificate ID: {{certId}}</p>
</div>`,
      primaryColor: "#1e40af",
      fontFamily: "Georgia, serif",
    },
  });

  const createMutation = useCreateTemplate({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
        toast({ title: "Template created" });
        handleClose();
      },
      onError: () => toast({ title: "Failed to create template", variant: "destructive" }),
    },
  });

  const updateMutation = useUpdateTemplate({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
        toast({ title: "Template updated" });
        handleClose();
      },
      onError: () => toast({ title: "Failed to update template", variant: "destructive" }),
    },
  });

  const deleteMutation = useDeleteTemplate({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
        toast({ title: "Template deleted" });
      },
      onError: () => toast({ title: "Failed to delete template", variant: "destructive" }),
    },
  });

  function handleOpen(template?: any) {
    if (template) {
      setEditingId(template.id);
      form.reset({
        name: template.name,
        description: template.description ?? "",
        templateHtml: template.templateHtml,
        primaryColor: template.primaryColor ?? "#1e40af",
        fontFamily: template.fontFamily ?? "Georgia, serif",
      });
      setPreviewHtml(template.templateHtml);
    } else {
      setEditingId(null);
      form.reset();
      setPreviewHtml(form.getValues("templateHtml"));
    }
    setOpen(true);
  }

  function handleClose() {
    setOpen(false);
    setEditingId(null);
    form.reset();
    setPreviewHtml("");
  }

  function onSubmit(data: TemplateForm) {
    if (editingId) {
      updateMutation.mutate({ id: editingId, data });
    } else {
      createMutation.mutate({ data });
    }
  }

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-[#1a2b4c] tracking-tight">Templates</h1>
          <p className="text-gray-500 mt-1">Design the look of your certificates.</p>
        </div>
        <Button
          onClick={() => handleOpen()}
          className="bg-[#1a2b4c] hover:bg-[#1a2b4c]/90 text-white gap-2"
          data-testid="button-create-template"
        >
          <Plus className="h-4 w-4" />
          New Template
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-48 rounded-xl" />)}
        </div>
      ) : templates && templates.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="border-0 shadow-sm ring-1 ring-gray-100 hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="h-8 w-8 rounded flex items-center justify-center flex-shrink-0"
                      style={{ background: tpl.primaryColor ?? "#1a2b4c" }}
                    >
                      <Award className="h-4 w-4 text-white" />
                    </div>
                    <CardTitle className="text-base text-[#1a2b4c] truncate">{tpl.name}</CardTitle>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() => handleOpen(tpl)}
                      data-testid={`button-edit-template-${tpl.id}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50"
                      onClick={() => deleteMutation.mutate({ id: tpl.id })}
                      data-testid={`button-delete-template-${tpl.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {tpl.description && (
                  <p className="text-sm text-gray-500 mb-3 line-clamp-2">{tpl.description}</p>
                )}
                <div className="flex items-center justify-between text-xs text-gray-400">
                  <Badge variant="secondary" className="text-xs">
                    {tpl.certificateCount} cert{tpl.certificateCount !== 1 ? "s" : ""}
                  </Badge>
                  <span>{format(new Date(tpl.createdAt), "MMM d, yyyy")}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="border-0 shadow-sm ring-1 ring-gray-100">
          <CardContent className="flex flex-col items-center justify-center py-20 text-center">
            <FileText className="h-12 w-12 text-gray-300 mb-4" />
            <h3 className="text-lg font-semibold text-gray-700 mb-1">No templates yet</h3>
            <p className="text-sm text-gray-500 mb-6 max-w-xs">Create your first certificate template to start issuing credentials.</p>
            <Button onClick={() => handleOpen()} className="bg-[#1a2b4c] hover:bg-[#1a2b4c]/90 text-white gap-2">
              <Plus className="h-4 w-4" /> Create Template
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Template" : "New Template"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Template Name</FormLabel>
                      <FormControl><Input placeholder="e.g. Course Completion" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="primaryColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Primary Color</FormLabel>
                      <FormControl>
                        <div className="flex gap-2">
                          <Input type="color" className="w-12 p-1 h-10" {...field} value={field.value ?? "#1e40af"} />
                          <Input placeholder="#1e40af" {...field} value={field.value ?? ""} />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description (optional)</FormLabel>
                    <FormControl><Input placeholder="Brief description of this template..." {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="fontFamily"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Font Family</FormLabel>
                    <FormControl><Input placeholder="e.g. Georgia, serif" {...field} value={field.value ?? ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="templateHtml"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Template HTML</FormLabel>
                    <p className="text-xs text-gray-500 -mt-1">
                      Use <code className="bg-gray-100 px-1 rounded">{"{{name}}"}</code>, <code className="bg-gray-100 px-1 rounded">{"{{event}}"}</code>, <code className="bg-gray-100 px-1 rounded">{"{{date}}"}</code>, <code className="bg-gray-100 px-1 rounded">{"{{certId}}"}</code>
                    </p>
                    <FormControl>
                      <Textarea
                        rows={12}
                        className="font-mono text-xs"
                        {...field}
                        onChange={(e) => { field.onChange(e); setPreviewHtml(e.target.value); }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {previewHtml && (
                <div>
                  <p className="text-sm font-medium text-gray-700 mb-2">Preview</p>
                  <div
                    className="border rounded-lg overflow-hidden"
                    style={{ transform: "scale(0.6)", transformOrigin: "top left", height: "320px", width: "166.67%" }}
                  >
                    <div dangerouslySetInnerHTML={{ __html: previewHtml
                      .replace(/\{\{name\}\}/g, "Jane Smith")
                      .replace(/\{\{event\}\}/g, "Sample Course")
                      .replace(/\{\{date\}\}/g, "May 2, 2025")
                      .replace(/\{\{certId\}\}/g, "CERT-2025-1-ABC123")
                    }} />
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={handleClose}>Cancel</Button>
                <Button type="submit" className="bg-[#1a2b4c] text-white" disabled={isSubmitting}>
                  {isSubmitting ? "Saving..." : editingId ? "Update Template" : "Create Template"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
