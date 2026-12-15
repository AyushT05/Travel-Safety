import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { supabase } from "../lib/supabase";

const AuthContext = createContext(null);

// Regular (non-admin) users follow TRAVEL CARDS, not people. The traveller shares a Card ID from the mobile app;
// pasting it here calls track_travel_card(), which stores a row in card_trackers (see 20261108_card_tracking.sql).
// Access ends automatically when that trip finishes.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = loading
  const [profile, setProfile] = useState(null);
  const [trackedCardIds, setTrackedCardIds] = useState([]);

  const loadTrackedCards = useCallback(async (userId) => {
    if (!userId) { setTrackedCardIds([]); return; }
    const { data, error } = await supabase
      .from("card_trackers")
      .select("travel_card_id, created_at")
      .eq("requester_id", userId)
      .order("created_at", { ascending: false });
    if (error) { console.warn("Could not load tracked travel cards:", error.message); return; }
    setTrackedCardIds((data || []).map((r) => r.travel_card_id));
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) { fetchProfile(session.user.id); loadTrackedCards(session.user.id); }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) { fetchProfile(session.user.id); loadTrackedCards(session.user.id); }
      else { setProfile(null); setTrackedCardIds([]); }
    });

    return () => subscription.unsubscribe();
  }, [loadTrackedCards]);

  async function fetchProfile(userId) {
    const { data } = await supabase.from("profiles").select("role").eq("id", userId).single();
    if (data) setProfile(data);
  }

  // Returns { error: string | null }
  async function addTrackedCard(rawId) {
    const id = String(rawId || "").trim().toLowerCase();
    if (!UUID_RE.test(id)) return { error: "That does not look like a travel card ID. Ask the traveller to share it from the app." };
    if (trackedCardIds.includes(id)) return { error: "You are already tracking this travel card." };
    const { error } = await supabase.rpc("track_travel_card", { p_card_id: id });
    if (error) return { error: error.message || "Could not add this travel card." };
    await loadTrackedCards(session?.user?.id);
    return { error: null };
  }

  async function removeTrackedCard(id) {
    setTrackedCardIds((ids) => ids.filter((x) => x !== id));
    const { error } = await supabase.rpc("untrack_travel_card", { p_card_id: id });
    if (error) { console.warn("Could not stop tracking:", error.message); await loadTrackedCards(session?.user?.id); }
  }

  const user = session?.user;
  const auth = session && user ? {
    id: user.id,
    name: user.user_metadata?.full_name || user.email?.split("@")[0] || "User",
    email: user.email,
    avatar: user.user_metadata?.avatar_url,
    role: profile?.role || "user",
    trackedCardIds,
  } : null;

  return (
    <AuthContext.Provider value={{
      auth,
      isLoaded: session !== undefined,
      logout: () => supabase.auth.signOut(),
      addTrackedCard,
      removeTrackedCard,
      reloadTrackedCards: () => loadTrackedCards(session?.user?.id),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
