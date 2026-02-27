import { Link, useNavigate } from "react-router";
import { GraduationCap, Users, Brain, TrendingUp, Sparkles, ArrowRight, LogOut, Moon, Sun } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { toast } from "sonner";

export function Home() {
  const { user, isAuthenticated, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    toast.success("Logged out successfully");
    navigate("/");
  }

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="border-b border-white/20 dark:border-white/10 bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm animate-[fadeSlideDown_0.6s_ease-out]">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center animate-[spin_20s_linear_infinite]">
              <Brain className="w-6 h-6 text-white" />
            </div>
            <span className="text-xl font-semibold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
              EduCluster AI
            </span>
          </div>
          <div className="flex gap-3 items-center">
            <Button variant="ghost" size="icon" onClick={toggleTheme} className="rounded-full" aria-label="Toggle theme">
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            {isAuthenticated && user ? (
              <>
                <span className="text-sm text-slate-600">
                  Welcome, <span className="font-medium text-slate-800">{user.name}</span>
                </span>
                <Link to={user.role === "teacher" ? "/teacher" : "/student"}>
                  <Button variant="ghost" className="gap-2">
                    Dashboard
                  </Button>
                </Link>
                <Button variant="ghost" className="gap-2 text-red-500 hover:text-red-600" onClick={handleLogout}>
                  <LogOut className="w-4 h-4" />
                  Logout
                </Button>
              </>
            ) : (
              <>
                <Link to="/login/student">
                  <Button variant="ghost" className="gap-2">
                    <GraduationCap className="w-4 h-4" />
                    Student Login
                  </Button>
                </Link>
                <Link to="/login/teacher">
                  <Button className="gap-2 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700">
                    <Users className="w-4 h-4" />
                    Teacher Login
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="container mx-auto px-4 py-20 text-center">
        <div className="animate-fade-slide-up inline-flex items-center gap-2 px-4 py-2 rounded-full bg-purple-100 text-purple-700 mb-6">
          <Sparkles className="w-4 h-4 animate-float" />
          <span className="text-sm">AI-Powered Learning Analytics</span>
        </div>
        
        <h1 className="animate-fade-slide-up delay-200 text-6xl font-bold mb-6 bg-gradient-to-r from-blue-600 via-purple-600 to-pink-600 bg-clip-text text-transparent">
          Smart Student Performance
          <br />
          Clustering & AI Feedback
        </h1>
        
        <p className="animate-fade-slide-up delay-400 text-xl text-slate-600 dark:text-slate-300 mb-12 max-w-2xl mx-auto">
          Harness the power of machine learning to analyze student performance,
          identify learning patterns, and provide personalized AI tutor recommendations.
        </p>

        <div className="animate-fade-slide-up delay-600 flex gap-4 justify-center">
          {isAuthenticated && user ? (
            <>
              <Link to={user.role === "teacher" ? "/teacher" : "/student"}>
                <Button size="lg" className="gap-2 text-lg h-14 px-8 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700">
                  Go to Your Dashboard
                  <ArrowRight className="w-5 h-5" />
                </Button>
              </Link>
              <Button size="lg" variant="outline" className="gap-2 text-lg h-14 px-8 text-red-500 border-red-200 hover:bg-red-50" onClick={handleLogout}>
                <LogOut className="w-5 h-5" />
                Logout
              </Button>
            </>
          ) : (
            <>
              <Link to="/login/student">
                <Button size="lg" className="gap-2 text-lg h-14 px-8 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700">
                  Get Started as Student
                  <ArrowRight className="w-5 h-5" />
                </Button>
              </Link>
              <Link to="/login/teacher">
                <Button size="lg" variant="outline" className="gap-2 text-lg h-14 px-8">
                  Access Teacher Dashboard
                </Button>
              </Link>
            </>
          )}
        </div>
      </section>

      {/* Features */}
      <section className="container mx-auto px-4 py-20">
        <div className="grid md:grid-cols-3 gap-6">
          <Card
            className="animate-fade-slide-up delay-300 p-8 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-slate-700/50 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer group"
            onClick={() => navigate(isAuthenticated ? (user?.role === "teacher" ? "/teacher" : "/student") : "/login/teacher")}
          >
            <div className="w-12 h-12 rounded-lg bg-blue-100 flex items-center justify-center mb-4 animate-float group-hover:scale-110 transition-transform">
              <TrendingUp className="w-6 h-6 text-blue-600" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Performance Clustering</h3>
            <p className="text-slate-600">
              Advanced ML algorithms group students by learning patterns,
              helping identify strengths and areas for improvement.
            </p>
            <div className="mt-4 flex items-center gap-1 text-blue-600 text-sm font-medium opacity-0 group-hover:opacity-100 transition-opacity">
              {isAuthenticated ? "View Analytics" : "Login to Access"} <ArrowRight className="w-4 h-4" />
            </div>
          </Card>

          <Card
            className="animate-fade-slide-up delay-500 p-8 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-slate-700/50 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer group"
            onClick={() => navigate(isAuthenticated ? (user?.role === "student" ? "/student" : "/student") : "/login/student")}
          >
            <div className="w-12 h-12 rounded-lg bg-purple-100 flex items-center justify-center mb-4 animate-float delay-200 group-hover:scale-110 transition-transform">
              <Brain className="w-6 h-6 text-purple-600" />
            </div>
            <h3 className="text-xl font-semibold mb-2">AI Tutor Feedback</h3>
            <p className="text-slate-600">
              Receive personalized, AI-generated feedback and study recommendations
              tailored to each student's unique learning profile.
            </p>
            <div className="mt-4 flex items-center gap-1 text-purple-600 text-sm font-medium opacity-0 group-hover:opacity-100 transition-opacity">
              {isAuthenticated ? "View Feedback" : "Login as Student"} <ArrowRight className="w-4 h-4" />
            </div>
          </Card>

          <Card
            className="animate-fade-slide-up delay-700 p-8 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm border-white/20 dark:border-slate-700/50 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer group"
            onClick={() => navigate(isAuthenticated && user?.role === "teacher" ? "/teacher" : "/login/teacher")}
          >
            <div className="w-12 h-12 rounded-lg bg-pink-100 flex items-center justify-center mb-4 animate-float delay-400 group-hover:scale-110 transition-transform">
              <Users className="w-6 h-6 text-pink-600" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Teacher Insights</h3>
            <p className="text-slate-600">
              Comprehensive dashboards for teachers to monitor class performance,
              identify at-risk students, and track progress over time.
            </p>
            <div className="mt-4 flex items-center gap-1 text-pink-600 text-sm font-medium opacity-0 group-hover:opacity-100 transition-opacity">
              {isAuthenticated && user?.role === "teacher" ? "Open Dashboard" : "Login as Teacher"} <ArrowRight className="w-4 h-4" />
            </div>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer className="animate-fade-in delay-800 border-t border-white/20 dark:border-white/10 bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm mt-20">
        <div className="container mx-auto px-4 py-8 text-center text-slate-600 dark:text-slate-400">
          <p>© 2026 EduCluster AI. Empowering education through intelligent analytics.</p>
        </div>
      </footer>
    </div>
  );
}
