// Seit 28.11.2026 vom eigenen Server und mit fester Version (vorher
// cdn.jsdelivr.net mit "@2": jedes neue Supabase-Update landete
// ungeprueft sofort hier, und jede Seite schickte die IP an jsDelivr).
import { createClient } from './vendor/supabase-js-2.119.2.js'

const SUPABASE_URL = 'https://blufrvuskqiloslyxjkx.supabase.co'
const SUPABASE_KEY = 'sb_publishable_R0aH-kk1w4m1Umo5jCjV9Q_sM9-rt_8'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
