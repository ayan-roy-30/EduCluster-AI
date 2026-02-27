import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';

export type UserRole = 'teacher' | 'student';

export type AuthUser = {
  name: string;
  email: string;
  role: UserRole;
  teacherId?: string;
  studentId?: string;
  instituteName?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (token: string, user: AuthUser, refreshToken?: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const TOKEN_KEY = 'educluster_token';
const USER_KEY = 'educluster_user';
const REFRESH_TOKEN_KEY = 'educluster_refresh_token';

function parseJwt(token: string): { exp?: number } | null {
  try {
    const base64 = token.split('.')[1];
    return JSON.parse(atob(base64));
  } catch {
    return null;
  }
}

function isTokenExpired(token: string): boolean {
  const payload = parseJwt(token);
  if (!payload?.exp) return true;
  // Consider expired if less than 60 seconds remaining
  return payload.exp * 1000 < Date.now() + 60 * 1000;
}

async function refreshAccessToken(refreshToken: string): Promise<{ token: string; refreshToken: string } | null> {
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Schedule token refresh before expiry
  const scheduleRefresh = useCallback((accessToken: string, currentRefreshToken: string) => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);

    const payload = parseJwt(accessToken);
    if (!payload?.exp) return;

    // Refresh 2 minutes before expiry
    const msUntilRefresh = Math.max(0, payload.exp * 1000 - Date.now() - 2 * 60 * 1000);

    refreshTimerRef.current = setTimeout(async () => {
      const result = await refreshAccessToken(currentRefreshToken);
      if (result) {
        setToken(result.token);
        localStorage.setItem(TOKEN_KEY, result.token);
        localStorage.setItem(REFRESH_TOKEN_KEY, result.refreshToken);
        scheduleRefresh(result.token, result.refreshToken);
      } else {
        // Refresh failed — logout
        setToken(null);
        setUser(null);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem(REFRESH_TOKEN_KEY);
      }
    }, msUntilRefresh);
  }, []);

  // Restore session from localStorage on mount
  useEffect(() => {
    (async () => {
      try {
        const savedToken = localStorage.getItem(TOKEN_KEY);
        const savedUser = localStorage.getItem(USER_KEY);
        const savedRefreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);

        if (savedToken && savedUser) {
          const parsed = JSON.parse(savedUser) as AuthUser;

          if (isTokenExpired(savedToken)) {
            // Try to refresh
            if (savedRefreshToken) {
              const result = await refreshAccessToken(savedRefreshToken);
              if (result) {
                setToken(result.token);
                setUser(parsed);
                localStorage.setItem(TOKEN_KEY, result.token);
                localStorage.setItem(REFRESH_TOKEN_KEY, result.refreshToken);
                scheduleRefresh(result.token, result.refreshToken);
              } else {
                // Refresh failed — clear everything
                localStorage.removeItem(TOKEN_KEY);
                localStorage.removeItem(USER_KEY);
                localStorage.removeItem(REFRESH_TOKEN_KEY);
              }
            } else {
              localStorage.removeItem(TOKEN_KEY);
              localStorage.removeItem(USER_KEY);
            }
          } else {
            setToken(savedToken);
            setUser(parsed);
            if (savedRefreshToken) {
              scheduleRefresh(savedToken, savedRefreshToken);
            }
          }
        }
      } catch {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem(REFRESH_TOKEN_KEY);
      } finally {
        setLoading(false);
      }
    })();

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [scheduleRefresh]);

  const login = useCallback((newToken: string, newUser: AuthUser, newRefreshToken?: string) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem(TOKEN_KEY, newToken);
    localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    if (newRefreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, newRefreshToken);
      scheduleRefresh(newToken, newRefreshToken);
    }
  }, [scheduleRefresh]);

  const logout = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    const savedRefreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
    const savedToken = localStorage.getItem(TOKEN_KEY);

    // Notify server (fire-and-forget)
    if (savedToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${savedToken}`,
        },
        body: JSON.stringify({ refreshToken: savedRefreshToken }),
      }).catch(() => {});
    }

    setToken(null);
    setUser(null);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        logout,
        isAuthenticated: !!user && !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
