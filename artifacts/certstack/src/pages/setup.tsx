import { useState } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSetupOrganization } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { Award } from "lucide-react";

const formSchema = z.object({
  name: z.string().min(2, "Organization name must be at least 2 characters"),
  email: z.string().email("Invalid email address"),
});

export default function Setup() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  const setupOrg = useSetupOrganization({
    mutation: {
      onSuccess: () => {
        toast({ title: "Organization created", description: "Welcome to CertStack!" });
        setLocation("/dashboard");
      },
      onError: (error: any) => {
        toast({ 
          title: "Error", 
          description: error?.message || "Failed to setup organization",
          variant: "destructive"
        });
      }
    }
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", email: "" },
  });

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
      <div className="mb-8 flex items-center gap-3">
        <div className="h-10 w-10 bg-[#1a2b4c] rounded flex items-center justify-center text-[#f5b027]">
          <Award className="h-6 w-6" />
        </div>
        <span className="text-2xl font-bold text-[#1a2b4c] tracking-tight">CertStack</span>
      </div>
      
      <Card className="w-full max-w-md border-0 shadow-lg">
        <CardHeader className="text-center pb-8 border-b border-gray-100">
          <CardTitle className="text-2xl text-[#1a2b4c]">Set up your organization</CardTitle>
          <CardDescription>
            You need an organization to issue certificates.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-8">
          <Form {...form}>
            <form onSubmit={form.handleSubmit((d) => setupOrg.mutate({ data: d }))} className="space-y-6">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Organization Name</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Acme University" {...field} />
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
                    <FormLabel>Official Contact Email</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="contact@acme.edu" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button 
                type="submit" 
                className="w-full bg-[#1a2b4c] hover:bg-[#1a2b4c]/90 text-white h-11"
                disabled={setupOrg.isPending}
              >
                {setupOrg.isPending ? "Creating..." : "Create Organization"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}