"use client";

import type { User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/types/database";
import { AuthDialog } from "@/components/AuthDialog";
import { useToast } from "@/components/ToastProvider";

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  openAuthDialog: (nextPath?: string) => void;
  closeAuthDialog: () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  loading: true,
  openAuthDialog: () => {},
  closeAuthDialog: () => {},
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [nextPath, setNextPath] = useState("/");
  const { showToast } = useToast();
  const initializedRef = useRef(false);
  const prevUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    async function loadProfile(currentUser: User | null) {
      if (!currentUser) {
        if (active) setProfile(null);
        return;
      }

      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", currentUser.id)
        .maybeSingle();

      if (active) {
        setProfile((data as Profile | null) ?? null);
      }
    }

    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!active) return;
        const currentUser = data.user ?? null;
        prevUserIdRef.current = currentUser?.id ?? null;
        initializedRef.current = true;
        setUser(currentUser);
        await loadProfile(currentUser);
        if (active) setLoading(false);
      })
      .catch(() => {
        initializedRef.current = true;
        if (active) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      const prevId = prevUserIdRef.current;
      prevUserIdRef.current = nextUser?.id ?? null;

      setUser(nextUser);
      void loadProfile(nextUser);

      if (!initializedRef.current) return;
      if (event === "SIGNED_IN" && nextUser && nextUser.id !== prevId) {
        const label =
          (nextUser.user_metadata?.full_name as string | undefined) ||
          (nextUser.user_metadata?.name as string | undefined) ||
          nextUser.email ||
          "your account";
        showToast(`Signed in as ${label}.`, "success");
      } else if (event === "USER_UPDATED" && nextUser) {
        showToast("Account updated.", "success");
      } else if (event === "PASSWORD_RECOVERY") {
        showToast("Password recovery link verified.", "info");
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [showToast]);

  function openAuthDialog(customNext?: string) {
    if (customNext) {
      setNextPath(customNext);
    } else if (typeof window !== "undefined") {
      setNextPath(window.location.pathname + window.location.search);
    } else {
      setNextPath("/");
    }
    setAuthOpen(true);
  }

  function closeAuthDialog() {
    setAuthOpen(false);
  }

  async function refreshProfile() {
    const supabase = createClient();
    const { data: userData } = await supabase.auth.getUser();
    const currentUser = userData.user ?? null;
    setUser(currentUser);
    if (!currentUser) {
      setProfile(null);
      return;
    }
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", currentUser.id)
      .maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }

  async function signOut() {
    const supabase = createClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      showToast("Could not sign out. Please try again.", "error");
      return;
    }
    prevUserIdRef.current = null;
    setUser(null);
    setProfile(null);
    showToast("Signed out successfully.", "info");
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        openAuthDialog,
        closeAuthDialog,
        refreshProfile,
        signOut,
      }}
    >
      {children}
      <AuthDialog
        open={authOpen}
        nextPath={nextPath}
        onClose={closeAuthDialog}
      />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
