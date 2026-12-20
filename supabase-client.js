import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const supabase = createClient(
  "https://gwjibeptggbyeganpfsg.supabase.co",
  "sb_publishable_3M3wFSJ5ItbiIbVeoj3Jfw_ocfiJ3Or",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);
