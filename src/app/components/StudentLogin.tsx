import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { GraduationCap, Eye, EyeOff, ArrowLeft, Users, Loader2, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { useAuth } from "../context/AuthContext";

export function StudentLogin() {
  const [isRegister, setIsRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [institutes, setInstitutes] = useState<string[]>([]);
  const [instituteDropdownOpen, setInstituteDropdownOpen] = useState(false);

  // Form fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [studentId, setStudentId] = useState("");
  const [instituteName, setInstituteName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const { login, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();

  // Redirect if already logged in
  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(user.role === "student" ? "/student" : "/teacher", { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  // Fetch institutes for dropdown
  useEffect(() => {
    if (isRegister) {
      fetch("/api/institutes")
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) setInstitutes(data);
        })
        .catch(() => {});
    }
  }, [isRegister]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (isRegister && password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters (with 1 uppercase, 1 lowercase, 1 number)");
      return;
    }

    if (isRegister && !instituteName) {
      setError("Please select or enter your school/college");
      return;
    }

    setLoading(true);

    try {
      const endpoint = isRegister ? "/api/auth/student/register" : "/api/auth/student/login";
      const body = isRegister
        ? { name, email, studentId, instituteName, password }
        : { email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();

      if (!res.ok) {
        // Show detailed validation messages if available
        if (data.details && Array.isArray(data.details)) {
          setError(data.details.map((d: any) => d.message).join(". "));
        } else {
          setError(data.error || "Something went wrong");
        }
        return;
      }

      login(data.token, data.user, data.refreshToken);
      navigate("/student");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Back link */}
        <Link
          to="/"
          className="animate-fade-slide-down inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </Link>

        <Card className="animate-scale-in delay-200 p-8 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm border-white/20 dark:border-white/10 shadow-xl">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-600 flex items-center justify-center mx-auto mb-4 animate-pulse-glow">
              <GraduationCap className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {isRegister ? "Student Registration" : "Student Login"}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              {isRegister
                ? "Create your student account"
                : "Sign in to view your performance"}
            </p>
          </div>

          {/* Error message */}
          {error && (
            <div className="mb-6 p-3 rounded-lg bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Student ID
                  </label>
                  <input
                    type="text"
                    required
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="Enter your student ID"
                    className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Institute dropdown */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    School / College
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setInstituteDropdownOpen(!instituteDropdownOpen)}
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white text-left flex items-center justify-between"
                    >
                      <span className={instituteName ? "text-slate-900" : "text-slate-400"}>
                        {instituteName || "Select your school or college"}
                      </span>
                      <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${instituteDropdownOpen ? "rotate-180" : ""}`} />
                    </button>

                    {instituteDropdownOpen && (
                      <div className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                        {institutes.length > 0 ? (
                          institutes.map((inst) => (
                            <button
                              key={inst}
                              type="button"
                              onClick={() => {
                                setInstituteName(inst);
                                setInstituteDropdownOpen(false);
                              }}
                              className={`w-full text-left px-4 py-2.5 hover:bg-emerald-50 transition-colors text-sm ${
                                instituteName === inst ? "bg-emerald-50 text-emerald-700 font-medium" : "text-slate-700"
                              }`}
                            >
                              {inst}
                            </button>
                          ))
                        ) : (
                          <div className="px-4 py-3 text-sm text-slate-400">
                            No institutes registered yet. Type below to add yours.
                          </div>
                        )}
                        <div className="border-t border-slate-100 p-2">
                          <input
                            type="text"
                            value={instituteName}
                            onChange={(e) => setInstituteName(e.target.value)}
                            placeholder="Or type your institute name..."
                            className="w-full px-3 py-2 rounded border border-slate-200 text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isRegister && (
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm your password"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full h-12 text-base bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {isRegister ? "Create Account" : "Sign In"}
            </Button>

            {!isRegister && (
              <div className="text-center">
                <Link to="/forgot-password" className="text-sm text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300">
                  Forgot your password?
                </Link>
              </div>
            )}
          </form>

          {/* Toggle login/register */}
          <div className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
            {isRegister ? (
              <>
                Already have an account?{" "}
                <button
                  onClick={() => { setIsRegister(false); setError(""); }}
                  className="text-emerald-600 hover:text-emerald-700 font-medium"
                >
                  Sign In
                </button>
              </>
            ) : (
              <>
                Don&apos;t have an account?{" "}
                <button
                  onClick={() => { setIsRegister(true); setError(""); }}
                  className="text-emerald-600 hover:text-emerald-700 font-medium"
                >
                  Register
                </button>
              </>
            )}
          </div>

          {/* Link to teacher login */}
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 text-center">
            <Link
              to="/login/teacher"
              className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-blue-600 transition-colors"
            >
              <Users className="w-4 h-4" />
              Are you a teacher? Login here
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
