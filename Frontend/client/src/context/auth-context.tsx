'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, loginApi, quickLoginApi, registerCustomerApi, getMeApi } from '@/services/api';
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
      const savedToken = localStorage.getItem('auth_token');
      const savedUserStr = localStorage.getItem('auth_user');

      if (savedToken && savedUserStr) {
        setToken(savedToken);
        setUser(JSON.parse(savedUserStr));

        // Chỉ đồng bộ profile từ Backend khi không ở Demo Mode
        if (!IS_DEMO_MODE) {
          getMeApi()
            .then((res) => {
              if (res && res.profile) {
                setUser(res.profile);
                localStorage.setItem('auth_user', JSON.stringify(res.profile));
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

  const login = useCallback(async (identifier: string, password: string) => {
    setIsLoading(true);
    try {
      const res = await loginApi(identifier, password);
      setToken(res.access_token);
      setUser(res.user);
      localStorage.setItem('auth_token', res.access_token);
      localStorage.setItem('auth_user', JSON.stringify(res.user));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const quickLogin = useCallback(async (roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN') => {
    setIsLoading(true);
    try {
      const res = await quickLoginApi(roleKey);
      setToken(res.access_token);
      setUser(res.user);
      localStorage.setItem('auth_token', res.access_token);
      localStorage.setItem('auth_user', JSON.stringify(res.user));
    } finally {
      setIsLoading(false);
    }
  }, []);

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
      setToken(res.access_token);
      setUser(res.user);
      localStorage.setItem('auth_token', res.access_token);
      localStorage.setItem('auth_user', JSON.stringify(res.user));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const updateUser = useCallback((partial: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem('auth_user', JSON.stringify(next));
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
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_user');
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
