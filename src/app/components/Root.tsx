import { Outlet } from "react-router";
import { AuthProvider } from "../context/AuthContext";
import { ThemeProvider } from "../context/ThemeContext";
import { ParticleBackground } from "./ParticleBackground";
import { Toaster } from "sonner";

export function Root() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-purple-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 relative transition-colors duration-300">
          <ParticleBackground />
          <div className="relative" style={{ zIndex: 1 }}>
            <Outlet />
          </div>
          <Toaster richColors position="top-right" />
        </div>
      </AuthProvider>
    </ThemeProvider>
  );
}
