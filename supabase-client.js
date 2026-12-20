import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "https://gwjibeptggbyeganpfsg.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_3M3wFSJ5ItbiIbVeoj3Jfw_ocfiJ3Or";
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
