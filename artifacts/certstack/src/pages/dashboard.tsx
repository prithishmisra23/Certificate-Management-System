import { 
  useGetDashboardAnalytics, 
  useGetRecentActivity,
  getGetDashboardAnalyticsQueryKey,
  getGetRecentActivityQueryKey
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FileText, Mail, Award, AlertTriangle, CheckCircle2, Clock, XCircle } from "lucide-react";
import { format } from "date-fns";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

export default function Dashboard() {
  const { data: analytics, isLoading: isLoadingAnalytics } = useGetDashboardAnalytics({
    query: { queryKey: getGetDashboardAnalyticsQueryKey() }
  });
  
  const { data: activity, isLoading: isLoadingActivity } = useGetRecentActivity({ limit: 10 }, {
    query: { queryKey: getGetRecentActivityQueryKey({ limit: 10 }) }
  });

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Dashboard</h1>
        <p className="text-gray-500 mt-1">Overview of your certificate issuance.</p>
      </div>

      {isLoadingAnalytics ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ) : analytics ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard 
            title="Total Certificates" 
            value={analytics.totalCertificates.toString()} 
            icon={Award}
            description={`${analytics.certificatesThisMonth} this month`}
          />
          <StatCard 
            title="Active Templates" 
            value={analytics.totalTemplates.toString()} 
            icon={FileText}
          />
          <StatCard 
            title="Emails Sent" 
            value={analytics.emailsSent.toString()} 
            icon={Mail}
            iconClassName="text-green-600"
          />
          <StatCard 
            title="Email Failures" 
            value={analytics.emailsFailed.toString()} 
            icon={AlertTriangle}
            iconClassName="text-red-600"
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <Card className="lg:col-span-2 border-0 shadow-sm ring-1 ring-gray-100">
          <CardHeader>
            <CardTitle className="text-lg text-[#1a2b4c]">Top Events</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-80 w-full">
              {isLoadingAnalytics ? (
                <Skeleton className="h-full w-full" />
              ) : analytics && analytics.topEvents.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.topEvents}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                    <XAxis dataKey="eventName" axisLine={false} tickLine={false} tick={{fill: '#6b7280'}} />
                    <YAxis axisLine={false} tickLine={false} tick={{fill: '#6b7280'}} />
                    <Tooltip 
                      cursor={{fill: '#f3f4f6'}}
                      contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}}
                    />
                    <Bar dataKey="count" fill="#1a2b4c" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-gray-400">
                  No event data yet
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm ring-1 ring-gray-100 flex flex-col">
          <CardHeader>
            <CardTitle className="text-lg text-[#1a2b4c]">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-auto">
            {isLoadingActivity ? (
              <div className="space-y-4">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : activity && activity.length > 0 ? (
              <div className="space-y-6">
                {activity.map((item) => (
                  <div key={item.id} className="flex gap-3 items-start">
                    <ActivityIcon type={item.type} />
                    <div className="space-y-1">
                      <p className="text-sm font-medium leading-none">
                        {item.type === "certificate_created" ? "Generated certificate" :
                         item.type === "email_sent" ? "Sent email" : "Failed to send email"}
                      </p>
                      <p className="text-sm text-gray-500">
                        {item.recipientName} • {item.eventName}
                      </p>
                      <p className="text-xs text-gray-400">
                        {format(new Date(item.createdAt), "MMM d, h:mm a")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="h-32 flex items-center justify-center text-gray-400">
                No recent activity
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon: Icon, description, iconClassName }: any) {
  return (
    <Card className="border-0 shadow-sm ring-1 ring-gray-100">
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-gray-500">{title}</p>
          <Icon className={`h-5 w-5 text-gray-400 ${iconClassName || ''}`} />
        </div>
        <div className="mt-4">
          <h3 className="text-3xl font-bold text-[#1a2b4c] tracking-tight">{value}</h3>
          {description && <p className="text-sm text-gray-500 mt-1">{description}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function ActivityIcon({ type }: { type: string }) {
  if (type === "certificate_created") return <Award className="h-5 w-5 text-[#f5b027] mt-0.5" />;
  if (type === "email_sent") return <CheckCircle2 className="h-5 w-5 text-green-500 mt-0.5" />;
  if (type === "email_failed") return <XCircle className="h-5 w-5 text-red-500 mt-0.5" />;
  return <Clock className="h-5 w-5 text-gray-400 mt-0.5" />;
}