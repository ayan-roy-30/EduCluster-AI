import { Navigate } from "react-router";
import { useAuth, type UserRole } from "../context/AuthContext";
import { Loader2 } from "lucide-react";

type Props = {
  role: UserRole;
  children: React.ReactNode;
};

export function ProtectedRoute({ role, children }: Props) {
  const { user, loading, isAuthenticated } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={`/login/${role}`} replace />;
  }

  if (user?.role !== role) {
    return <Navigate to={`/login/${role}`} replace />;
  }

  return <>{children}</>;
}
