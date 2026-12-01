'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type Profile = {
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  birthday: string | null;
};

type UserContextType = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signUp: (email: string, password: string, firstName: string, lastName: string) => Promise<{ error: string | null; info?: string }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  updateProfile: (data: Partial<Profile>) => Promise<{ error: string | null }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ error: string | null }>;
  deleteAccount: (password: string, confirmEmail: string) => Promise<{ error: string | null }>;
};

const UserContext = createContext<UserContextType | null>(null);

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id);
      else setProfile(null);
      setLoading(false);

      // Welcome email on first sign-in. Sent here rather than at sign-up
      // because with email confirmation enabled there's no session until the
      // address is confirmed. The route is idempotent, so the repeat SIGNED_IN
      // events from token refreshes only ever produce one email.
      if (event === 'SIGNED_IN' && session?.access_token) {
        fetch('/api/email/welcome', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
        }).catch(() => {
          // Best-effort — never block sign-in on a mail call.
        });
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchProfile = async (userId: string) => {
    const { data } = await supabase.from('profiles').select('first_name, last_name, phone, birthday').eq('id', userId).maybeSingle();
    setProfile(data ?? null);
  };

  const signUp = async (email: string, password: string, firstName: string, lastName: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message };
    if (data.user) {
      await supabase.from('profiles').upsert({ id: data.user.id, first_name: firstName, last_name: lastName }, { onConflict: 'id' });
    }
    if (!data.session) {
      // Not a failure — the account was created and needs email confirmation.
      return { error: null, info: 'Account created! Check your email to confirm your account, then sign in.' };
    }
    return { error: null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const updateProfile = async (data: Partial<Profile>) => {
    if (!user) return { error: 'Not logged in' };
    // Upsert, not update: accounts created before profiles were written at
    // sign-up have no row, and an update against nothing reports success while
    // saving nothing.
    const { error } = await supabase.from('profiles').upsert({ id: user.id, ...data }, { onConflict: 'id' });
    if (!error) setProfile(prev => ({ ...(prev ?? {}), ...data } as Profile));
    return { error: error?.message ?? null };
  };

  // The current password is proven by signing in with it again: Supabase will
  // otherwise change the password for anyone holding an open session.
  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!user?.email) return { error: 'Please sign in again to change your password.' };
    const { error: authError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (authError) {
      const wrong = /invalid login credentials/i.test(authError.message);
      return { error: wrong ? 'Your current password is not correct.' : authError.message };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return { error: error?.message ?? null };
  };

  // The server works out whose account this is from the access token alone
  // (the session is in localStorage, so it has no cookie to read), and checks
  // the password itself. On success only this browser's session is cleared:
  // the account no longer exists, so there is nothing left to sign out of.
  const deleteAccount = async (password: string, confirmEmail: string) => {
    const { data: { session: current } } = await supabase.auth.getSession();
    if (!current?.access_token) return { error: 'Please sign in again to delete your account.' };
    let res: Response;
    try {
      res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${current.access_token}` },
        body: JSON.stringify({ password, confirmEmail }),
      });
    } catch {
      return { error: 'We could not reach the shop. Check your connection and try again.' };
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return { error: (body && typeof body.error === 'string' && body.error) || 'We could not delete your account. Please try again.' };
    }
    await supabase.auth.signOut({ scope: 'local' });
    return { error: null };
  };

  return (
    <UserContext.Provider value={{ user, session, profile, loading, signUp, signIn, signOut, updateProfile, changePassword, deleteAccount }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error('useUser must be used within UserProvider');
  return ctx;
}
