import { Link, useNavigate } from "react-router";
import { ArrowLeft, Brain, TrendingUp, Target, Award, BookOpen, Sparkles, LogOut, AlertTriangle, Loader2, RefreshCw, Clock, CheckCircle, Calendar, MessageSquare, Moon, Sun, Download, Zap, ChevronRight, FileSpreadsheet } from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Badge } from "./ui/badge";
import { Progress } from "./ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Legend } from "recharts";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { toast } from "sonner";

export function StudentDashboard() {
  const { user, token, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // Real-time state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [studyPlan, setStudyPlan] = useState<any[]>([]);
  const [history, setHistory] = useState<{ meetings: any[]; messages: any[] }>({ meetings: [], messages: [] });
  const [prediction, setPrediction] = useState<any>(null);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);

  const headers = { Authorization: `Bearer ${token}` };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileRes, feedbackRes, historyRes] = await Promise.all([
        fetch("/api/student/profile", { headers }),
        fetch("/api/student/feedback", { headers }),
        fetch("/api/student/history", { headers }),
      ]);

      if (!profileRes.ok) throw new Error("Failed to load profile");

      const profileData = await profileRes.json();
      const feedbackData = await feedbackRes.json();
      const historyData = await historyRes.json();

      setProfile(profileData);
      setFeedback(feedbackData.feedback || []);
      setStudyPlan(feedbackData.studyPlan || []);
      setHistory(historyData);

      // Fetch prediction (non-blocking)
      fetchPrediction();
    } catch (err: any) {
      setError(err.message || "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [token]);

  async function fetchPrediction() {
    setPredictionLoading(true);
    try {
      const res = await fetch("/api/student/prediction", { headers });
      if (res.ok) {
        const data = await res.json();
        setPrediction(data);
      }
    } catch { /* ignore – prediction is optional */ }
    setPredictionLoading(false);
  }

  async function downloadReportCard() {
    setDownloadingReport(true);
    try {
      const res = await fetch("/api/student/report-card", { headers });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Download failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `report_card_${user?.studentId || "student"}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report card downloaded!");
    } catch (e: any) {
      toast.error(e.message || "Download failed");
    } finally {
      setDownloadingReport(false);
    }
  }

  useEffect(() => { fetchAll(); }, [fetchAll]);

  function handleLogout() {
    logout();
    toast.success("Logged out successfully");
    navigate("/");
  }

  const clusterColorMap: Record<string, string> = {
    "High Performers": "from-green-500 to-emerald-600",
    "Steady Learners": "from-blue-500 to-indigo-600",
    "Developing Skills": "from-amber-500 to-orange-600",
    "Needs Support": "from-red-500 to-rose-600",
  };

  const iconMap: Record<string, typeof TrendingUp> = {
    award: Award,
    "trending-up": TrendingUp,
    target: Target,
    alert: AlertTriangle,
    book: BookOpen,
  };

  const student = profile?.student;
  const found = profile?.found;
  const subjectScores = profile?.subjectScores || [];
  const radarData = profile?.radarData || [];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="w-12 h-12 text-purple-600 animate-spin mx-auto" />
          <p className="text-slate-600 text-lg">Loading your dashboard...</p>
        </div>
      </div>
    );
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
                <h1 className="text-2xl font-semibold dark:text-white">Student Dashboard</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {student ? `${student.name} • ${student.studentId}` : user?.name || "Student"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {found && student?.cluster && (
                <Badge className={`bg-gradient-to-r ${clusterColorMap[student.cluster] || "from-slate-500 to-slate-600"} text-white border-0 px-4 py-2 text-sm`}>
                  {student.cluster}
                </Badge>
              )}
              <Button variant="ghost" size="icon" onClick={toggleTheme} title="Toggle dark mode">
                {resolvedTheme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </Button>
              <Button variant="outline" size="sm" className="gap-1 border-green-200 text-green-700 hover:bg-green-50" onClick={downloadReportCard} disabled={downloadingReport}>
                {downloadingReport ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                Report Card
              </Button>
              <Button variant="ghost" size="sm" className="gap-1" onClick={fetchAll}>
                <RefreshCw className="w-4 h-4" />
                Refresh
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
        {/* Error Banner */}
        {error && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <p className="text-red-700 dark:text-red-300">{error}</p>
            <Button size="sm" variant="outline" className="ml-auto" onClick={fetchAll}>Retry</Button>
          </div>
        )}

        {/* Not Found State */}
        {!found && !error && (
          <Card className="p-8 bg-gradient-to-br from-amber-50 to-orange-50 border-amber-200 mb-8">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-amber-900 mb-1">Data Not Available Yet</h3>
                <p className="text-amber-700">
                  {profile?.message || "Your performance data hasn't been uploaded by your teacher yet. Once your teacher uploads the class data, your personalized analytics will appear here."}
                </p>
                <div className="mt-4 flex gap-2">
                  <Badge variant="outline" className="border-amber-300 text-amber-700">
                    Student ID: {student?.studentId || user?.studentId || "N/A"}
                  </Badge>
                  <Badge variant="outline" className="border-amber-300 text-amber-700">
                    {student?.instituteName || user?.instituteName || ""}
                  </Badge>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Overview Cards */}
        {found && (
          <>
            <div className="grid md:grid-cols-4 gap-4 mb-8">
              <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10 hover:shadow-lg transition-shadow">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Overall Score</span>
                  <TrendingUp className="w-4 h-4 text-green-600" />
                </div>
                <div className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
                  {student.overallScore}%
                </div>
                <Progress value={student.overallScore} className="mt-2 h-2" />
              </Card>

              <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10 hover:shadow-lg transition-shadow">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Class Rank</span>
                  <Award className="w-4 h-4 text-yellow-600" />
                </div>
                <div className="text-3xl font-bold dark:text-white">
                  #{student.rank}
                  <span className="text-sm font-normal text-slate-500 dark:text-slate-400 ml-1">/ {student.totalStudents}</span>
                </div>
              </Card>

              <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10 hover:shadow-lg transition-shadow">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Attendance</span>
                  <BookOpen className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-3xl font-bold">
                  {student.attendancePct != null ? `${student.attendancePct}%` : "—"}
                </div>
                {student.attendancePct != null && (
                  <Progress value={student.attendancePct} className="mt-2 h-2" />
                )}
              </Card>

              <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10 hover:shadow-lg transition-shadow">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-600 dark:text-slate-400">Study Hours/Week</span>
                  <Sparkles className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-3xl font-bold">
                  {student.studyHoursPerWeek != null ? `${student.studyHoursPerWeek}h` : "—"}
                </div>
              </Card>
            </div>

            {/* Main Content */}
            <Tabs defaultValue="performance" className="space-y-6">
              <TabsList className="bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border border-white/20 dark:border-white/10">
                <TabsTrigger value="performance">Performance Analytics</TabsTrigger>
                <TabsTrigger value="prediction">AI Prediction</TabsTrigger>
                <TabsTrigger value="feedback">AI Tutor Feedback</TabsTrigger>
                <TabsTrigger value="recommendations">Study Plan</TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>

              {/* Performance Tab */}
              <TabsContent value="performance" className="space-y-6">
                <div className="grid lg:grid-cols-2 gap-6">
                  {/* Subject Comparison */}
                  <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10">
                    <h3 className="text-lg font-semibold mb-4 dark:text-white">Subject Performance vs Class Average</h3>
                    {subjectScores.length > 0 ? (
                      <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={subjectScores}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="subject" stroke="#64748b" />
                          <YAxis stroke="#64748b" domain={[0, 100]} />
                          <Tooltip
                            contentStyle={{ background: 'rgba(255, 255, 255, 0.95)', border: '1px solid #e2e8f0', borderRadius: '12px' }}
                          />
                          <Legend />
                          <Bar dataKey="score" fill="#8b5cf6" name="Your Score" radius={[8, 8, 0, 0]} />
                          <Bar dataKey="average" fill="#cbd5e1" name="Class Average" radius={[8, 8, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-[300px] flex items-center justify-center text-sm text-slate-500">
                        No subject data available.
                      </div>
                    )}
                  </Card>

                  {/* Radar Chart */}
                  <Card className="p-6 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-white/10">
                    <h3 className="text-lg font-semibold mb-4 dark:text-white">Skills Profile</h3>
                    {radarData.length > 0 ? (
                      <ResponsiveContainer width="100%" height={300}>
                        <RadarChart data={radarData}>
                          <PolarGrid stroke="#e2e8f0" />
                          <PolarAngleAxis dataKey="subject" stroke="#64748b" />
                          <PolarRadiusAxis stroke="#64748b" domain={[0, 100]} />
                          <Radar name="Your Score" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.5} />
                          <Tooltip
                            contentStyle={{ background: 'rgba(255, 255, 255, 0.95)', border: '1px solid #e2e8f0', borderRadius: '12px' }}
                          />
                        </RadarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-[300px] flex items-center justify-center text-sm text-slate-500">
                        No skills data available.
                      </div>
                    )}
                  </Card>
                </div>

                {/* Subject Score Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {subjectScores.map((s: any) => {
                    const diff = s.score - s.average;
                    const color = s.score >= 80 ? "text-green-600" : s.score >= 65 ? "text-blue-600" : s.score >= 50 ? "text-amber-600" : "text-red-600";
                    const bg = s.score >= 80 ? "from-green-50 to-emerald-50" : s.score >= 65 ? "from-blue-50 to-indigo-50" : s.score >= 50 ? "from-amber-50 to-orange-50" : "from-red-50 to-rose-50";
                    return (
                      <Card key={s.subject} className={`p-5 bg-gradient-to-br ${bg} border-white/20`}>
                        <h4 className="text-sm font-medium text-slate-600 mb-1">{s.subject}</h4>
                        <div className={`text-2xl font-bold ${color}`}>{s.score}%</div>
                        <div className="flex items-center gap-1 mt-1">
                          <span className={`text-xs ${diff >= 0 ? "text-green-600" : "text-red-600"}`}>
                            {diff >= 0 ? "▲" : "▼"} {Math.abs(diff)}% vs avg
                          </span>
                        </div>
                        <Progress value={s.score} className="mt-2 h-1.5" />
                      </Card>
                    );
                  })}
                </div>
              </TabsContent>

              {/* AI Prediction Tab */}
              <TabsContent value="prediction" className="space-y-6">
                <Card className="p-6 bg-gradient-to-br from-violet-50 to-fuchsia-50 border-violet-200">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-600 flex items-center justify-center flex-shrink-0">
                      <Zap className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold mb-1">AI Performance Prediction</h3>
                      <p className="text-slate-600 text-sm">
                        Our machine learning model analyzes your performance data to predict your potential score
                        and provides personalized recommendations to help you improve.
                      </p>
                    </div>
                  </div>
                </Card>

                {predictionLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="w-8 h-8 animate-spin text-violet-500" />
                    <span className="ml-3 text-slate-500">Running AI prediction model…</span>
                  </div>
                ) : prediction ? (
                  <>
                    {/* Score Cards */}
                    <div className="grid md:grid-cols-3 gap-4">
                      <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20 text-center">
                        <p className="text-sm text-slate-500 mb-2">Predicted Score</p>
                        <div className="text-4xl font-bold bg-gradient-to-r from-violet-600 to-fuchsia-600 bg-clip-text text-transparent">
                          {prediction.predictedScore}%
                        </div>
                        <Progress value={prediction.predictedScore} className="mt-3 h-2" />
                      </Card>

                      <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20 text-center">
                        <p className="text-sm text-slate-500 mb-2">Potential Improvement</p>
                        <div className="text-4xl font-bold text-emerald-600">
                          +{prediction.potentialImprovement}%
                        </div>
                        <p className="text-xs text-slate-400 mt-2">If you follow recommendations</p>
                      </Card>

                      <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20 text-center">
                        <p className="text-sm text-slate-500 mb-2">Risk Level</p>
                        <Badge
                          className={`text-lg px-4 py-2 ${
                            prediction.riskLevel === "Low" ? "bg-green-100 text-green-700 border-green-200" :
                            prediction.riskLevel === "Medium" ? "bg-amber-100 text-amber-700 border-amber-200" :
                            "bg-red-100 text-red-700 border-red-200"
                          }`}
                          variant="outline"
                        >
                          {prediction.riskLevel}
                        </Badge>
                        <p className="text-xs text-slate-400 mt-2">
                          Model confidence: {prediction.confidence}%
                        </p>
                      </Card>
                    </div>

                    {/* Recommendations */}
                    {prediction.recommendations && prediction.recommendations.length > 0 && (
                      <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                          <Target className="w-5 h-5 text-violet-600" />
                          How to Improve Your Performance
                        </h3>
                        <div className="space-y-4">
                          {prediction.recommendations.map((rec: any, i: number) => (
                            <div key={i} className="p-4 rounded-lg border border-slate-200 hover:border-violet-200 hover:bg-violet-50/30 transition-colors">
                              <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-3">
                                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                                    rec.priority === "High" ? "bg-red-100 text-red-700" :
                                    rec.priority === "Medium" ? "bg-amber-100 text-amber-700" :
                                    "bg-blue-100 text-blue-700"
                                  }`}>
                                    {i + 1}
                                  </div>
                                  <div>
                                    <h4 className="font-semibold">{rec.area}</h4>
                                    <div className="flex items-center gap-2 text-sm text-slate-500">
                                      <span>Current: {rec.currentScore}%</span>
                                      <ChevronRight className="w-3 h-3" />
                                      <span className="text-emerald-600 font-medium">Potential: {rec.potentialScore}%</span>
                                      <Badge variant="outline" className="text-xs">
                                        +{rec.improvement}%
                                      </Badge>
                                    </div>
                                  </div>
                                </div>
                                <Badge
                                  variant="outline"
                                  className={`text-xs ${
                                    rec.priority === "High" ? "border-red-200 text-red-700 bg-red-50" :
                                    rec.priority === "Medium" ? "border-amber-200 text-amber-700 bg-amber-50" :
                                    "border-blue-200 text-blue-700 bg-blue-50"
                                  }`}
                                >
                                  {rec.priority} Priority
                                </Badge>
                              </div>
                              {rec.tips && rec.tips.length > 0 && (
                                <div className="ml-11 space-y-1">
                                  {rec.tips.map((tip: string, j: number) => (
                                    <p key={j} className="text-sm text-slate-600 flex items-start gap-2">
                                      <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                                      {tip}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </Card>
                    )}

                    {prediction.modelUsed && (
                      <p className="text-xs text-slate-400 text-center">
                        Powered by {prediction.modelUsed === "gradient_boosting" ? "Gradient Boosting ML Model" : "Rule-based Engine"}
                      </p>
                    )}
                  </>
                ) : (
                  <Card className="p-8 bg-white/80 backdrop-blur-sm border-white/20 text-center">
                    <Brain className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <h4 className="font-semibold text-lg mb-1">Prediction Not Available</h4>
                    <p className="text-sm text-slate-600">Your teacher needs to upload enough student data before predictions can be generated.</p>
                    <Button size="sm" variant="outline" className="mt-4" onClick={fetchPrediction}>
                      <RefreshCw className="w-4 h-4 mr-1" /> Try Again
                    </Button>
                  </Card>
                )}
              </TabsContent>

              {/* AI Feedback Tab */}
              <TabsContent value="feedback" className="space-y-4">
                <Card className="p-6 bg-gradient-to-br from-purple-50 to-blue-50 border-purple-200">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-purple-500 to-blue-600 flex items-center justify-center flex-shrink-0">
                      <Brain className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold mb-1">AI Analysis Complete</h3>
                      <p className="text-slate-600">
                        Your learning profile has been analyzed using advanced machine learning algorithms.
                        Here are personalized insights based on your real performance data.
                      </p>
                    </div>
                  </div>
                </Card>

                {feedback.length > 0 ? (
                  <div className="grid gap-4">
                    {feedback.map((fb: any) => {
                      const IconComp = iconMap[fb.iconType] || Brain;
                      return (
                        <Card key={fb.id} className="p-6 bg-white/80 backdrop-blur-sm border-white/20 hover:shadow-lg transition-shadow">
                          <div className="flex items-start gap-4">
                            <div className={`w-12 h-12 rounded-lg ${fb.bgColor} flex items-center justify-center flex-shrink-0`}>
                              <IconComp className={`w-6 h-6 ${fb.color}`} />
                            </div>
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <h4 className="font-semibold">{fb.subject}</h4>
                                <Badge
                                  variant="outline"
                                  className={`text-xs ${
                                    fb.type === "Strength" ? "border-green-200 text-green-700 bg-green-50" :
                                    fb.type === "Improvement" ? "border-blue-200 text-blue-700 bg-blue-50" :
                                    fb.type === "Focus Area" ? "border-orange-200 text-orange-700 bg-orange-50" :
                                    "border-red-200 text-red-700 bg-red-50"
                                  }`}
                                >
                                  {fb.type}
                                </Badge>
                              </div>
                              <p className="text-slate-600 leading-relaxed">{fb.message}</p>
                            </div>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <Card className="p-6 bg-white/80 backdrop-blur-sm border-white/20">
                    <p className="text-sm text-slate-600">No AI feedback available yet. Data will appear once your teacher uploads class results.</p>
                  </Card>
                )}
              </TabsContent>

              {/* Recommendations Tab */}
              <TabsContent value="recommendations" className="space-y-4">
                <Card className="p-6 bg-gradient-to-br from-blue-50 to-purple-50 border-blue-200">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
                      <Target className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold mb-1">Personalized Study Plan</h3>
                      <p className="text-slate-600">
                        Based on your cluster group ({student.cluster}) and real performance data, here are tailored recommendations to boost your learning.
                      </p>
                    </div>
                  </div>
                </Card>

                {studyPlan.length > 0 ? (
                  <div className="grid gap-4">
                    {studyPlan.map((rec: any, index: number) => (
                      <Card key={index} className="p-6 bg-white/80 backdrop-blur-sm border-white/20 hover:shadow-lg transition-shadow">
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <h4 className="font-semibold mb-1">{rec.title}</h4>
                            <p className="text-sm text-slate-500 mb-2">{rec.description}</p>
                            <div className="flex items-center gap-3 text-sm text-slate-600">
                              <span className="flex items-center gap-1">
                                <BookOpen className="w-4 h-4" />
                                {rec.subject}
                              </span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-4 h-4" />
                                {rec.estimatedTime}
                              </span>
                            </div>
                          </div>
                          <Badge 
                            variant="outline"
                            className={
                              rec.priority === "High" ? "border-red-200 text-red-700 bg-red-50" :
                              rec.priority === "Medium" ? "border-orange-200 text-orange-700 bg-orange-50" :
                              "border-blue-200 text-blue-700 bg-blue-50"
                            }
                          >
                            {rec.priority} Priority
                          </Badge>
                        </div>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <Card className="p-8 bg-white/80 backdrop-blur-sm border-white/20 text-center">
                    <CheckCircle className="w-12 h-12 text-green-500 mx-auto mb-3" />
                    <h4 className="font-semibold text-lg mb-1">Great Job!</h4>
                    <p className="text-sm text-slate-600">You're performing well across all subjects. Keep up the excellent work!</p>
                  </Card>
                )}
              </TabsContent>

              {/* Activity Tab */}
              <TabsContent value="activity" className="space-y-4">
                <Card className="p-6 bg-gradient-to-br from-indigo-50 to-purple-50 border-indigo-200">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center flex-shrink-0">
                      <MessageSquare className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold mb-1">Recent Activity</h3>
                      <p className="text-slate-600">Scheduled meetings and messages from your teacher.</p>
                    </div>
                  </div>
                </Card>

                {/* Meetings */}
                <h4 className="font-semibold text-slate-700 flex items-center gap-2">
                  <Calendar className="w-4 h-4" /> Upcoming Meetings
                </h4>
                {history.meetings.length > 0 ? (
                  <div className="grid gap-3">
                    {history.meetings.map((m: any, i: number) => (
                      <Card key={i} className="p-4 bg-white/80 backdrop-blur-sm border-white/20">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium">{m.agenda || "Meeting with teacher"}</p>
                            <p className="text-sm text-slate-500">
                              {m.date} at {m.time} • Teacher: {m.teacherName}
                            </p>
                            {m.notes && <p className="text-sm text-slate-600 mt-1">{m.notes}</p>}
                          </div>
                          <Badge variant="outline" className="border-blue-200 text-blue-700 bg-blue-50">Scheduled</Badge>
                        </div>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <Card className="p-4 bg-white/80 border-white/20">
                    <p className="text-sm text-slate-500">No scheduled meetings.</p>
                  </Card>
                )}

                {/* Messages */}
                <h4 className="font-semibold text-slate-700 flex items-center gap-2 mt-4">
                  <MessageSquare className="w-4 h-4" /> Messages from Teacher
                </h4>
                {history.messages.length > 0 ? (
                  <div className="grid gap-3">
                    {history.messages.map((msg: any, i: number) => (
                      <Card key={i} className="p-4 bg-white/80 backdrop-blur-sm border-white/20">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <p className="font-medium">{msg.subject || "Message"}</p>
                            <span className="text-xs text-slate-400">
                              {msg.createdAt ? new Date(msg.createdAt).toLocaleDateString() : ""}
                            </span>
                          </div>
                          <p className="text-sm text-slate-600">{msg.body}</p>
                          <p className="text-xs text-slate-400 mt-1">From: {msg.teacherName}</p>
                        </div>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <Card className="p-4 bg-white/80 border-white/20">
                    <p className="text-sm text-slate-500">No messages from your teacher.</p>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </div>
  );
}
