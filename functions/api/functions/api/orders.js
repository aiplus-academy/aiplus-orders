// Cloudflare Pages Function — /api/orders
// المفتاح السري بيقعد هنا في البيئة (env) وعمره ما بيوصل للمتصفح.

const MAX = { name: 80, phone: 20, item: 200, notes: 500 };
const RATE = { windowMinutes: 60, perIp: 8 };

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function clean(v, max) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function validPhone(p) {
  return /^[0-9+\s-]{8,20}$/.test(p);
}

// مقارنة بزمن ثابت عشان التوكن مايتسربش بالقياس
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sb(env, path, init = {}) {
  const url = `${env.SUPABASE_URL}/rest/v1/${path}`;
  const headers = {
    apikey: env.SUPABASE_SERVICE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
    "Content-Type": "application/json",
    ...(init.headers || {}),
  };
  return fetch(url, { ...init, headers });
}

// ---------- POST /api/orders : عام ----------
export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "bad_json" });
  }

  // فخ السبام: حقل مخفي لازم يفضل فاضي
  if (clean(body.website, 100)) return json(202, { ok: true });

  const name = clean(body.name, MAX.name);
  const phone = clean(body.phone, MAX.phone);
  const item = clean(body.item, MAX.item);
  const notes = clean(body.notes, MAX.notes);

  if (name.length < 2 || item.length < 2) return json(400, { error: "missing_fields" });
  if (!validPhone(phone)) return json(400, { error: "bad_phone" });

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const ipHash = await sha256(ip + (env.IP_SALT || ""));

  // حد الإغراق: عدد الطلبات من نفس الـIP في آخر ساعة
  const since = new Date(Date.now() - RATE.windowMinutes * 60000).toISOString();
  const countRes = await sb(
    env,
    `orders?select=id&ip_hash=eq.${ipHash}&created_at=gte.${encodeURIComponent(since)}`,
    { headers: { Prefer: "count=exact", Range: "0-0" } }
  );
  const total = Number((countRes.headers.get("content-range") || "0-0/0").split("/")[1] || 0);
  if (total >= RATE.perIp) return json(429, { error: "too_many" });

  const res = await sb(env, "orders", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ name, phone, item, notes, ip_hash: ipHash }),
  });
  if (!res.ok) return json(502, { error: "db_error" });
  const rows = await res.json();
  return json(201, { ok: true, id: rows?.[0]?.id ?? null });
}

// ---------- GET /api/orders : للموظفين بس ----------
export async function onRequestGet({ request, env }) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.STAFF_TOKEN || !safeEqual(token, env.STAFF_TOKEN)) {
    return json(401, { error: "unauthorized" });
  }
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const allowed = ["new", "done", "cancelled"];
  let q = "orders?select=id,created_at,name,phone,item,notes,status&order=created_at.desc&limit=200";
  if (status && allowed.includes(status)) q += `&status=eq.${status}`;
  const res = await sb(env, q);
  if (!res.ok) return json(502, { error: "db_error" });
  return json(200, { orders: await res.json() });
}

// ---------- PATCH /api/orders : تغيير حالة (موظفين بس) ----------
export async function onRequestPatch({ request, env }) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.STAFF_TOKEN || !safeEqual(token, env.STAFF_TOKEN)) {
    return json(401, { error: "unauthorized" });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "bad_json" });
  }
  const id = clean(body.id, 40);
  const status = clean(body.status, 20);
  if (!/^[0-9a-f-]{36}$/.test(id) || !["new", "done", "cancelled"].includes(status)) {
    return json(400, { error: "bad_request" });
  }
  const res = await sb(env, `orders?id=eq.${id}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) return json(502, { error: "db_error" });
  return json(200, { ok: true, order: (await res.json())?.[0] ?? null });
}
