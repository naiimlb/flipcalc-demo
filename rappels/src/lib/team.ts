"use client";

import { rowToProfile, type ProfileRow } from "./db-map";
import { getSupabase } from "./supabase";
import type { Profile } from "./types";

// Fonctions du responsable. La base (RLS) refuse tout à un caissier, même s'il appelait ces fonctions.

/** Liste des caissiers (prénom + email). */
export async function listCashiers(): Promise<Profile[]> {
  const { data, error } = await getSupabase().from("profiles").select("id,email,prenom,role").eq("role", "caissier").order("prenom");
  if (error) throw new Error(error.message);
  return (data as ProfileRow[]).map(rowToProfile);
}
