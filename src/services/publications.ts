import { supabase } from "../lib/supabase.js";

export type Kind = "articles" | "newsfeed";
type Input = { title: string; body: string; source_url: string | null };
type View = {
  kind: Kind;
  offset: number;
  size: number;
  scope: "public" | "admin" | "mine";
  authorId?: number;
  pending?: boolean;
};
const fields = "id,kind,title,body,source_url,status,created_at,published_at,author:users(nickname)";

export const publications = {
  async list(view: View) {
    const request = supabase
      .from("publications")
      .select(fields, { count: "exact" })
      .eq("kind", view.kind);
    if (view.scope === "public") request.eq("status", "published");
    if (view.scope === "mine") request.eq("author_id", view.authorId);
    if (view.scope === "admin" && view.pending) request.eq("status", "pending");
    const { data, count, error } = await request
      .order(view.scope === "public" ? "published_at" : "created_at", { ascending: false })
      .order("id")
      .range(view.offset, view.offset + view.size - 1);
    if (error?.code === "PGRST103") return { items: [], total: 0 };
    if (error) throw error;
    return { items: data ?? [], total: count ?? 0 };
  },
  async create(input: Input, target: { kind: "newsfeed" } | { kind: "articles"; authorId: number }) {
    const record =
      target.kind === "newsfeed"
        ? { ...input, kind: "newsfeed", status: "published", published_at: new Date().toISOString() }
        : { ...input, kind: "articles", author_id: target.authorId, status: "pending" };
    const { data, error } = await supabase
      .from("publications")
      .insert(record)
      .select("id,status")
      .single();
    if (error) throw error;
    return data;
  },
  async decide(id: string, status: "published" | "rejected") {
    const { data, error } = await supabase
      .from("publications")
      .update({ status, published_at: status === "published" ? new Date().toISOString() : null })
      .eq("kind", "articles")
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  },
  async remove(kind: Kind, id: string) {
    const { error } = await supabase
      .from("publications")
      .delete()
      .eq("kind", kind)
      .eq("id", id)
      .eq("status", "published");
    if (error) throw error;
  },
};
