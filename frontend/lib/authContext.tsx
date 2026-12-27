'use client';

import React, { createContext, useState, useEffect, ReactNode } from 'react';
import * as api from './api';
import { clearScreenState } from './screenState';

export interface User {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  email?: string;
  role: 'ADMIN' | 'INQUILINO';
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (phone: string, password: string) => Promise<void>;
  acceptInvite: (inviteToken: string, payload: api.AdminInviteAcceptInput | api.TenantInviteAcceptInput) => Promise<void>;
  /** Entra con la sesión que devuelve el backend tras cambiar o restablecer la contraseña. */
  startSession: (session: api.AuthResult) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Load from localStorage on mount
  useEffect(() => {
    const savedToken = localStorage.getItem('accessToken');
    const savedUser = localStorage.getItem('user');

    if (savedToken && savedUser) {
      setToken(savedToken);
      setUser(JSON.parse(savedUser));
    }
    setIsLoading(false);
  }, []);

  // A request came back 401 with an expired/invalid token (apiCall already
  // cleared localStorage) — drop the in-memory session so ProtectedRoute
  // redirects to /login.
  useEffect(() => {
    const handleExpired = () => {
      clearScreenState();
      setToken(null);
      setUser(null);
    };
    window.addEventListener('auth:expired', handleExpired);
    return () => window.removeEventListener('auth:expired', handleExpired);
  }, []);

  const startSession = ({ accessToken, user: nextUser }: api.AuthResult) => {
    clearScreenState();
    localStorage.setItem('accessToken', accessToken);
    localStorage.setItem('user', JSON.stringify(nextUser));
    setToken(accessToken);
    setUser(nextUser);
  };

  const login = async (phone: string, password: string) => startSession(await api.login(phone, password));

  const acceptInvite = async (inviteToken: string, payload: api.AdminInviteAcceptInput | api.TenantInviteAcceptInput) =>
    startSession(await api.acceptInvite(inviteToken, payload));

  const logout = () => {
    clearScreenState();
    localStorage.removeItem('accessToken');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, acceptInvite, startSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
