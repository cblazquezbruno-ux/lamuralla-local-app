import { createClient } from 'npm:@supabase/supabase-js@2';

// Asistente del panel del cliente (vista sencilla y su equipo). Solo lee los datos del negocio de quien pregunta.
// Con el secreto ANTHROPIC_API_KEY responde con IA; si no, con respuestas preparadas usando sus datos reales.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const pd = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fd = (s: string) => { const d = pd(s); return `${DIA[d.getUTCDay()]} ${d.getUTCDate()} de ${MES[d.getUTCMonth()]}`; };
const sd = (s: string) => { const d = pd(s); return `${d.getUTCDate()} de ${MES[d.getUTCMonth()]}`; };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => { const d = pd(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const days = (a: string, b: string) => Math.round((pd(b).getTime() - pd(a).getTime()) / 864e5);
const eur = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' €';
const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const today = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
const TYPE: Record<string, string> = { reel: 'reel', carrusel: 'carrusel', foto: 'foto', story: 'story', tiktok: 'TikTok', otro: 'publicación' };
const RL: Record<string, string> = { seguidores: 'seguidores', nuevos: 'seguidores nuevos', visualizaciones: 'visualizaciones', alcance: 'cuentas alcanzadas', interacciones: 'interacciones', visitas: 'visitas al perfil', clics: 'toques en el enlace', mensajes: 'mensajes', resenas: 'reseñas' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: u } = await admin.auth.getUser((req.headers.get('Authorization') || '').replace('Bearer ', ''));
    if (!u?.user) return json({ error: 'Inicia sesión' }, 401);
    const uid = u.user.id;
    const q = String((await req.json()).text || '').trim().slice(0, 800);
    if (!q) return json({ error: 'Escribe tu pregunta' }, 400);
    const { data: me } = await admin.from('profiles').select('*').eq('id', uid).single();
    if (!me) return json({ error: 'Sin acceso' }, 403);
    const staff = me.role === 'staff', cid = staff ? me.parent_id : uid;
    const { data: o } = await admin.from('profiles').select('*').eq('id', cid).single();
    const t = iso(today()), name = String(me.contact || '').split(' ')[0];
    const [cu, bk, ps, cp, rp, hist] = await Promise.all([
      staff ? Promise.resolve({ data: [] as any[] }) : admin.from('cuotas').select('*').eq('client_id', cid),
      admin.from('bookings').select('date,slot,who_name,content').eq('client_id', cid).gte('date', addD(t, -90)).order('date'),
      admin.from('posts').select('date,type,title,ad_spend').eq('client_id', cid).gte('date', addD(t, -60)).order('date'),
      admin.from('campaigns').select('*').eq('client_id', cid).gte('ends', addD(t, -30)).order('starts'),
      admin.from('reports').select('month,data,best,note').eq('client_id', cid).order('month'),
      admin.from('assistant_messages').select('role,text').eq('user_id', uid).order('created_at', { ascending: false }).limit(8),
    ]);
    const cuotas = cu.data || [], recs = bk.data || [], posts = ps.data || [], camps = cp.data || [], reps = rp.data || [];

    // ---- pagos: se abona del día (X-3) al X del mes siguiente; desde X+1 está fuera de plazo ----
    const day = Math.min(27, Math.max(1, Number(o?.bill_day) || 9)), fee = Number(o?.price) || 0;
    const cyc = (s: string) => { const d = pd(s); let y = d.getUTCFullYear(), m = d.getUTCMonth(); if (d.getUTCDate() <= day) { m--; if (m < 0) { m = 11; y--; } } return `${y}-${String(m + 1).padStart(2, '0')}`; };
    const next = (k: string) => { const [y, m] = k.split('-').map(Number); return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`; };
    const rows: any[] = []; let m = o?.start_date ? cyc(o.start_date) : cyc(t); const cur = cyc(t); let g = 0;
    while (m <= cur && g++ < 36) { const qq = cuotas.find((x: any) => x.month === m), paid = Number(qq?.paid) || 0, [y, mo] = m.split('-').map(Number);
      const due = iso(new Date(Date.UTC(y, mo, day))), ws = addD(due, -3);
      rows.push({ m, mes: MES[mo - 1], paid, on: qq?.paid_on, extra: Math.max(0, paid - fee), to: qq?.to_campaign, due, ws, st: fee && paid >= fee ? 'ok' : t < ws ? 'curso' : t <= due ? 'plazo' : 'debe' }); m = next(m); }
    const debe = rows.filter((r) => r.st === 'debe'), plazo = rows.filter((r) => r.st === 'plazo'), curso = rows.find((r) => r.st === 'curso'), lastPaid = rows.filter((r) => r.st === 'ok').pop();
    const method = (cuotas.filter((x: any) => x.method).pop() || {}).method || 'efectivo';

    // ---- campaña ----
    const camp = camps.find((k: any) => k.starts <= t && k.ends >= t) || camps.find((k: any) => k.starts > t) || camps[camps.length - 1];
    let campTxt = '';
    if (camp) {
      const mk = camp.starts.slice(0, 7), sob = cuotas.filter((x: any) => x.to_campaign === mk).reduce((a: number, x: any) => a + Math.max(0, Number(x.paid) - fee), 0);
      const bud = camp.budget != null ? Number(camp.budget) : sob;
      const L = [...(camp.spend || []).map((x: any) => ({ d: x.d, e: Number(x.eur) })), ...posts.filter((p: any) => Number(p.ad_spend) && p.date >= camp.starts && p.date <= camp.ends).map((p: any) => ({ d: p.date, e: Number(p.ad_spend) }))].filter((x) => x.d <= t);
      const spent = L.reduce((a, x) => a + x.e, 0), todayS = L.filter((x) => x.d === t).reduce((a, x) => a + x.e, 0);
      const live = camp.starts <= t && camp.ends >= t, steps = (camp.steps || []) as any[];
      campTxt = `${camp.title} (${sd(camp.starts)} → ${sd(camp.ends)}). ` + (live ? `Está en marcha: quedan ${days(t, camp.ends)} días. ` : camp.starts > t ? `Empieza en ${days(t, camp.starts)} días. ` : 'Ya terminó. ') +
        (staff ? '' : `Presupuesto ${eur(bud)}${sob ? ' (ya pagado con lo que sobró de la cuota)' : ''}: llevas ${eur(spent)} gastados${todayS ? `, ${eur(todayS)} hoy` : ''} y quedan ${eur(Math.max(0, bud - spent))}. `) +
        (steps.length ? `Cómo va: ${steps.map((s) => (s.done ? '✓ ' : '· ') + s.t).join(', ')}.` : '');
    }
    // ---- grabaciones / publicaciones / resultados ----
    const up = recs.filter((b: any) => b.date >= t), past = recs.filter((b: any) => b.date < t).pop();
    const recTxt = (b: any) => `${fd(b.date)}, de ${b.slot}${b.who_name ? `, con ${b.who_name}` : ''}${b.content ? ` (${b.content})` : ''}`;
    const upPosts = posts.filter((p: any) => p.date >= t), week = upPosts.filter((p: any) => p.date <= addD(t, 7));
    const pTxt = (p: any) => `${fd(p.date)}: ${TYPE[p.type] || 'publicación'} «${p.title}»`;
    const last = reps[reps.length - 1], prev = reps[reps.length - 2];
    const repTxt = () => { if (!last) return 'Aún no tenemos tus resultados. Cada mes te los dejamos en «Contenido y resultados» con lo que has mejorado.';
      const parts = Object.keys(RL).filter((k) => last.data?.[k] != null).map((k) => { const v = Number(last.data[k]), p = prev?.data?.[k] != null ? Number(prev.data[k]) : null;
        return `${RL[k]}: ${fmt(v)}${p ? ` (${v >= p ? '+' : ''}${Math.round((v - p) / p * 100)} %)` : ''}`; });
      return `En ${MES[Number(last.month.slice(5)) - 1]}: ${parts.join(', ')}.${last.best ? ` Lo mejor: ${last.best}.` : ''}${prev ? ` (Comparado con ${MES[Number(prev.month.slice(5)) - 1]}.)` : ''}`; };
    const payTxt = () => {
      if (debe.length) return `Te falta por abonar ${debe.map((r) => r.mes).join(' y ')}: ${eur(debe.reduce((a, r) => a + fee - r.paid, 0))}. El plazo acabó el ${sd(debe[0].due)}. Toca Pagos › «Elegir cómo y cuándo abonar» y dinos si vienes a La Muralla o pasamos por tu local.`;
      if (plazo.length) { const n = days(t, plazo[0].due); return `${n <= 0 ? 'Hoy es el último día' : n === 1 ? 'Queda 1 día' : `Quedan ${n} días`} para abonar ${plazo.map((r) => r.mes).join(' y ')} (${eur(plazo.reduce((a, r) => a + fee - r.paid, 0))}), hasta el ${sd(plazo[0].due)}.`; }
      return `Estás al día${lastPaid ? `: ${lastPaid.mes} pagado${lastPaid.on ? ' el ' + sd(lastPaid.on) : ''}` : ''}. ${curso ? `El de ${curso.mes} se abona del ${sd(curso.ws)} al ${sd(curso.due)}.` : ''}`.trim(); };

    const ctx = [`Negocio: ${o?.business}. Habla con ${me.contact || 'el cliente'} (${staff ? 'equipo del negocio, sin acceso a pagos' : 'titular'}). Hoy: ${fd(t)}.`,
      staff ? '' : `Pagos: ${eur(fee)} al mes ${Number(o?.iva_pct) === 0 ? 'sin IVA' : '+ IVA'}, en ${method}; se abona del día ${day - 3} al ${day} de cada mes. ${payTxt()} Meses: ${rows.map((r) => `${r.mes} ${r.st === 'ok' ? 'pagado' + (r.on ? ' el ' + sd(r.on) : '') : r.st === 'debe' ? 'sin pagar' : r.st === 'plazo' ? 'en plazo' : 'en curso'}`).join('; ')}.`,
      `Grabaciones: ${up.length ? 'próximas ' + up.map(recTxt).join('; ') : 'ninguna programada'}${past ? `; la última fue el ${fd(past.date)}` : ''}.`,
      `Publicaciones próximas: ${upPosts.slice(0, 6).map(pTxt).join('; ') || 'ninguna'}.`, `Campaña: ${campTxt || 'ninguna'}`, `Resultados: ${repTxt()}`,
      'En la app: Pagos (elegir si viene a La Muralla o pasamos por su local), Grabaciones (proponer un día), Campaña, Contenido y resultados, Foro (todo el equipo y La Muralla, para ideas y enlaces), chat privado (botón verde) y la campanita para activar avisos. Aún no es la versión oficial: sale en enero de 2027.'].filter(Boolean).join('\n');

    let reply = '';
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (key) {
      const msgs = [...(hist.data || [])].reverse().map((x: any) => ({ role: x.role, content: x.text })); msgs.push({ role: 'user', content: q });
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: Deno.env.get('ASSISTANT_MODEL') || 'claude-haiku-5-5', max_tokens: 400, system: `Eres el asistente de la app de La Muralla Local para este negocio. Español de España, cercano y breve (máximo 3-4 frases). Usa SOLO estos datos; si no lo sabes, di que lo pregunten por el chat privado (botón verde). No inventes fechas ni importes.${staff ? ' Nunca hables de pagos: eso lo ve el titular.' : ''}\n\n${ctx}`, messages: msgs }) });
      if (r.ok) { const j = await r.json(); reply = (j.content || []).map((c: any) => c.text || '').join('').trim(); }
    }
    if (!reply) {
      const n = norm(q), has = (...w: string[]) => w.some((x) => n.includes(x));
      const out: string[] = [];
      if (has('como pago', 'como abono', 'donde pago', 'como se paga', 'forma de pago', 'bizum', 'transferencia', 'efectivo', 'como pagar', 'pasar a pagar', 'cobrar')) out.push(staff ? 'Los pagos los gestiona el titular.' : `Abonas ${eur(fee)} al mes en ${method}, del día ${day - 3} al ${day}. En Pagos toca «Elegir cómo y cuándo abonar»: eliges si vienes tú a La Muralla o pasamos nosotros por tu local, con día y hora. Cuando lo recibimos, el mes se pone en verde.`);
      else if (has('pago', 'pagar', 'debo', 'pendiente', 'cuota', 'abon', 'factura', 'recibo', 'mes de')) out.push(staff ? 'Los pagos los ve el titular del negocio.' : payTxt());
      if (has('campan', 'presupuesto', 'anuncio', 'gasto', 'gastad', 'inversion', 'publicidad', 'sorteo')) out.push(campTxt || 'Ahora mismo no hay ninguna campaña.');
      if (has('grab', 'rodaje', 'venis', 'vienen', 'quien viene', 'quien va', 'cuando vais', 'visita')) out.push(up.length ? `Próxima grabación: ${recTxt(up[0])}.${up[1] ? ` Después: ${up.slice(1, 3).map(recTxt).join('; ')}.` : ''}` : `No hay ninguna grabación programada${past ? ` (la última fue el ${fd(past.date)})` : ''}. En Grabaciones toca «Proponer un día» y te confirmamos quién va.`);
      if (has('public', 'post', 'reel', 'carrusel', 'semana', 'calendario', 'contenido', 'subis', 'subir')) out.push(upPosts.length ? `${has('semana') && week.length ? 'Esta semana' : 'Lo próximo'}: ${(has('semana') && week.length ? week : upPosts.slice(0, 3)).map(pTxt).join('; ')}.` : 'Aún no hay publicaciones programadas. Si queréis algo en concreto, dejadlo en el Foro.');
      if (has('resultado', 'seguidor', 'alcance', 'visualiz', 'estadist', 'metric', 'numeros', 'crecid', 'mejor', 'analisis', 'instagram')) out.push(repTxt());
      if (has('foro', 'idea', 'enlace', 'propuesta', 'sugerencia')) out.push('El Foro es el chat de grupo de tu negocio con La Muralla: deja ideas, enlaces o vídeos que te gusten y, si encaja, lo grabamos. Toca un mensaje tuyo para eliminarlo.');
      if (has('aviso', 'notific', 'campanita')) out.push('Toca la campanita de arriba y acepta los avisos: te llegarán los mensajes, el foro y los recordatorios al móvil. En iPhone, primero añade la app a la pantalla de inicio.');
      if (has('hablar', 'persona', 'bruno', 'equipo', 'contact', 'llamar', 'whatsapp')) out.push('Para hablar con nosotros usa el botón verde de abajo: es un chat privado y te contestamos lo antes posible.');
      if (has('contrasen', 'usuario', 'acceso', 'entrar', 'login')) out.push('Si tienes problemas para entrar o quieres cambiar la contraseña, escríbenos por el chat y te la cambiamos.');
      if (has('oficial', 'prueba', 'version', 'fallo', 'error')) out.push('Aún no es la versión oficial: la estamos retocando y puliendo, y sale en enero de 2027. Si ves algo raro, cuéntanoslo por el chat.');
      if (!out.length && has('hola', 'buenas', 'hey', 'buenos dias', 'buenas tardes')) out.push(`¡Hola${name ? ', ' + name : ''}! Pregúntame por ${staff ? '' : 'tus pagos, '}las grabaciones, la campaña, lo que se publica o tus resultados.`);
      if (!out.length && has('gracias', 'genial', 'perfecto', 'vale', 'ok')) out.push('¡A ti! Si necesitas algo más, aquí estoy.');
      if (!out.length && has('que tengo', 'resumen', 'novedad', 'algo nuevo', 'que hay')) out.push([staff ? '' : payTxt(), up.length ? `Próxima grabación: ${recTxt(up[0])}.` : '', campTxt].filter(Boolean).join(' '));
      reply = out.join('\n\n') || `Puedo ayudarte con: ${staff ? '' : 'pagos («¿tengo algo pendiente?»), '}grabaciones («¿cuándo venís?»), la campaña («¿cuánto queda?»), publicaciones («¿qué se publica esta semana?») y resultados («¿cómo voy?»). Para cualquier otra cosa, escríbenos por el chat privado (botón verde).`;
    }
    await admin.from('assistant_messages').insert([{ user_id: uid, role: 'user', text: q }, { user_id: uid, role: 'assistant', text: reply }]);
    return json({ reply, ai: !!key });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
