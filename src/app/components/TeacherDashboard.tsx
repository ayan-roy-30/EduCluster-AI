import { Link, useNavigate } from "react-router";
import { ArrowLeft, Users, TrendingUp, AlertCircle, Brain, UserCheck, Filter, LogOut, FileDown, Eye, Mail, Calendar, Clock, Send, X, BookOpen, CheckCircle, Loader2, Moon, Sun, RefreshCw, Plus, Trash2, Download, ClipboardList, Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Badge } from "./ui/badge";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "./ui/dialog";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, BarChart, Bar, Legend, PieChart, Pie } from "recharts";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { generateReportPDF } from "../utils/generateReport";
import { toast } from "sonner";

type ClassInfo = {
  className: string;
  totalStudents: number;
  subject: string;
  term: string;
};

type Cluster = {
  name: string;
  count: number;
  avgScore: number;
  color: string;
  description: string;
};

type ScatterPoint = {
  studyHours: number;
  score: number;
  cluster: string;
  name: string;
};

type SubjectClusterDistribution = {
  subject: string;
  highPerf: number;
  steady: number;
  developing: number;
  needs: number;
};

type AtRiskStudent = {
  name: string;
  id: string;
  avgScore: number;
  subjects: string[];
  lastActive: string;
};

type AiInsight = {
  type: string;
  message: string;
  action: string;
  priority: "High" | "Medium" | "Low";
};

type TeacherAnalysis = {
  classInfo: ClassInfo;
  clusters: Cluster[];
  scatterData: ScatterPoint[];
  subjectPerformance: SubjectClusterDistribution[];
  atRiskStudents: AtRiskStudent[];
  aiInsights: AiInsight[];
  generatedAt: string;
};

function getClusterColor(clusters: Cluster[], cluster: string) {
  const clusterInfo = clusters.find((c) => c.name === cluster);
  return clusterInfo?.color || "#64748b";
}

export function TeacherDashboard() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [analysis, setAnalysis] = useState<TeacherAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedSubject, setSelectedSubject] = useState("all");
  const [selectedAlgorithm, setSelectedAlgorithm] = useState("kmeans");
  const [clusterCount, setClusterCount] = useState(3);
  const [reanalyzing, setReanalyzing] = useState(false);
  const { token, user, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // ── Modal state ──────────────────────────────────────────────────
  const [detailsStudent, setDetailsStudent] = useState<AtRiskStudent | null>(null);
  const [detailsData, setDetailsData] = useState<Record<string, any> | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [meetingStudent, setMeetingStudent] = useState<AtRiskStudent | null>(null);
  const [meetingDate, setMeetingDate] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [meetingAgenda, setMeetingAgenda] = useState("");
  const [meetingNotes, setMeetingNotes] = useState("");
  const [meetingSaving, setMeetingSaving] = useState(false);
  const [meetingSuccess, setMeetingSuccess] = useState(false);

  // ── Manual entry state ────────────────────────────────────────────
  const [manualMode, setManualMode] = useState(false);
  const [manualStudents, setManualStudents] = useState<Record<string, any>[]>([]);
  const [manualForm, setManualForm] = useState({
    name: "", studentId: "", attendancePct: "",
    bengali: "", english: "", math: "", science: "",
    assignmentScore: "", classParticipation: "", studyHoursPerWeek: "",
    coCurricularActivity: "No",
  });
  const [savingManual, setSavingManual] = useState(false);
  const [analyzingManual, setAnalyzingManual] = useState(false);
  const [manualStudentsList, setManualStudentsList] = useState<any[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [activeTab, setActiveTab] = useState("clustering");

  const [messageStudent, setMessageStudent] = useState<AtRiskStudent | null>(null);
  const [msgSubject, setMsgSubject] = useState("");
  const [msgBody, setMsgBody] = useState("");
  const [msgSending, setMsgSending] = useState(false);
  const [msgSuccess, setMsgSuccess] = useState(false);

  function handleLogout() {
    logout();
    toast.success("Logged out successfully");
    navigate("/");
  }

  // ── View Details handler ─────────────────────────────────────────
  async function openDetails(student: AtRiskStudent) {
    setDetailsStudent(student);
    setDetailsData(null);
    setDetailsLoading(true);
    try {
      const res = await fetch(`/api/teacher/student/${encodeURIComponent(student.id)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setDetailsData(data);
    } catch { /* ignore */ }
    setDetailsLoading(false);
  }

  // ── Schedule Meeting handler ─────────────────────────────────────
  function openMeeting(student: AtRiskStudent) {
    setMeetingStudent(student);
    setMeetingDate("");
    setMeetingTime("");
    setMeetingAgenda("");
    setMeetingNotes("");
    setMeetingSuccess(false);
  }

  async function submitMeeting() {
    if (!meetingStudent || !meetingDate || !meetingTime) return;
    setMeetingSaving(true);
    try {
      const res = await fetch("/api/teacher/meetings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          studentId: meetingStudent.id,
          studentName: meetingStudent.name,
          date: meetingDate,
          time: meetingTime,
          agenda: meetingAgenda,
          notes: meetingNotes,
        }),
      });
      if (res.ok) {
        setMeetingSuccess(true);
        toast.success("Meeting scheduled successfully");
      }
    } catch { /* ignore */ }
    setMeetingSaving(false);
  }

  // ── Send Message handler ─────────────────────────────────────────
  function openMessage(student: AtRiskStudent) {
    setMessageStudent(student);
    setMsgSubject("");
    setMsgBody("");
    setMsgSuccess(false);
  }

  async function submitMessage() {
    if (!messageStudent || !msgBody.trim()) return;
    setMsgSending(true);
    try {
      const res = await fetch("/api/teacher/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          studentId: messageStudent.id,
          studentName: messageStudent.name,
          subject: msgSubject,
          message: msgBody,
        }),
      });
      if (res.ok) {
        setMsgSuccess(true);
        toast.success("Message sent successfully");
      }
    } catch { /* ignore */ }
    setMsgSending(false);
  }

  async function fetchJson(url: string) {
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = typeof json?.error === "string" ? json.error : `Request failed (${res.status})`;
      throw new Error(message);
    }
    return json;
  }

  // ── Fetch student list for manage tab ─────────────────────────────
  async function loadStudentsList() {
    setLoadingStudents(true);
    try {
      const data = await fetchJson("/api/teacher/students");
      setManualStudentsList(data.students || []);
    } catch { /* ignore */ }
    setLoadingStudents(false);
  }

  // ── Save a single manual student entry ────────────────────────────
  async function saveManualStudent() {
    if (!manualForm.name.trim() || !manualForm.studentId.trim()) {
      toast.error("Student name and Student ID are required");
      return;
    }
    setSavingManual(true);
    try {
      const res = await fetch("/api/teacher/students/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(manualForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to save");
      toast.success(`Student "${manualForm.name}" saved!`);
      setManualForm({ name: "", studentId: "", attendancePct: "", bengali: "", english: "", math: "", science: "", assignmentScore: "", classParticipation: "", studyHoursPerWeek: "", coCurricularActivity: "No" });
      loadStudentsList();
    } catch (e: any) {
      toast.error(e.message || "Save failed");
    } finally {
      setSavingManual(false);
    }
  }

  // ── Delete a student ──────────────────────────────────────────────
  async function deleteStudent(sid: string) {
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(sid)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        toast.success("Student deleted");
        loadStudentsList();
      }
    } catch { /* ignore */ }
  }

  // ── Run analysis on manually entered data ─────────────────────────
  async function analyzeManualData() {
    setAnalyzingManual(true);
    setError(null);
    try {
      const res = await fetch("/api/teacher/analyze-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ algorithm: selectedAlgorithm, nClusters: clusterCount }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Analysis failed");
      setAnalysis(data);
      toast.success("Analysis complete!");
    } catch (e: any) {
      toast.error(e.message || "Analysis failed");
    } finally {
      setAnalyzingManual(false);
    }
  }

  // ── Export Excel download ─────────────────────────────────────────
  async function downloadExcel() {
    try {
      const res = await fetch("/api/teacher/export", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `students_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Excel file downloaded!");
    } catch (e: any) {
      toast.error(e.message || "Export failed");
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError(null);
        const url = selectedSubject === "all"
          ? "/api/teacher/analysis"
          : `/api/teacher/analysis?subject=${selectedSubject}`;
        const res = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = typeof data?.error === "string" ? data.error : `Request failed (${res.status})`;
          throw new Error(msg);
        }
        if (!cancelled) setAnalysis(data);
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message ?? e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [token, selectedSubject]);

  // ── Re-analyze when algorithm or cluster count changes ───────────
  const isFirstRender = useRef(true);
  useEffect(() => {
    // Skip on first render — initial load handles that
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    // Only re-analyze if we already have analysis data
    if (!analysis) return;

    let cancelled = false;
    async function reanalyze() {
      try {
        setReanalyzing(true);
        setError(null);
        const res = await fetch("/api/teacher/reanalyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ algorithm: selectedAlgorithm, nClusters: clusterCount }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(typeof data?.error === "string" ? data.error : "Re-analysis failed");
        }
        if (!cancelled) {
          setAnalysis(data);
          toast.success(`Re-analyzed with ${selectedAlgorithm.toUpperCase()}${selectedAlgorithm !== "dbscan" ? ` (${clusterCount} clusters)` : ""}`);
        }
      } catch (e: any) {
        if (!cancelled) {
          setError(String(e?.message ?? e));
          toast.error(String(e?.message ?? "Re-analysis failed"));
        }
      } finally {
        if (!cancelled) setReanalyzing(false);
      }
    }

    reanalyze();
    return () => { cancelled = true; };
  }, [selectedAlgorithm, clusterCount]);

  const classInfo: Partial<ClassInfo> = analysis?.classInfo ?? {};
  const clusters: Cluster[] = analysis?.clusters ?? [];
  const scatterData: ScatterPoint[] = analysis?.scatterData ?? [];
  const subjectPerformance: SubjectClusterDistribution[] = analysis?.subjectPerformance ?? [];
  const atRiskStudents: AtRiskStudent[] = analysis?.atRiskStudents ?? [];
  const aiInsights: AiInsight[] = analysis?.aiInsights ?? [];

  const pieData = useMemo(
    () =>
      clusters.map((cluster) => ({
        name: cluster.name,
        value: cluster.count,
        color: cluster.color,
      })),
    [clusters],
  );

  const hasClass = Boolean(classInfo.className || typeof classInfo.totalStudents === "number");
  const hasClusters = clusters.length > 0;
  const hasScatterData = scatterData.length > 0;
  const hasSubjectPerformance = subjectPerformance.length > 0;
  const hasAiInsights = aiInsights.length > 0;
  const hasAtRiskStudents = atRiskStudents.length > 0;

  const generatedAtLabel = analysis?.generatedAt
    ? new Date(analysis.generatedAt).toLocaleString()
    : null;

  async function onFileSelected(file: File) {
    try {
      setUploading(true);
      setError(null);

      const form = new FormData();
      form.append("file", file);
      form.append("algorithm", selectedAlgorithm);
      form.append("nClusters", String(clusterCount));

      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch("/api/teacher/upload", {
        method: "POST",
        headers,
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof json?.error === "string" ? json.error : "Upload failed");
      }

      setAnalysis(json);
      toast.success(`Analysis complete using ${selectedAlgorithm.toUpperCase()} with ${clusterCount} clusters`);
    } catch (e: any) {
      setError(String(e?.message ?? e));
      toast.error(String(e?.message ?? "Upload failed"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function triggerUpload() {
    fileInputRef.current?.click();
  }

  return (
    <div className="min-h-screen pb-12">
      {/* Header */}
      <header className="border-b border-white/20 dark:border-white/10 bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Link to="/">
                <Button variant="ghost" size="sm" className="gap-2">
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </Button>
              </Link>
              <div>
                <h1 className="text-2xl font-semibold">Teacher Dashboard</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {hasClass
                    ? `${classInfo.className ?? ""}${classInfo.className && typeof classInfo.totalStudents === "number" ? " • " : ""}${typeof classInfo.totalStudents === "number" ? `${classInfo.totalStudents} Students` : ""}`
                    : "No class selected"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                <SelectTrigger className="w-[150px] bg-white dark:bg-slate-800">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Subjects</SelectItem>
                  <SelectItem value="math">Mathematics</SelectItem>
                  <SelectItem value="science">Science</SelectItem>
                  <SelectItem value="english">English</SelectItem>
                  <SelectItem value="bengali">Bengali</SelectItem>
                </SelectContent>
              </Select>

              {/* Algorithm picker */}
              <Select value={selectedAlgorithm} onValueChange={setSelectedAlgorithm}>
                <SelectTrigger className="w-[160px] bg-white dark:bg-slate-800" title="Choose the clustering algorithm used to group students">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="kmeans">
                    <span className="font-medium">KMeans</span>
                    <span className="block text-xs text-slate-500">Groups into K equal-sized clusters</span>
                  </SelectItem>
                  <SelectItem value="dbscan">
                    <span className="font-medium">DBSCAN</span>
                    <span className="block text-xs text-slate-500">Finds natural clusters, detects outliers</span>
                  </SelectItem>
                  <SelectItem value="hierarchical">
                    <span className="font-medium">Hierarchical</span>
                    <span className="block text-xs text-slate-500">Tree-based nested cluster hierarchy</span>
                  </SelectItem>
                </SelectContent>
              </Select>

              {/* Cluster count (not for DBSCAN) */}
              {selectedAlgorithm !== "dbscan" && (
                <Select value={String(clusterCount)} onValueChange={(v) => setClusterCount(Number(v))}>
                  <SelectTrigger className="w-[120px] bg-white dark:bg-slate-800">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[2, 3, 4, 5, 6].map((n) => (
                      <SelectItem key={n} value={String(n)}>{n} Clusters</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onFileSelected(file);
                }}
              />
              <Button onClick={triggerUpload} disabled={uploading} className="gap-2">
                {uploading ? "Uploading…" : "Upload Excel/CSV"}
              </Button>
              <Button variant="outline" className="gap-2" onClick={() => { setActiveTab("manage"); loadStudentsList(); }}>
                <Plus className="w-4 h-4" />
                Manual Entry
              </Button>
              <Button variant="outline" className="gap-2 border-green-200 text-green-700 hover:bg-green-50" onClick={downloadExcel}>
                <Download className="w-4 h-4" />
                Export Excel
              </Button>
              {analysis && (
                <Button
                  variant="outline"
                  className="gap-2 border-purple-200 text-purple-700 hover:bg-purple-50"
                  onClick={() => {
                    generateReportPDF(analysis, user?.name ?? "Teacher");
                    toast.success("PDF report generated");
                  }}
                >
                  <FileDown className="w-4 h-4" />
                  Report PDF
                </Button>
              )}
              <Button variant="ghost" size="icon" onClick={toggleTheme} className="rounded-full" aria-label="Toggle theme">
                {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </Button>
              <Button variant="ghost" className="gap-2 text-red-500 hover:text-red-600" onClick={handleLogout}>
                <LogOut className="w-4 h-4" />
                Logout
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-8">
        {loading ? (
          <Card className="p-4 bg-white/80 backdrop-blur-sm border-white/20 mb-6">
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <p className="text-sm text-slate-600">Loading analysis…</p>
            </div>
          </Card>
        ) : null}

        {reanalyzing ? (
          <Card className="p-4 bg-blue-50 dark:bg-blue-900/20 backdrop-blur-sm border-blue-200 dark:border-blue-800 mb-6">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
              <p className="text-sm text-blue-700 dark:text-blue-300">
                Re-analyzing with {selectedAlgorithm.toUpperCase()}
                {selectedAlgorithm !== "dbscan" ? ` (${clusterCount} clusters)` : ""}…
              </p>
            </div>
          </Card>
        ) : null}

        {error ? (
          <Card className="p-4 bg-white/80 backdrop-blur-sm border-white/20 mb-6">
            <p className="text-sm text-red-700">{error}</p>
            <p className="text-xs text-slate-600 mt-1">
              Make sure MongoDB is running at <span className="font-mono">{`mongodb://localhost:27017`}</span> and the API server is started.
            </p>
          </Card>
        ) : null}

        {/* First-time teacher: no data uploaded yet */}
        {!loading && !error && !analysis ? (
          <Card className="p-12 bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm border-white/20 mb-6 text-center">
            <div className="flex flex-col items-center gap-4 max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
                <BookOpen className="w-8 h-8 text-white" />
              </div>
              <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100">Welcome to EduCluster AI!</h2>
              <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed">
                Upload a student data file (CSV or Excel) to get started. The AI will cluster students by performance, identify at-risk learners, and provide actionable insights.
              </p>
              <div className="flex flex-col gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 rounded-lg p-4 w-full">
                <p className="font-medium text-slate-700 dark:text-slate-300 text-sm">Your file should include columns like:</p>
                <p>Student Name, Student ID, subject scores (Math, Science, English, Bengali), Study Hours, Attendance %, etc.</p>
              </div>
              <div className="flex gap-3 mt-2">
                <Button onClick={triggerUpload} size="lg" className="gap-2">
                  <TrendingUp className="w-4 h-4" />
                  Upload File
                </Button>
                <Button onClick={() => { setActiveTab("manage"); loadStudentsList(); }} size="lg" variant="outline" className="gap-2">
                  <ClipboardList className="w-4 h-4" />
                  Enter Manually
                </Button>
              </div>
            </div>
          </Card>
        ) : null}

        {generatedAtLabel ? (
          <p className="text-xs text-slate-600 mb-4">Last analysis: {generatedAtLabel}</p>
        ) : null}

        {/* Cluster Overview Cards */}
        <div className="grid md:grid-cols-4 gap-4 mb-8">
          {hasClusters ? (
            clusters.map((cluster) => (
              <Card 
                key={cluster.name}
                className="p-6 bg-white/80 backdrop-blur-sm border-white/20 hover:shadow-lg transition-shadow cursor-pointer"
                style={{ borderLeft: `4px solid ${cluster.color}` }}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-600">{cluster.name}</span>
                  <Users className="w-4 h-4" style={{ color: cluster.color }} />
                </div>
                <div className="text-3xl font-bold mb-1">{cluster.count}</div>
                <div className="text-sm text-slate-600 mb-2">Avg: {cluster.avgScore}%</div>
                <p className="text-xs text-slate-500">{cluster.description}</p>
              </Card>
            ))
          ) : (
            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20 md:col-span-4">
              <p className="text-sm text-slate-600">No clustering data loaded.</p>
            </Card>
          )}
        </div>

        {/* Main Content */}
        <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); if (v === "manage" && !manualStudentsList.length) loadStudentsList(); }} className="space-y-6">
          <TabsList className="bg-white/80 backdrop-blur-sm border border-white/20">
            <TabsTrigger value="clustering">Performance Clustering</TabsTrigger>
            <TabsTrigger value="insights">AI Insights</TabsTrigger>
            <TabsTrigger value="atrisk">At-Risk Students</TabsTrigger>
            <TabsTrigger value="manage">Manage Students</TabsTrigger>
          </TabsList>

          {/* Clustering Tab */}
          <TabsContent value="clustering" className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              {/* Scatter Plot - Main clustering visualization */}
              <Card className="lg:col-span-2 p-6 bg-white/80 backdrop-blur-sm border-white/20">
                <h3 className="text-lg font-semibold mb-4">Student Performance Clusters</h3>
                <p className="text-sm text-slate-600 mb-4">
                  Students plotted by study hours vs performance score, grouped by ML clustering algorithm
                </p>
                {hasScatterData ? (
                  <>
                    <ResponsiveContainer width="100%" height={400}>
                      <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis 
                          type="number" 
                          dataKey="studyHours" 
                          name="Study Hours" 
                          unit="h/week"
                          stroke="#64748b"
                          label={{ value: 'Study Hours per Week', position: 'insideBottom', offset: -10 }}
                        />
                        <YAxis 
                          type="number" 
                          dataKey="score" 
                          name="Score" 
                          unit="%"
                          stroke="#64748b"
                          label={{ value: 'Performance Score', angle: -90, position: 'insideLeft' }}
                        />
                        <Tooltip 
                          cursor={{ strokeDasharray: '3 3' }}
                          contentStyle={{ background: 'rgba(255, 255, 255, 0.9)', border: '1px solid #e2e8f0', borderRadius: '8px' }}
                          formatter={(value: any, name: string) => {
                            if (name === "studyHours") return [`${value} hours/week`, "Study Hours"];
                            if (name === "score") return [`${value}%`, "Score"];
                            return value;
                          }}
                        />
                        <Scatter name="Students" data={scatterData} fill="#8884d8">
                          {scatterData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={getClusterColor(clusters, entry.cluster)} />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                    <div className="flex flex-wrap gap-4 mt-4">
                      {clusters.map((cluster) => (
                        <div key={cluster.name} className="flex items-center gap-2">
                          <div 
                            className="w-3 h-3 rounded-full" 
                            style={{ backgroundColor: cluster.color }}
                          />
                          <span className="text-sm text-slate-600">{cluster.name}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="h-[400px] flex items-center justify-center text-sm text-slate-500">
                    No clustering scatter data loaded.
                  </div>
                )}
              </Card>

              {/* Pie Chart */}
              <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                <h3 className="text-lg font-semibold mb-4">Cluster Distribution</h3>
                {hasClusters ? (
                  <>
                    <ResponsiveContainer width="100%" height={300}>
                      <PieChart>
                        <Pie
                          data={pieData}
                          cx="50%"
                          cy="50%"
                          labelLine={false}
                          label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                          outerRadius={80}
                          fill="#8884d8"
                          dataKey="value"
                        >
                          {pieData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip 
                          contentStyle={{ background: 'rgba(255, 255, 255, 0.9)', border: '1px solid #e2e8f0', borderRadius: '8px' }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="mt-4 space-y-2">
                      {clusters.map((cluster) => (
                        <div key={cluster.name} className="flex justify-between items-center text-sm">
                          <div className="flex items-center gap-2">
                            <div 
                              className="w-3 h-3 rounded-full" 
                              style={{ backgroundColor: cluster.color }}
                            />
                            <span>{cluster.name}</span>
                          </div>
                          <span className="font-semibold">{cluster.count} students</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="h-[300px] flex items-center justify-center text-sm text-slate-500">
                    No cluster distribution data loaded.
                  </div>
                )}
              </Card>
            </div>

            {/* Subject-wise Performance */}
            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
              <h3 className="text-lg font-semibold mb-4">Subject-wise Cluster Distribution</h3>
              {hasSubjectPerformance ? (
                <ResponsiveContainer width="100%" height={350}>
                  <BarChart data={subjectPerformance}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="subject" stroke="#64748b" />
                    <YAxis stroke="#64748b" />
                    <Tooltip 
                      contentStyle={{ background: 'rgba(255, 255, 255, 0.9)', border: '1px solid #e2e8f0', borderRadius: '8px' }}
                    />
                    <Legend />
                    <Bar dataKey="highPerf" stackId="a" fill="#10b981" name="High Performers" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="steady" stackId="a" fill="#3b82f6" name="Steady Learners" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="developing" stackId="a" fill="#f59e0b" name="Developing Skills" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="needs" stackId="a" fill="#ef4444" name="Needs Support" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[350px] flex items-center justify-center text-sm text-slate-500">
                  No subject-wise distribution data loaded.
                </div>
              )}
            </Card>
          </TabsContent>

          {/* AI Insights Tab */}
          <TabsContent value="insights" className="space-y-4">
            <Card className="p-6 bg-gradient-to-br from-purple-50 to-blue-50 border-purple-200">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-purple-500 to-blue-600 flex items-center justify-center flex-shrink-0">
                  <Brain className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold mb-1">AI-Powered Analytics</h3>
                  <p className="text-slate-600">
                    Machine learning algorithms have analyzed student performance patterns, learning behaviors,
                    and historical data to provide actionable insights.
                  </p>
                </div>
              </div>
            </Card>

            {hasAiInsights ? (
              <div className="grid gap-4">
                {aiInsights.map((insight, index) => (
                  <Card key={index} className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Badge 
                          variant="outline"
                          className={
                            insight.priority === "High" ? "border-red-200 text-red-700 bg-red-50" :
                            insight.priority === "Medium" ? "border-orange-200 text-orange-700 bg-orange-50" :
                            "border-blue-200 text-blue-700 bg-blue-50"
                          }
                        >
                          {insight.priority} Priority
                        </Badge>
                        <Badge variant="outline">
                          {insight.type}
                        </Badge>
                      </div>
                      {insight.priority === "High" && (
                        <AlertCircle className="w-5 h-5 text-red-600" />
                      )}
                    </div>
                    <p className="text-slate-700 mb-3">{insight.message}</p>
                    <Button variant="outline" size="sm" className="gap-2">
                      <UserCheck className="w-4 h-4" />
                      {insight.action}
                    </Button>
                  </Card>
                ))}
              </div>
            ) : (
              <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                <p className="text-sm text-slate-600">No AI insights loaded.</p>
              </Card>
            )}

            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
              <h3 className="text-lg font-semibold mb-4">Cluster Movement Predictions</h3>
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 bg-green-50 rounded-lg">
                  <TrendingUp className="w-5 h-5 text-green-600 mt-0.5" />
                  <div>
                    <p className="font-medium text-green-900">Upward Trajectory</p>
                    <p className="text-sm text-green-700">8 students predicted to move to higher clusters within 4 weeks</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-4 bg-orange-50 rounded-lg">
                  <AlertCircle className="w-5 h-5 text-orange-600 mt-0.5" />
                  <div>
                    <p className="font-medium text-orange-900">Requires Attention</p>
                    <p className="text-sm text-orange-700">3 students at risk of moving to lower clusters without intervention</p>
                  </div>
                </div>
              </div>
            </Card>
          </TabsContent>

          {/* At-Risk Students Tab */}
          <TabsContent value="atrisk" className="space-y-4">
            <Card className="p-6 bg-gradient-to-br from-red-50 to-orange-50 border-red-200">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-red-500 to-orange-600 flex items-center justify-center flex-shrink-0">
                  <AlertCircle className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold mb-1">Students Requiring Immediate Support</h3>
                  <p className="text-slate-600">
                    These students are in the 'Needs Support' cluster and require personalized intervention strategies.
                  </p>
                </div>
              </div>
            </Card>

            {hasAtRiskStudents ? (
              <div className="grid gap-4">
                {atRiskStudents.map((student) => (
                  <Card key={student.id} className="p-6 bg-white/80 backdrop-blur-sm border-white/20 hover:shadow-lg transition-shadow">
                    <div className="flex items-start justify-between mb-4">
                      <div>
                        <h4 className="font-semibold text-lg">{student.name}</h4>
                        <p className="text-sm text-slate-600">{student.id}</p>
                      </div>
                      <Badge variant="outline" className="border-red-200 text-red-700 bg-red-50">
                        Score: {student.avgScore}%
                      </Badge>
                    </div>
                    
                    <div className="flex items-center gap-4 mb-4">
                      <div>
                        <p className="text-sm text-slate-600 mb-1">Struggling Subjects:</p>
                        <div className="flex gap-2">
                          {student.subjects.map((subject) => (
                            <Badge key={subject} variant="outline">
                              {subject}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="ml-auto">
                        <p className="text-sm text-slate-600">Last Active:</p>
                        <p className="text-sm font-medium">{student.lastActive}</p>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button size="sm" className="gap-2" onClick={() => openMeeting(student)}>
                        <UserCheck className="w-4 h-4" />
                        Schedule Meeting
                      </Button>
                      <Button size="sm" variant="outline" className="gap-2" onClick={() => openDetails(student)}>
                        <Eye className="w-4 h-4" />
                        View Details
                      </Button>
                      <Button size="sm" variant="outline" className="gap-2" onClick={() => openMessage(student)}>
                        <Mail className="w-4 h-4" />
                        Send Message
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                <p className="text-sm text-slate-600">No at-risk students loaded.</p>
              </Card>
            )}

            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
              <h3 className="text-lg font-semibold mb-4">Recommended Interventions</h3>
              <div className="space-y-3">
                <div className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg">
                  <input type="checkbox" className="mt-1" />
                  <div>
                    <p className="font-medium">One-on-one tutoring sessions</p>
                    <p className="text-sm text-slate-600">Schedule weekly 30-minute sessions with struggling students</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg">
                  <input type="checkbox" className="mt-1" />
                  <div>
                    <p className="font-medium">Simplified learning materials</p>
                    <p className="text-sm text-slate-600">Provide adaptive content suited to current skill level</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg">
                  <input type="checkbox" className="mt-1" />
                  <div>
                    <p className="font-medium">Parent communication</p>
                    <p className="text-sm text-slate-600">Set up meetings with parents to discuss support strategies</p>
                  </div>
                </div>
              </div>
            </Card>
          </TabsContent>

          {/* ════════════════ MANAGE STUDENTS TAB ════════════════ */}
          <TabsContent value="manage" className="space-y-6">
            {/* Header */}
            <Card className="p-6 bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center flex-shrink-0">
                  <ClipboardList className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold mb-1">Manage Students</h3>
                  <p className="text-slate-600 text-sm">
                    Add students manually, view all entries, and run analysis on your student data.
                    Only students added here can register on the platform.
                  </p>
                </div>
              </div>
            </Card>

            {/* Manual Entry Form */}
            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
              <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" />
                Add Student
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Row 1: Identity */}
                <div>
                  <Label className="text-sm font-medium">Student Name *</Label>
                  <Input
                    placeholder="e.g. Rahul Sharma"
                    value={manualForm.name}
                    onChange={(e) => setManualForm(f => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Student ID *</Label>
                  <Input
                    placeholder="e.g. STU001"
                    value={manualForm.studentId}
                    onChange={(e) => setManualForm(f => ({ ...f, studentId: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Attendance %</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="e.g. 85"
                    value={manualForm.attendancePct}
                    onChange={(e) => setManualForm(f => ({ ...f, attendancePct: e.target.value }))}
                  />
                </div>

                {/* Row 2: Subjects */}
                <div>
                  <Label className="text-sm font-medium">Bengali</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="Score 0-100"
                    value={manualForm.bengali}
                    onChange={(e) => setManualForm(f => ({ ...f, bengali: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">English</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="Score 0-100"
                    value={manualForm.english}
                    onChange={(e) => setManualForm(f => ({ ...f, english: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Math</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="Score 0-100"
                    value={manualForm.math}
                    onChange={(e) => setManualForm(f => ({ ...f, math: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Science</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="Score 0-100"
                    value={manualForm.science}
                    onChange={(e) => setManualForm(f => ({ ...f, science: e.target.value }))}
                  />
                </div>

                {/* Row 3: Extra metrics */}
                <div>
                  <Label className="text-sm font-medium">Assignment Score</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="0-100"
                    value={manualForm.assignmentScore}
                    onChange={(e) => setManualForm(f => ({ ...f, assignmentScore: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Class Participation</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="0-100"
                    value={manualForm.classParticipation}
                    onChange={(e) => setManualForm(f => ({ ...f, classParticipation: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Study Hours/Week</Label>
                  <Input
                    type="number" min="0" max="100"
                    placeholder="e.g. 12"
                    value={manualForm.studyHoursPerWeek}
                    onChange={(e) => setManualForm(f => ({ ...f, studyHoursPerWeek: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">Co-curricular Activity</Label>
                  <select
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                    value={manualForm.coCurricularActivity}
                    onChange={(e) => setManualForm(f => ({ ...f, coCurricularActivity: e.target.value }))}
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <Button onClick={saveManualStudent} disabled={savingManual} className="gap-2">
                  {savingManual ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Student
                </Button>
                <Button
                  variant="outline"
                  className="gap-2 border-blue-200 text-blue-700 hover:bg-blue-50"
                  onClick={analyzeManualData}
                  disabled={analyzingManual || manualStudentsList.length < 3}
                >
                  {analyzingManual ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
                  Run Analysis ({manualStudentsList.length} students)
                </Button>
                <Button variant="outline" className="gap-2 border-green-200 text-green-700 hover:bg-green-50" onClick={downloadExcel}>
                  <Download className="w-4 h-4" />
                  Export Excel
                </Button>
              </div>
              {manualStudentsList.length > 0 && manualStudentsList.length < 3 && (
                <p className="text-xs text-amber-600 mt-2">Need at least 3 students to run analysis.</p>
              )}
            </Card>

            {/* Student List */}
            <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Users className="w-5 h-5 text-blue-600" />
                  Enrolled Students ({manualStudentsList.length})
                </h3>
                <Button size="sm" variant="ghost" onClick={loadStudentsList} disabled={loadingStudents}>
                  <RefreshCw className={`w-4 h-4 ${loadingStudents ? "animate-spin" : ""}`} />
                </Button>
              </div>

              {loadingStudents ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                  <span className="ml-2 text-sm text-slate-500">Loading students…</span>
                </div>
              ) : manualStudentsList.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  No students added yet. Use the form above or upload a CSV/Excel file.
                </p>
              ) : (
                <div className="overflow-auto max-h-96">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 border-b">
                      <tr>
                        <th className="text-left py-2 px-3 font-medium">Name</th>
                        <th className="text-left py-2 px-3 font-medium">ID</th>
                        <th className="text-center py-2 px-3 font-medium">Attendance</th>
                        <th className="text-center py-2 px-3 font-medium">Bengali</th>
                        <th className="text-center py-2 px-3 font-medium">English</th>
                        <th className="text-center py-2 px-3 font-medium">Math</th>
                        <th className="text-center py-2 px-3 font-medium">Science</th>
                        <th className="text-center py-2 px-3 font-medium">Avg</th>
                        <th className="text-right py-2 px-3 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {manualStudentsList.map((s: any) => {
                        const avg = Math.round(((s.bengali || 0) + (s.english || 0) + (s.math || 0) + (s.science || 0)) / 4);
                        return (
                          <tr key={s.studentId} className="hover:bg-slate-50 transition-colors">
                            <td className="py-2 px-3 font-medium">{s.name}</td>
                            <td className="py-2 px-3 text-slate-600">{s.studentId}</td>
                            <td className="py-2 px-3 text-center">{s.attendancePct ?? "—"}%</td>
                            <td className="py-2 px-3 text-center">{s.bengali ?? "—"}</td>
                            <td className="py-2 px-3 text-center">{s.english ?? "—"}</td>
                            <td className="py-2 px-3 text-center">{s.math ?? "—"}</td>
                            <td className="py-2 px-3 text-center">{s.science ?? "—"}</td>
                            <td className="py-2 px-3 text-center">
                              <Badge variant={avg >= 60 ? "default" : "destructive"}>{avg}%</Badge>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <Button size="sm" variant="ghost" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => deleteStudent(s.studentId)}>
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* ════════════════ VIEW DETAILS DIALOG ════════════════ */}
      <Dialog open={!!detailsStudent} onOpenChange={(open) => !open && setDetailsStudent(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Eye className="w-5 h-5 text-blue-600" />
              Student Details
            </DialogTitle>
            <DialogDescription>
              Full performance breakdown for {detailsStudent?.name}
            </DialogDescription>
          </DialogHeader>

          {detailsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
              <span className="ml-2 text-sm text-slate-500">Loading student data…</span>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Identity */}
              <div className="p-4 rounded-lg bg-gradient-to-r from-blue-50 to-purple-50 border border-blue-100">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="font-bold text-lg text-slate-900">{detailsStudent?.name}</h4>
                    <p className="text-sm text-slate-500">{detailsStudent?.id}</p>
                  </div>
                  <Badge variant="outline" className="border-red-200 text-red-700 bg-red-50 text-base px-3 py-1">
                    {detailsStudent?.avgScore}%
                  </Badge>
                </div>
              </div>

              {/* Subject Scores */}
              {detailsData && (
                <div className="space-y-3">
                  <h5 className="font-semibold text-sm text-slate-700 uppercase tracking-wider">Subject Scores</h5>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: "Bengali", key: "bengali", color: "bg-emerald-500" },
                      { label: "English", key: "english", color: "bg-blue-500" },
                      { label: "Math", key: "math", color: "bg-purple-500" },
                      { label: "Science", key: "science", color: "bg-amber-500" },
                    ].map(({ label, key, color }) => {
                      const raw = detailsData[key];
                      const score = typeof raw === "number" ? (raw <= 10 ? raw * 10 : raw) : null;
                      return (
                        <div key={key} className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-sm font-medium text-slate-700">{label}</span>
                            <span className="text-sm font-bold">{score !== null ? `${score.toFixed(0)}%` : "—"}</span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${color}`} style={{ width: `${score ?? 0}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Other metrics */}
                  <h5 className="font-semibold text-sm text-slate-700 uppercase tracking-wider mt-4">Other Metrics</h5>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: "Attendance", val: detailsData.attendancePct, suffix: "%" },
                      { label: "Study Hrs/Wk", val: detailsData.studyHoursPerWeek, suffix: "h" },
                      { label: "Assignment", val: detailsData.assignmentScore, suffix: "/10" },
                    ].map(({ label, val, suffix }) => (
                      <div key={label} className="text-center p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <p className="text-lg font-bold text-slate-900">{val != null ? `${val}${suffix}` : "—"}</p>
                        <p className="text-xs text-slate-500">{label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Struggling subjects */}
              <div>
                <h5 className="font-semibold text-sm text-slate-700 uppercase tracking-wider mb-2">Struggling Areas</h5>
                <div className="flex gap-2 flex-wrap">
                  {detailsStudent?.subjects.map((s) => (
                    <Badge key={s} className="bg-red-100 text-red-700 border-red-200">{s}</Badge>
                  ))}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
            <Button className="gap-2" onClick={() => { setDetailsStudent(null); if (detailsStudent) openMeeting(detailsStudent); }}>
              <Calendar className="w-4 h-4" />
              Schedule Meeting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ════════════════ SCHEDULE MEETING DIALOG ════════════════ */}
      <Dialog open={!!meetingStudent} onOpenChange={(open) => !open && setMeetingStudent(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Calendar className="w-5 h-5 text-emerald-600" />
              Schedule Meeting
            </DialogTitle>
            <DialogDescription>
              Arrange a meeting with {meetingStudent?.name} ({meetingStudent?.id})
            </DialogDescription>
          </DialogHeader>

          {meetingSuccess ? (
            <div className="text-center py-8 space-y-3">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
                <CheckCircle className="w-8 h-8 text-emerald-600" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Meeting Scheduled!</h3>
              <p className="text-sm text-slate-500">
                A confirmation email has been sent to your inbox.
              </p>
              <p className="text-sm text-slate-600">
                <strong>{meetingDate}</strong> at <strong>{meetingTime}</strong>
              </p>
              <DialogClose asChild>
                <Button className="mt-4">Done</Button>
              </DialogClose>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); submitMeeting(); }} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    <Calendar className="w-3.5 h-3.5 inline mr-1" />
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={meetingDate}
                    onChange={(e) => setMeetingDate(e.target.value)}
                    min={new Date().toISOString().split("T")[0]}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    <Clock className="w-3.5 h-3.5 inline mr-1" />
                    Time
                  </label>
                  <input
                    type="time"
                    required
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Agenda</label>
                <input
                  type="text"
                  value={meetingAgenda}
                  onChange={(e) => setMeetingAgenda(e.target.value)}
                  placeholder="e.g., Discuss improvement strategies for Bengali"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm bg-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Notes (optional)</label>
                <textarea
                  value={meetingNotes}
                  onChange={(e) => setMeetingNotes(e.target.value)}
                  placeholder="Additional notes for the meeting…"
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm bg-white resize-none"
                />
              </div>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">Cancel</Button>
                </DialogClose>
                <Button type="submit" disabled={meetingSaving} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
                  {meetingSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  {meetingSaving ? "Scheduling…" : "Confirm Meeting"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ════════════════ SEND MESSAGE DIALOG ════════════════ */}
      <Dialog open={!!messageStudent} onOpenChange={(open) => !open && setMessageStudent(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Mail className="w-5 h-5 text-violet-600" />
              Send Message
            </DialogTitle>
            <DialogDescription>
              Send a message to {messageStudent?.name} ({messageStudent?.id})
            </DialogDescription>
          </DialogHeader>

          {msgSuccess ? (
            <div className="text-center py-8 space-y-3">
              <div className="w-16 h-16 rounded-full bg-violet-100 flex items-center justify-center mx-auto">
                <Send className="w-8 h-8 text-violet-600" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Message Sent!</h3>
              <p className="text-sm text-slate-500">
                If the student has a registered email, they'll receive a notification.
              </p>
              <DialogClose asChild>
                <Button className="mt-4">Done</Button>
              </DialogClose>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); submitMessage(); }} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  placeholder="e.g., Performance Review — Action Needed"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-violet-500 focus:border-violet-500 outline-none text-sm bg-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  required
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Write your message to the student…"
                  rows={5}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-violet-500 focus:border-violet-500 outline-none text-sm bg-white resize-none"
                />
              </div>

              {/* Quick templates */}
              <div>
                <p className="text-xs text-slate-500 mb-2">Quick templates:</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "Improvement Plan", text: "Hi {name}, I've noticed your performance needs attention. I'd like to create a personalized improvement plan for you. Please meet me during office hours to discuss the next steps." },
                    { label: "Encouragement", text: "Hi {name}, I want you to know that with consistent effort, you can significantly improve your scores. Focus on {subjects} and don't hesitate to ask for help. I believe in you!" },
                    { label: "Parent Meeting", text: "Hi {name}, I would like to schedule a meeting with your parents/guardians to discuss your academic progress and how we can support you better. Please share this with them." },
                  ].map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      className="text-xs px-2.5 py-1 rounded-full border border-violet-200 text-violet-700 bg-violet-50 hover:bg-violet-100 transition-colors"
                      onClick={() => {
                        const filled = tpl.text
                          .replace("{name}", messageStudent?.name ?? "Student")
                          .replace("{subjects}", messageStudent?.subjects.join(", ") ?? "key subjects");
                        setMsgBody(filled);
                        if (!msgSubject) setMsgSubject(tpl.label);
                      }}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">Cancel</Button>
                </DialogClose>
                <Button type="submit" disabled={msgSending} className="gap-2 bg-violet-600 hover:bg-violet-700">
                  {msgSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {msgSending ? "Sending…" : "Send Message"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
