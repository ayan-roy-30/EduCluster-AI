import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, Mail, KeyRound, Loader2, CheckCircle } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export function ForgotPassword() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get("token") || "";
  const [mode, setMode] = useState<"request" | "reset">(tokenFromUrl ? "reset" : "request");

  // Request mode state
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [error, setError] = useState("");

  // Reset mode state
  const [token, setToken] = useState(tokenFromUrl);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  async function handleRequestReset(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setRequestLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong");
        return;
      }

      setRequestSent(true);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setRequestLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setResetLoading(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong");
        return;
      }

      setResetDone(true);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setResetLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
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
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center mx-auto mb-4">
              {mode === "request" ? (
                <Mail className="w-8 h-8 text-white" />
              ) : (
                <KeyRound className="w-8 h-8 text-white" />
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {mode === "request" ? "Forgot Password" : "Reset Password"}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              {mode === "request"
                ? "Enter your email to receive a reset link"
                : "Enter your new password below"}
            </p>
          </div>

          {/* Error */}
          {error && (
            <div className="mb-6 p-3 rounded-lg bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
              {error}
            </div>
          )}

          {/* Request Reset Form */}
          {mode === "request" && !requestSent && (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Account Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole("student")}
                    className={`px-4 py-2.5 rounded-lg border text-sm font-medium transition-all ${
                      role === "student"
                        ? "border-amber-500 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300"
                        : "border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:border-slate-400"
                    }`}
                  >
                    Student
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole("teacher")}
                    className={`px-4 py-2.5 rounded-lg border text-sm font-medium transition-all ${
                      role === "teacher"
                        ? "border-amber-500 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300"
                        : "border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:border-slate-400"
                    }`}
                  >
                    Teacher
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={requestLoading}
                className="w-full h-12 text-base bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 gap-2"
              >
                {requestLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Send Reset Link
              </Button>
            </form>
          )}

          {/* Request Sent Success */}
          {mode === "request" && requestSent && (
            <div className="text-center space-y-4">
              <CheckCircle className="w-12 h-12 text-green-500 mx-auto" />
              <h3 className="text-lg font-semibold dark:text-white">Check Your Email</h3>
              <p className="text-slate-600 dark:text-slate-400 text-sm">
                If an account exists for <strong>{email}</strong>, you will receive a password reset link shortly.
              </p>
              <Button
                variant="outline"
                onClick={() => { setRequestSent(false); setEmail(""); }}
                className="mt-4"
              >
                Send another link
              </Button>
            </div>
          )}

          {/* Reset Password Form */}
          {mode === "reset" && !resetDone && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              {!tokenFromUrl && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Reset Token
                  </label>
                  <input
                    type="text"
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste your reset token"
                    className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all bg-white dark:bg-slate-800 dark:text-white"
                />
              </div>

              <Button
                type="submit"
                disabled={resetLoading}
                className="w-full h-12 text-base bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 gap-2"
              >
                {resetLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Reset Password
              </Button>
            </form>
          )}

          {/* Reset Done */}
          {mode === "reset" && resetDone && (
            <div className="text-center space-y-4">
              <CheckCircle className="w-12 h-12 text-green-500 mx-auto" />
              <h3 className="text-lg font-semibold dark:text-white">Password Updated!</h3>
              <p className="text-slate-600 dark:text-slate-400 text-sm">
                Your password has been successfully reset. You can now sign in with your new password.
              </p>
              <div className="flex gap-2 justify-center mt-4">
                <Link to="/login/student">
                  <Button variant="outline" size="sm">Student Login</Button>
                </Link>
                <Link to="/login/teacher">
                  <Button variant="outline" size="sm">Teacher Login</Button>
                </Link>
              </div>
            </div>
          )}

          {/* Mode toggle */}
          <div className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
            {mode === "request" ? (
              <>
                Have a reset token?{" "}
                <button
                  onClick={() => { setMode("reset"); setError(""); }}
                  className="text-amber-600 hover:text-amber-700 font-medium"
                >
                  Enter it here
                </button>
              </>
            ) : (
              <>
                Need a reset link?{" "}
                <button
                  onClick={() => { setMode("request"); setError(""); }}
                  className="text-amber-600 hover:text-amber-700 font-medium"
                >
                  Request one
                </button>
              </>
            )}
          </div>

          {/* Back to login */}
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 text-center">
            <Link
              to="/login/student"
              className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-emerald-600 transition-colors mr-4"
            >
              Student Login
            </Link>
            <Link
              to="/login/teacher"
              className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-blue-600 transition-colors"
            >
              Teacher Login
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
