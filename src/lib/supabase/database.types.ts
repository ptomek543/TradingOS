// Hand-written to match supabase/migrations/20261215000000_init.sql.
// Once the Supabase project is linked, regenerate with:
//   npx supabase gen types typescript --linked > src/lib/supabase/database.types.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Required extends keyof Row, Optional extends keyof Row> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
};

export type Watchlist = {
  id: string;
  user_id: string;
  name: string;
  position: number;
  created_at: string;
};

export type WatchlistItem = {
  id: string;
  watchlist_id: string;
  symbol: string;
  position: number;
  created_at: string;
};

export type ChartLayout = {
  id: string;
  user_id: string;
  name: string;
  symbol: string;
  interval: string;
  state: Json;
  is_default: boolean;
  created_at: string;
  updated_at: string;
};

export type AlertCondition =
  | "crossing"
  | "crossing_up"
  | "crossing_down"
  | "greater_than"
  | "less_than";

export type Alert = {
  id: string;
  user_id: string;
  symbol: string;
  condition: AlertCondition;
  price: number;
  message: string | null;
  active: boolean;
  triggered_at: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, "id", Exclude<keyof Profile, "id">>;
      watchlists: Table<Watchlist, "user_id", Exclude<keyof Watchlist, "user_id">>;
      watchlist_items: Table<
        WatchlistItem,
        "watchlist_id" | "symbol",
        Exclude<keyof WatchlistItem, "watchlist_id" | "symbol">
      >;
      chart_layouts: Table<
        ChartLayout,
        "user_id" | "symbol" | "interval",
        Exclude<keyof ChartLayout, "user_id" | "symbol" | "interval">
      >;
      alerts: Table<
        Alert,
        "user_id" | "symbol" | "condition" | "price",
        Exclude<keyof Alert, "user_id" | "symbol" | "condition" | "price">
      >;
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
