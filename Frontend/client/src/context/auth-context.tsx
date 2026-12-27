'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { AuthResponse, User, loginApi, quickLoginApi, registerCustomerApi, getMeApi } from '@/services/api';
import { USER_KEY, clearAuthSession, getAuthToken, saveAuthTokens } from '@/services/api-client';
import { IS_DEMO_MODE } from '@/services/demo-store';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  quickLogin: (roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN') => Promise<void>;
  register: (data: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
    otpCode: string;
    idNumber?: string;
    licenseClass?: string;
    licenseNumber?: string;
    address?: string;
  }) => Promise<void>;
  updateUser: (partial: Partial<User>) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Khởi tạo trạng thái đăng nhập từ localStorage
  useEffect(() => {
    try {
      const savedToken = getAuthToken();
      const savedUserStr = localStorage.getItem(USER_KEY);

      if (savedToken && savedUserStr) {
        setToken(savedToken);
        setUser(JSON.parse(savedUserStr));

        // Chỉ đồng bộ profile từ Backend khi không ở Demo Mode
        if (!IS_DEMO_MODE) {
          getMeApi()
            .then((res) => {
              if (res && res.profile) {
                setUser(res.profile);
                localStorage.setItem(USER_KEY, JSON.stringify(res.profile));
              }
            })
            .catch(() => {
              // Không ngắt phiên nếu backend chưa phản hồi, giữ token/user local
            });
        }
      }
    } catch (e) {
      console.warn('Lỗi đọc auth storage:', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const startSession = useCallback((res: AuthResponse) => {
    setToken(res.access_token);
    setUser(res.user);
    saveAuthTokens(res.access_token, res.refresh_token);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    setIsLoading(true);
    try {
      const res = await loginApi(identifier, password);
      startSession(res);
    } finally {
      setIsLoading(false);
    }
  }, [startSession]);

  const quickLogin = useCallback(async (roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN') => {
    setIsLoading(true);
    try {
      const res = await quickLoginApi(roleKey);
      startSession(res);
    } finally {
      setIsLoading(false);
    }
  }, [startSession]);

  const register = useCallback(async (data: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
    otpCode: string;
    idNumber?: string;
    licenseClass?: string;
    licenseNumber?: string;
    address?: string;
  }) => {
    setIsLoading(true);
    try {
      const res = await registerCustomerApi(data);
      startSession(res);
    } finally {
      setIsLoading(false);
    }
  }, [startSession]);

  const updateUser = useCallback((partial: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage quota errors */
      }
      return next;
    });
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      clearAuthSession();
    } catch (e) {
      console.warn('Lỗi khi đăng xuất:', e);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user && !!token,
        isLoading,
        login,
        quickLogin,
        register,
        updateUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
